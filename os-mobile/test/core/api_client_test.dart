import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// A fake session plus a scripted server.
class Rig {
  Rig({this.token = 'old', this.refreshTo = 'new', this.refreshResult = true, this.refreshError, Duration? timeout}) {
    api = OsApi(
      baseUrl: 'https://site.test',
      timeout: timeout ?? const Duration(seconds: 60),
      client: MockClient.streaming((req, body) async {
        final bytes = await body.expand((c) => c).toList();
        final seen = Seen(req, Uint8List.fromList(bytes));
        requests.add(seen);
        final r = await handler(seen);
        return http.StreamedResponse(Stream.value(utf8.encode(r.body)), r.status, headers: r.headers, request: req);
      }),
      token: () => token,
      refresh: () async {
        refreshes++;
        await Future<void>.delayed(Duration.zero);
        if (refreshError != null) throw refreshError!;
        if (refreshResult) token = refreshTo;
        return refreshResult;
      },
      onSignedOut: () {
        signedOut++;
        token = '';
      },
      tempDir: () async => Directory.systemTemp.createTempSync('os_api_test_'),
    );
  }

  late final OsApi api;
  String token;
  final String refreshTo;
  final bool refreshResult;
  final Object? refreshError;
  int refreshes = 0;
  int signedOut = 0;
  final requests = <Seen>[];
  Future<Reply> Function(Seen) handler = (_) async => Reply(200, '{}');
}

class Seen {
  Seen(this.req, this.body);
  final http.BaseRequest req;
  final Uint8List body;
  String? get auth => req.headers['Authorization'];
  String get text => utf8.decode(body, allowMalformed: true);
}

class Reply {
  Reply(this.status, this.body, {this.headers = const {}});
  final int status;
  final String body;
  final Map<String, String> headers;
}

Reply json(Object o, [int status = 200]) => Reply(status, jsonEncode(o));

Future<ApiError> failure(Future<Object?> f) async {
  try {
    await f;
  } on ApiError catch (e) {
    return e;
  }
  fail('expected an ApiError');
}

