import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../api/api_error.dart';
import '../cache/query_cache.dart';
import '../lifecycle.dart';
import '../session.dart';
import 'pb_client.dart';

/// Quiet time after a realtime change before the list is fetched again, so a
/// burst of changes (Lisa writing several records) costs one fetch.
final liveDebounceProvider = Provider<Duration>((ref) => const Duration(milliseconds: 150));

/// How long to wait before trying again after a fetch could not reach the
/// server: 2 s, 5 s, 15 s, then every 30 s. Starts over after a success.
final liveRetryDelaysProvider = Provider<List<Duration>>(
  (ref) => const [Duration(seconds: 2), Duration(seconds: 5), Duration(seconds: 15), Duration(seconds: 30)],
);

/// A list that stays current: what the web app's `useLiveList` is. Records of
/// [collection] matching [filter], newest first unless [sort] says otherwise.
@immutable
class LiveQuery {
  const LiveQuery(
    this.collection, {
    this.filter = '',
    this.sort = '-created',
    this.expand,
    this.fields,
    this.perPage = 200,
    this.all = false,
  });

  final String collection;

  /// PocketBase filter. Never OR more than 50 ids into one (see `idFilter`).
  final String filter;
  final String sort;
  final String? expand;
  final String? fields;
  final int perPage;

  /// Read every page ([perPage] records at a time) instead of only the first, for a list that must not be cut short.
  final bool all;

  String get _key => jsonEncode(['list', collection, filter, sort, expand, fields, perPage, all]);

  @override
  bool operator ==(Object other) =>
      other is LiveQuery &&
      other.collection == collection &&
      other.filter == filter &&
      other.sort == sort &&
      other.expand == expand &&
      other.fields == fields &&
      other.perPage == perPage &&
      other.all == all;

  @override
  int get hashCode => Object.hash(collection, filter, sort, expand, fields, perPage, all);

  @override
  String toString() => 'LiveQuery($collection, filter: $filter)';
}

/// One record that stays current: what `useLiveRecord` is.
@immutable
class LiveRecordQuery {
  const LiveRecordQuery(this.collection, this.id, {this.expand, this.fields});

  final String collection;
  final String id;
  final String? expand;
  final String? fields;

  String get _key => jsonEncode(['record', collection, id, expand, fields]);

  @override
  bool operator ==(Object other) =>
      other is LiveRecordQuery &&
      other.collection == collection &&
      other.id == id &&
      other.expand == expand &&
      other.fields == fields;

  @override
  int get hashCode => Object.hash(collection, id, expand, fields);

  @override
  String toString() => 'LiveRecordQuery($collection/$id)';
}

/// The records matching [LiveQuery], live.
///
/// Emits what was saved on this phone at once (when there is anything), then
/// the answer from the server, then a new answer whenever the collection
/// changes. Errors arrive as [ApiError]: a failed fetch is only an error when
/// there is nothing at all to show; otherwise the older data stays, and
/// `connectivityProvider` says the phone is offline. A session that has
/// expired is ended instead of showing the empty list the server would give it.
final liveListProvider = StreamProvider.autoDispose.family<List<RecordModel>, LiveQuery>(
  (ref, q) => _liveStream<List<RecordModel>>(
    ref,
    cacheKey: q._key,
    fetch: (pb) async {
      final filter = q.filter.isEmpty ? null : q.filter;
      if (q.all) {
        return pb.collection(q.collection).getFullList(batch: q.perPage, filter: filter, sort: q.sort, expand: q.expand, fields: q.fields);
      }
      return (await pb.collection(q.collection).getList(
        page: 1,
        perPage: q.perPage,
        skipTotal: true,
        filter: filter,
        sort: q.sort,
        expand: q.expand,
        fields: q.fields,
      )).items;
    },
    // Unfiltered, as the list must hear about a record that LEAVES its filter
    // (decided elsewhere, done, resolved): PocketBase checks a subscription's
    // filter against the record as it now is, so a filtered one stays silent
    // then. The collection's own rules still decide what is sent.
    topic: '${q.collection}/*',
    toRows: (list) => [for (final r in list) r.toJson()],
    fromRows: (rows) => [for (final r in rows) RecordModel.fromJson(r)],
  ),
  retry: (_, _) => null,
);

