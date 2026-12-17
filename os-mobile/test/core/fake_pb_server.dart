import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'pb_client_test.dart' show fakeJwt;

/// A PocketBase server in memory, spoken to over the real PocketBase client:
/// list and view reads, `users/auth-refresh`, and the realtime stream (an SSE
/// connection plus the subscriptions POST). Counts everything the tests assert on.
class FakePbServer {
  /// Records per collection.
  final records = <String, List<Map<String, dynamic>>>{};

  /// List reads answered, per collection.
  final listFetches = <String, int>{};
  final viewFetches = <String, int>{};
  final listFilters = <String>[];

  /// Every list read that reached the server, answered or failed, with its time.
  final listAttemptTimes = <DateTime>[];

  /// The next subscription POSTs fail with a 500 this many times.
  int failSubscribePosts = 0;

  /// The next subscription POSTs are never answered this many times.
  int hangSubscribePosts = 0;
  int authRefreshes = 0;

  /// Whether `auth-refresh` succeeds; when not, it answers 400 like PocketBase.
  bool refreshOk = true;

  /// Whether list reads and realtime events apply the filter they were given,
  /// as PocketBase does: an event goes out only when the record, as it now is,
  /// matches the subscription's filter. Understands `field = "value"` joined by
  /// `&&`; anything else matches.
  bool honourFilters = false;

  /// When set, list and view reads wait for it.
  Completer<void>? gate;

  /// When set, the next reads fail with this status (0 is a network failure).
  int? failStatus;
  int failCount = 0;

  /// Status to answer every read with from now on (e.g. 404 for a removed record).
  int? alwaysStatus;

  final connections = <FakeSse>[];

  int get sseOpened => connections.length;
  Iterable<FakeSse> get liveConnections => connections.where((c) => !c.closed);

  /// The server hangs up on the newest open stream (the phone lost it). The
  /// PocketBase client reconnects by itself, as a new connection.
  void dropConnection() {
    final c = liveConnections.last;
    c.closed = true;
    unawaited(c._controller.close());
  }

  http.Client client() => MockClient.streaming(_handle);

  Future<http.StreamedResponse> _handle(http.BaseRequest req, http.ByteStream body) async {
    final path = req.url.path.replaceFirst(RegExp(r'^/pb'), '');

    if (path == '/api/realtime') {
      if (req.method == 'GET') return _openSse();
      final data = jsonDecode(await body.bytesToString()) as Map<String, dynamic>;
      if (failSubscribePosts > 0) {
        failSubscribePosts--;
        return _json(500, {'message': 'boom'});
      }
      if (hangSubscribePosts > 0) {
        hangSubscribePosts--;
        return Completer<http.StreamedResponse>().future;
      }
      final conn = connections.firstWhere((c) => c.clientId == data['clientId']);
      conn.allTopics = [for (final s in data['subscriptions'] as List) s as String];
      return _json(204, null);
    }

    if (path == '/api/collections/users/auth-refresh') {
      authRefreshes++;
      if (!refreshOk) return _json(400, {'message': 'The request requires valid record authorization token.'});
      return _json(200, {
        'token': fakeJwt(),
        'record': {'id': 'u1', 'collectionName': 'users', 'name': 'J. Smith'},
      });
    }

    final m = RegExp(r'^/api/collections/([^/]+)/records(?:/([^/]+))?$').firstMatch(path);
    if (m != null) {
      final collection = m.group(1)!;
      final id = m.group(2);
      if (id == null) listAttemptTimes.add(DateTime.now());
      if (gate != null) await gate!.future;
      if (failCount > 0 && failStatus != null) {
        failCount--;
        return _fail(failStatus!);
      }
      if (alwaysStatus != null) return _fail(alwaysStatus!);
      final all = records[collection] ?? const [];
      final listFilter = req.url.queryParameters['filter'] ?? '';
      final rows = id == null && honourFilters ? [for (final r in all) if (matchesFilter(r, listFilter)) r] : all;
      if (id == null) {
        listFetches[collection] = (listFetches[collection] ?? 0) + 1;
        listFilters.add(req.url.queryParameters['filter'] ?? '');
        final perPage = int.parse(req.url.queryParameters['perPage'] ?? '30');
        final page = int.parse(req.url.queryParameters['page'] ?? '1');
        return _json(200, {
          'page': page,
          'perPage': perPage,
          'totalItems': rows.length,
          'totalPages': (rows.length / perPage).ceil().clamp(1, 1 << 30),
          'items': rows.skip((page - 1) * perPage).take(perPage).toList(),
        });
      }
      viewFetches[collection] = (viewFetches[collection] ?? 0) + 1;
      final row = rows.where((r) => r['id'] == id).firstOrNull;
      return row == null ? _json(404, {'message': 'not found'}) : _json(200, row);
    }
    return _json(404, {'message': 'no route $path'});
  }