void main() {
  group('requests', () {
    test('sends Bearer, no Origin, under /api/os, with the query', () async {
      final rig = Rig()..handler = (_) async => json({'ok': true});
      final out = await rig.api.get<Map<String, dynamic>>('/matters', query: {'q': 'a b', 'n': '2'});
      expect(out, {'ok': true});
      final r = rig.requests.single.req;
      expect(r.method, 'GET');
      expect(r.url.toString(), 'https://site.test/api/os/matters?q=a+b&n=2');
      expect(r.headers['Authorization'], 'Bearer old');
      expect(r.headers.keys.map((k) => k.toLowerCase()), isNot(contains('origin')));
    });

    test('post sends JSON, delete sends DELETE, paths without a leading slash work', () async {
      final rig = Rig()..handler = (_) async => json({'id': 'x'});
      await rig.api.post<Map<String, dynamic>>('lisa/ask', {'text': 'hi'});
      await rig.api.delete<Object?>('/things/1');
      final post = rig.requests[0];
      expect(post.req.method, 'POST');
      expect(post.req.url.path, '/api/os/lisa/ask');
      expect(post.req.headers['Content-Type'], startsWith('application/json'));
      expect(jsonDecode(post.text), {'text': 'hi'});
      expect(rig.requests[1].req.method, 'DELETE');
    });

    test('patch sends a JSON PATCH', () async {
      final rig = Rig()..handler = (_) async => json({'ok': true});
      await rig.api.patch<Map<String, dynamic>>('/tasks/t1', {'status': 'done'});
      final r = rig.requests.single;
      expect(r.req.method, 'PATCH');
      expect(r.req.url.path, '/api/os/tasks/t1');
      expect(r.req.headers['Content-Type'], startsWith('application/json'));
      expect(jsonDecode(r.text), {'status': 'done'});
    });

    test('no session: no Authorization header, and a 401 does not refresh or sign out', () async {
      final rig = Rig(token: '')..handler = (_) async => json({'error': 'Sign in required'}, 401);
      final e = await failure(rig.api.post<Object?>('/auth/login', {'action': 'password'}));
      expect(e.kind, ApiErrorKind.unauthorized);
      expect(rig.requests.single.auth, isNull);
      expect(rig.refreshes, 0);
      expect(rig.signedOut, 0);
    });

    test('an empty body reads as null where null is allowed', () async {
      final rig = Rig()..handler = (_) async => Reply(204, '');
      expect(await rig.api.post<Object?>('/x', null), isNull);
      expect((await failure(rig.api.get<Map<String, dynamic>>('/x'))).kind, ApiErrorKind.server);
    });
  });

  group('session', () {
    test('401_refreshes_once_then_signs_out', () async {
      // The server keeps saying 401, even with the refreshed token.
      final rig = Rig()..handler = (_) async => json({'error': 'Session expired. Sign in again'}, 401);
      final e = await failure(rig.api.get<Object?>('/matters'));
      expect(e.kind, ApiErrorKind.unauthorized);
      expect(e.message, 'Session expired. Sign in again');
      expect(rig.refreshes, 1, reason: 'refreshed exactly once');
      expect(rig.requests.length, 2, reason: 'one try, one retry, no loop');
      expect(rig.requests.map((r) => r.auth), ['Bearer old', 'Bearer new']);
      expect(rig.signedOut, 1);
    });

    test('a 401 that refreshes cleanly succeeds without signing out', () async {
      final rig = Rig()
        ..handler = (r) async => r.auth == 'Bearer new' ? json({'ok': 1}) : json({'error': 'Session expired'}, 401);
      expect(await rig.api.get<Map<String, dynamic>>('/matters'), {'ok': 1});
      expect(rig.refreshes, 1);
      expect(rig.signedOut, 0);
      expect(rig.token, 'new');
    });

    test('a refresh the server refuses signs out without retrying', () async {
      final rig = Rig(refreshResult: false)..handler = (_) async => json({'error': 'Session expired'}, 401);
      expect((await failure(rig.api.get<Object?>('/x'))).kind, ApiErrorKind.unauthorized);
      expect(rig.requests.length, 1);
      expect(rig.signedOut, 1);
    });

    test('a refresh that cannot reach the server is a network error and keeps the session', () async {
      final rig = Rig(refreshError: const SocketException('down'))..handler = (_) async => json({'error': 'x'}, 401);
      expect((await failure(rig.api.get<Object?>('/x'))).kind, ApiErrorKind.network);
      expect(rig.signedOut, 0);
      expect(rig.token, 'old');
    });

    test('parallel 401s share one refresh', () async {
      final rig = Rig()
        ..handler = (r) async => r.auth == 'Bearer new' ? json({'ok': 1}) : json({'error': 'expired'}, 401);
      final all = await Future.wait([for (var i = 0; i < 4; i++) rig.api.get<Map<String, dynamic>>('/m$i')]);
      expect(all.length, 4);
      expect(rig.refreshes, 1);
      expect(rig.signedOut, 0);
    });

    test('403_maps_to_forbidden_and_keeps_session', () async {
      final rig = Rig()..handler = (_) async => json({'error': 'You are screened from this matter by an ethical wall'}, 403);
      final e = await failure(rig.api.get<Object?>('/matters/abc'));
      expect(e.kind, ApiErrorKind.forbidden);
      expect(e.status, 403);
      expect(e.message, 'You are screened from this matter by an ethical wall');
      expect(rig.signedOut, 0);
      expect(rig.refreshes, 0);
      expect(rig.token, 'old');

      rig.handler = (_) async => Reply(403, '');
      expect((await failure(rig.api.get<Object?>('/x'))).message, "You don't have access to this");
    });
  });

  group('errors', () {
    test('402_maps_to_payment_message', () async {
      final rig = Rig()..handler = (_) async => Reply(402, '');
      final e = await failure(rig.api.post<Object?>('/lisa/ask', {}));
      expect(e.kind, ApiErrorKind.payment);
      expect(e.message, 'Monthly spending limit reached.');
      expect(rig.signedOut, 0);
    });

    test('a proxy refusing a large upload or too many requests says so plainly', () async {
      final rig = Rig()..handler = (_) async => Reply(413, '<html>Request Entity Too Large</html>');
      var e = await failure(rig.api.post<Object?>('/lisa/ask', {}));
      expect(e.message, 'This is too large to send. Each file can be up to 50 MB.');
      rig.handler = (_) async => Reply(429, '');
      e = await failure(rig.api.post<Object?>('/lisa/ask', {}));
      expect(e.message, 'Too many requests just now. Wait a moment and try again.');
      expect(rig.signedOut, 0);
    });

    test('server_error_message_is_surfaced', () async {
      final rig = Rig();
      rig.handler = (_) async => json({'error': 'Lisa is unavailable right now. Try again shortly'}, 503);
      var e = await failure(rig.api.get<Object?>('/x'));
      expect(e.kind, ApiErrorKind.server);
      expect(e.message, 'Lisa is unavailable right now. Try again shortly');

      rig.handler = (_) async => json({'error': 'Email or password is incorrect.'}, 400);
      e = await failure(rig.api.post<Object?>('/auth/login', {}));
      expect(e.kind, ApiErrorKind.validation);
      expect(e.message, 'Email or password is incorrect.');

      rig.handler = (_) async => json({'error': 'big.pdf: over 50 MB'}, 413);
      e = await failure(rig.api.post<Object?>('/x', {}));
      expect(e.kind, ApiErrorKind.validation);
      expect(e.message, 'big.pdf: over 50 MB');

      rig.handler = (_) async => json({'error': 'Too many attempts. Try again in 3 minutes.'}, 429);
      expect((await failure(rig.api.post<Object?>('/x', {}))).message, 'Too many attempts. Try again in 3 minutes.');

      rig.handler = (_) async => json({'error': 'Matter not found'}, 404);
      e = await failure(rig.api.get<Object?>('/x'));
      expect(e.kind, ApiErrorKind.notFound);
      expect(e.message, 'Matter not found');

      rig.handler = (_) async => json({'error': 'Already decided by Priya'}, 409);
      e = await failure(rig.api.post<Object?>('/x', {}));
      expect(e.kind, ApiErrorKind.conflict);
      expect(e.message, 'Already decided by Priya');
    });

    test('a response with no usable error text gets plain default copy', () async {
      final rig = Rig();
      rig.handler = (_) async => Reply(502, '<html>Bad gateway</html>');
      var e = await failure(rig.api.get<Object?>('/x'));
      expect(e.kind, ApiErrorKind.server);
      expect(e.message, 'Something went wrong on our side. Try again shortly.');
      rig.handler = (_) async => Reply(404, '');
      e = await failure(rig.api.get<Object?>('/x'));
      expect(e.message, 'This was removed');
    });

    test('connection failures and timeouts are network errors', () async {
      final rig = Rig()..handler = (_) async => throw const SocketException('no route');
      var e = await failure(rig.api.get<Object?>('/x'));
      expect(e.kind, ApiErrorKind.network);
      expect(e.message, ApiError.offlineMessage);

      rig.handler = (_) async => throw http.ClientException('connection closed');
      expect((await failure(rig.api.get<Object?>('/x'))).kind, ApiErrorKind.network);

      final slow = Rig(timeout: const Duration(milliseconds: 20))
        ..handler = (_) => Completer<Reply>().future;
      e = await failure(slow.api.get<Object?>('/x'));
      expect(e.kind, ApiErrorKind.network);
      expect(e.message, ApiError.timeoutMessage);
      expect(slow.signedOut, 0);
    });
  });

  group('redirects', () {
    test('requests never follow redirects, and a redirect is reported without re-sending the token', () async {
      final rig = Rig()..handler = (_) async => Reply(302, '', headers: {'location': 'https://elsewhere.test/steal'});
      final e = await failure(rig.api.get<Object?>('/matters'));
      expect(e.kind, ApiErrorKind.server);
      expect(e.message, ApiError.movedMessage);
      expect(rig.requests.single.req.followRedirects, isFalse);
      expect(rig.requests.length, 1);
      expect(rig.signedOut, 0);

      rig.handler = (_) async => json({'ok': 1});
      await rig.api.post<Object?>('/x', {});
      await rig.api.upload<Object?>('/y', files: [UploadFile(name: 'a.txt', bytes: Uint8List(1))]);
      await rig.api.download('/z');
      for (final r in rig.requests) {
        expect(r.req.followRedirects, isFalse);
      }
    });
  });

  group('upload', () {
    test('a file that vanished before sending is a validation error naming the file, with nothing sent', () async {
      final rig = Rig();
      final e = await failure(rig.api.upload<Object?>('/matters/m1/sources', files: [
        const UploadFile(name: 'ghost.pdf', path: '/definitely/not/here/ghost.pdf'),
      ]));
      expect(e.kind, ApiErrorKind.validation);
      expect(e.message, 'ghost.pdf could not be read. It may have been moved or deleted.');
      expect(rig.requests, isEmpty);
      expect(rig.signedOut, 0);
    });

    test('a file that fails while being sent is a validation error too', () async {
      final api = OsApi(
        baseUrl: 'https://site.test',
        client: MockClient.streaming((req, body) async {
          await body.drain<void>();
          throw const FileSystemException('read failed', '/tmp/x');
        }),
        token: () => 'old',
        refresh: () async => true,
        onSignedOut: () {},
      );
      final e = await failure(api.upload<Object?>('/x', files: [UploadFile(name: 'a.txt', bytes: Uint8List(1))]));
      expect(e.kind, ApiErrorKind.validation);
      expect(e.message, contains('could not be read'));
    });

    test('sends multipart files and fields, and reports progress up to the full size', () async {
      final rig = Rig()..handler = (_) async => json({'created': 2});
      final progress = <(int, int)>[];
      final out = await rig.api.upload<Map<String, dynamic>>(
        '/matters/m1/sources',
        files: [
          UploadFile(name: 'a.pdf', bytes: Uint8List.fromList(List.filled(5000, 65))),
          UploadFile(name: 'b.txt', bytes: Uint8List.fromList(utf8.encode('hello'))),
        ],
        fields: {'folder': 'uploads'},
        onProgress: (s, t) => progress.add((s, t)),
      );
      expect(out, {'created': 2});
      final r = rig.requests.single;
      expect(r.req.headers['Content-Type'], startsWith('multipart/form-data'));
      expect(r.auth, 'Bearer old');
      expect(r.text, contains('name="files"; filename="a.pdf"'));
      expect(r.text, contains('name="files"; filename="b.txt"'));
      expect(r.text, contains('name="folder"'));
      expect(progress, isNotEmpty);
      expect(progress.last.$1, progress.last.$2, reason: 'ends at 100%');
      expect(progress.last.$2, r.body.length);
      for (var i = 1; i < progress.length; i++) {
        expect(progress[i].$1, greaterThanOrEqualTo(progress[i - 1].$1));
      }
    });

    test('streams a file from disk and re-reads it when a 401 is retried', () async {
      final dir = Directory.systemTemp.createTempSync('os_up_');
      addTearDown(() => dir.deleteSync(recursive: true));
      final f = File('${dir.path}/scan.pdf')..writeAsStringSync('PDFDATA');
      final rig = Rig()
        ..handler = (r) async => r.auth == 'Bearer new' ? json({'ok': 1}) : json({'error': 'expired'}, 401);
      await rig.api.upload<Object?>('/intake/read', files: [UploadFile(name: 'scan.pdf', path: f.path, field: 'file')]);
      expect(rig.requests.length, 2);
      for (final r in rig.requests) {
        expect(r.text, contains('name="file"; filename="scan.pdf"'));
        expect(r.text, contains('PDFDATA'));
      }
    });

    test('has no time limit', () async {
      final rig = Rig(timeout: const Duration(milliseconds: 10))
        ..handler = (_) async {
          await Future<void>.delayed(const Duration(milliseconds: 80));
          return json({'ok': 1});
        };
      expect(await rig.api.upload<Map<String, dynamic>>('/x', files: [UploadFile(name: 'a.txt', bytes: Uint8List(1))]), {'ok': 1});
    });
  });

  group('download', () {
    Future<File> fetch(String? disposition, {String path = '/matters/m1/export'}) async {
      final rig = Rig()..handler = (_) async => Reply(200, 'BODY', headers: {'content-disposition': ?disposition});
      final f = await rig.api.download(path);
      addTearDown(() => f.parent.deleteSync(recursive: true));
      expect(f.readAsStringSync(), 'BODY');
      return f;
    }

    String name(File f) => f.uri.pathSegments.last;

    test('names the file from Content-Disposition', () async {
      expect(name(await fetch('attachment; filename="Review pack.docx"')), 'Review pack.docx');
      expect(name(await fetch("attachment; filename*=UTF-8''Caf%C3%A9%20memo.pdf")), 'Café memo.pdf');
      expect(name(await fetch('attachment; filename=plain.csv')), 'plain.csv');
    });

    test('falls back to the path, and never escapes the temp folder', () async {
      expect(name(await fetch(null, path: '/matters/m1/export.zip')), 'export.zip');
      final evil = await fetch('attachment; filename="../../etc/passwd"');
      expect(name(evil), isNot(contains('/')));
      expect(name(evil), isNot('..'));
      expect(name(await fetch('attachment; filename=".."')), 'download');
    });

    test('a download that fails part way leaves no file behind', () async {
      final root = Directory.systemTemp.createTempSync('os_dl_root_');
      addTearDown(() => root.deleteSync(recursive: true));
      final api = OsApi(
        baseUrl: 'https://site.test',
        client: MockClient.streaming((req, body) async {
          Stream<List<int>> broken() async* {
            yield utf8.encode('HALF');
            await Future<void>.delayed(const Duration(milliseconds: 5));
            throw const SocketException('connection reset');
          }

          return http.StreamedResponse(broken(), 200, headers: {'content-disposition': 'attachment; filename="big.zip"'});
        }),
        token: () => 'old',
        refresh: () async => true,
        onSignedOut: () {},
        tempDir: () async => root,
      );
      final e = await failure(api.download('/export'));
      expect(e.kind, ApiErrorKind.network);
      expect(root.listSync(recursive: true), isEmpty, reason: 'the partial file and its folder are deleted');
    });

    test('errors are mapped like any other call', () async {
      final rig = Rig()..handler = (_) async => json({'error': 'Matter not found'}, 404);
      expect((await failure(rig.api.download('/x'))).kind, ApiErrorKind.notFound);
    });

    test('downloadFrom fetches a file address on this site, and refuses any other host', () async {
      final rig = Rig()..handler = (_) async => Reply(200, 'FILE');
      final f = await rig.api.downloadFrom(Uri.parse('https://site.test/pb/api/files/c/r/deed.pdf?token=t'));
      addTearDown(() => f.parent.deleteSync(recursive: true));
      expect(f.readAsStringSync(), 'FILE');
      expect(f.uri.pathSegments.last, 'deed.pdf');
      expect(rig.requests.single.req.url.path, '/pb/api/files/c/r/deed.pdf');

      // The session token never goes anywhere else.
      for (final other in ['https://evil.test/pb/api/files/c/r/deed.pdf', 'http://site.test/x', 'https://site.test:8443/x']) {
        await expectLater(rig.api.downloadFrom(Uri.parse(other)), throwsArgumentError, reason: other);
      }
      expect(rig.requests.length, 1);
    });
  });
}