/// One record, live. A deleted record (or one the user may no longer see)
/// arrives as an [ApiError] of kind notFound.
final liveRecordProvider = StreamProvider.autoDispose.family<RecordModel, LiveRecordQuery>(
  (ref, q) => _liveStream<RecordModel>(
    ref,
    cacheKey: q._key,
    fetch: (pb) => pb.collection(q.collection).getOne(q.id, expand: q.expand, fields: q.fields),
    topic: '${q.collection}/${q.id}',
    toRows: (r) => [r.toJson()],
    fromRows: (rows) => RecordModel.fromJson(rows.first),
    removedOnDelete: true,
  ),
  retry: (_, _) => null,
);

/// The words for a failed PocketBase call. Network trouble is `network`, a
/// refused session `unauthorized`, a record that is gone (or hidden) `notFound`.
ApiError apiErrorFromClient(ClientException e) {
  // Status 0 is a call that never got an answer. PocketBase's client marks a
  // dropped connection `isAbort` too (it has no real cancellation), so that
  // flag is not a reason to ignore it.
  if (e.statusCode == 0) return ApiError.network(timeout: e.originalError is TimeoutException);
  return ApiError.fromResponse(e.statusCode, '');
}

const _removed = ApiError(ApiErrorKind.notFound, ApiError.notFoundMessage, status: 404);
const _signedOut = ApiError(ApiErrorKind.unauthorized, ApiError.sessionEndedMessage, status: 401);

enum _Outcome { ok, network, other }

/// A realtime connection that comes up this long after the first read may have
/// missed changes in between, so it is followed by one catch-up fetch.
const _lateRealtime = Duration(seconds: 1);