  http.StreamedResponse _fail(int status) {
    if (status == 0) throw http.ClientException('Connection failed');
    return _json(status, {'message': 'failed'});
  }

  http.StreamedResponse _openSse() {
    final conn = FakeSse('cid-${connections.length + 1}');
    connections.add(conn);
    conn.send('PB_CONNECT', {'clientId': conn.clientId}, id: conn.clientId);
    return http.StreamedResponse(conn._controller.stream, 200, headers: {'content-type': 'text/event-stream'});
  }

  http.StreamedResponse _json(int status, Object? body) => http.StreamedResponse(
        Stream.value(utf8.encode(body == null ? '' : jsonEncode(body))),
        status,
        headers: {'content-type': 'application/json'},
      );

  /// A change on the server, announced on every open realtime connection that
  /// is subscribed to the collection (`<collection>/*`) or to that record.
  void emit(String collection, String action, Map<String, dynamic> record) {
    for (final c in liveConnections) {
      for (final topic in c.allTopics) {
        final name = topic.split('?').first;
        if (honourFilters && !matchesFilter(record, _topicFilter(topic))) continue;
        if (name == '$collection/*' || name == '$collection/${record['id']}') {
          c.send(topic, {'action': action, 'record': record});
        }
      }
    }
  }
}

/// The `filter` a subscription topic carries in its `options`, or ''.
String _topicFilter(String topic) {
  final q = topic.indexOf('?');
  if (q < 0) return '';
  final options = Uri.splitQueryString(topic.substring(q + 1))['options'];
  if (options == null) return '';
  final query = (jsonDecode(options) as Map<String, dynamic>)['query'] as Map<String, dynamic>?;
  return (query?['filter'] as String?) ?? '';
}

/// [record] matches [filter]: every `field = "value"` part joined by `&&`
/// holds. A filter of any other shape matches everything.
bool matchesFilter(Map<String, dynamic> record, String filter) {
  if (filter.trim().isEmpty) return true;
  if (filter.contains('||') || filter.contains('(')) return true;
  for (final part in filter.split('&&')) {
    final m = RegExp(r'^\s*([\w.]+)\s*=\s*"([^"]*)"\s*$').firstMatch(part);
    if (m == null) return true;
    if ('${record[m.group(1)!] ?? ''}' != m.group(2)) return false;
  }
  return true;
}

class FakeSse {
  FakeSse(this.clientId) {
    _controller = StreamController<List<int>>(onCancel: () => closed = true);
  }

  final String clientId;
  late final StreamController<List<int>> _controller;
  var closed = false;

  /// Everything the client asked for, including its own `PB_CONNECT` listener.
  List<String> allTopics = [];

  /// The record topics only.
  List<String> get subscriptions => [for (final t in allTopics) if (t != 'PB_CONNECT') t];

  void send(String event, Object data, {String? id}) {
    if (closed) return;
    _controller.add(utf8.encode('${id == null ? '' : 'id:$id\n'}event:$event\ndata:${jsonEncode(data)}\n\n'));
  }
}

Map<String, dynamic> rec(String id, [Map<String, dynamic> extra = const {}]) =>
    {'id': id, 'collectionId': 'c1', 'collectionName': 'matters', 'created': '2026-10-18 10:00:00.000Z', 'updated': '2026-10-18 10:00:00.000Z', ...extra};