Stream<T> _liveStream<T>(
  Ref ref, {
  required String cacheKey,
  required Future<T> Function(PocketBase pb) fetch,
  required String topic,
  required List<Map<String, dynamic>> Function(T) toRows,
  required T Function(List<Map<String, dynamic>>) fromRows,
  bool removedOnDelete = false,
}) {
  // Anything that changes who is reading, or where, builds a new stream.
  ref.watch(liveRefreshProvider);
  final pb = ref.watch(pbProvider);
  final session = ref.watch(sessionProvider);
  final cache = ref.watch(queryCacheProvider);
  final debounce = ref.watch(liveDebounceProvider);
  final retryDelays = ref.watch(liveRetryDelaysProvider);
  final connectivity = ref.read(connectivityProvider.notifier);
  final userId = ref.watch(authStateProvider.select((u) => u?.id));
  // One person's matters are never served to another, nor from another site.
  final key = jsonEncode([pb.baseURL, userId, cacheKey]);
  final startedAt = DateTime.now();
  final cacheEpoch = cache.epoch;

  final out = StreamController<T>();
  Timer? timer;
  Timer? retryTimer;
  Timer? subscribeTimer;
  var disposed = false;
  var haveData = false;
  var fetching = false;
  var again = false;
  var fetchFailures = 0;
  var subscribeFailures = 0;

  late final SubscriptionFunc onMessage;
  late final SubscriptionFunc onReconnect;

  ref.onDispose(() {
    disposed = true;
    timer?.cancel();
    retryTimer?.cancel();
    subscribeTimer?.cancel();
    unawaited(pb.realtime.unsubscribeByTopicAndListener(topic, onMessage).catchError((Object _) {}));
    unawaited(pb.realtime.unsubscribeByTopicAndListener(_connectTopic, onReconnect).catchError((Object _) {}));
    unawaited(out.close());
  });

  Duration delay(int failures) => retryDelays[failures < retryDelays.length ? failures : retryDelays.length - 1];

  void emit(T value) {
    if (disposed) return;
    haveData = true;
    out.add(value);
  }

  void fail(ApiError e) {
    if (!disposed) out.addError(e);
  }

  /// Still the session this stream was made for: nothing is saved for a
  /// person who has signed out.
  bool sessionIsCurrent() => session.isUsable && session.store.record?.id == userId;

  /// One fetch, with at most one renewal and retry on a 401.
  Future<_Outcome> load() async {
    for (var attempt = 0; attempt < 2 && !disposed; attempt++) {
      // Before every read: an expired token reads as an empty list, not an error.
      if (!await session.ensureReady()) {
        fail(_signedOut);
        return _Outcome.other;
      }
      final mark = connectivity.mark;
      try {
        final value = await fetch(pb);
        if (disposed) return _Outcome.other;
        connectivity.reportReachable(true);
        emit(value);
        if (sessionIsCurrent()) unawaited(cache.write(key, toRows(value), epoch: cacheEpoch));
        return _Outcome.ok;
      } on ClientException catch (e) {
        if (disposed) return _Outcome.other;
        final err = apiErrorFromClient(e);
        if (err.isUnauthorized) {
          if (attempt == 0 && await session.ensureReady(force: true)) continue;
          session.signOut();
          fail(_signedOut);
        } else if (err.isNetwork) {
          connectivity.reportReachable(false, since: mark);
          if (!haveData) fail(err);
          return _Outcome.network;
        } else if (err.isForbidden || (err.isNotFound && removedOnDelete)) {
          // No longer allowed to see this (or it is gone): drop what is saved,
          // and the error replaces whatever was on screen.
          unawaited(cache.remove(key));
          fail(err.isForbidden ? err : _removed);
        } else if (!haveData) {
          fail(err);
        }
        return _Outcome.other;
      } catch (_) {
        if (!haveData) fail(const ApiError(ApiErrorKind.server, ApiError.serverMessage));
        return _Outcome.other;
      }
    }
    return _Outcome.other;
  }

  /// Fetches one at a time; a change that arrives mid-fetch earns one more.
  /// After a network failure, tries again on a growing delay until it works.
  Future<void> run() async {
    if (fetching) {
      again = true;
      return;
    }
    fetching = true;
    var outcome = _Outcome.other;
    try {
      do {
        again = false;
        outcome = await load();
      } while (again && !disposed);
    } finally {
      fetching = false;
    }
    if (disposed) return;
    retryTimer?.cancel();
    if (outcome == _Outcome.network) {
      retryTimer = Timer(delay(fetchFailures++), () => unawaited(run()));
    } else {
      fetchFailures = 0;
    }
  }

  void changed() {
    timer?.cancel();
    timer = Timer(debounce, () => unawaited(run()));
  }

  onMessage = (message) {
    final event = RecordSubscriptionEvent.fromJson(message.jsonData());
    if (removedOnDelete && event.action == 'delete') {
      timer?.cancel();
      unawaited(cache.remove(key));
      fail(_removed);
      return;
    }
    changed();
  };

  // The PocketBase client reconnects a dropped stream by itself and resends
  // the subscriptions; what it cannot do is replay what happened meanwhile.
  onReconnect = (_) => changed();

  /// Listens for changes. A failure to subscribe (the request after the
  /// stream connected was refused or lost) is tried again on a growing delay.
  Future<void> listen() async {
    try {
      // The PocketBase client will not send a topic again once it has "sent"
      // it, even if that send failed, so a retry uses a topic that differs.
      await pb.realtime.subscribe(
        topic,
        onMessage,
        query: subscribeFailures == 0 ? const {} : {'retry': subscribeFailures},
      );
      if (disposed) return;
      await pb.realtime.subscribe(_connectTopic, onReconnect);
      // Realtime that came up late, or only on a retry, missed what happened before.
      if (subscribeFailures > 0 || DateTime.now().difference(startedAt) > _lateRealtime) changed();
      subscribeFailures = 0;
    } catch (_) {
      if (disposed) return;
      unawaited(pb.realtime.unsubscribeByTopicAndListener(topic, onMessage).catchError((Object _) {}));
      unawaited(pb.realtime.unsubscribeByTopicAndListener(_connectTopic, onReconnect).catchError((Object _) {}));
      subscribeTimer = Timer(delay(subscribeFailures++), () => unawaited(listen()));
    }
  }

  Future<void> start() async {
    if (!session.isUsable) {
      await session.ensureReady(); // ends an expired session
      fail(_signedOut);
      return;
    }
    try {
      final saved = await cache.read(key);
      if (saved != null && saved.isNotEmpty && !disposed) emit(fromRows(saved));
    } catch (_) {
      // A cache entry that does not decode is just a miss.
    }
    if (disposed) return;
    // Listen first, so nothing that changes during the first fetch is missed.
    unawaited(listen());
    await run();
  }

  unawaited(start());
  return out.stream;
}

/// The event PocketBase's stream sends each time it (re)connects.
const _connectTopic = 'PB_CONNECT';
