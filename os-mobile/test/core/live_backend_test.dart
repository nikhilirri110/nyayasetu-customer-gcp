// Opt-in: talks to a real backend, so it is skipped unless a site is given.
//
//   flutter test test/core/live_backend_test.dart \
//     --dart-define=OS_LIVE_URL=http://localhost:3100 \
//     --dart-define=OS_LIVE_EMAIL=<seed user email> \
//     --dart-define=OS_LIVE_PASSWORD=<seed user password>
import 'dart:convert';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';

const _url = String.fromEnvironment('OS_LIVE_URL');
const _email = String.fromEnvironment('OS_LIVE_EMAIL');
const _password = String.fromEnvironment('OS_LIVE_PASSWORD');

void main() {
  final skip = (_url.isEmpty || _email.isEmpty || _password.isEmpty)
      ? 'Set OS_LIVE_URL, OS_LIVE_EMAIL and OS_LIVE_PASSWORD (see the top of this file)'
      : null;

  late AuthStore store;
  late PocketBase pb;
  late OsApi api;
  var signedOut = 0;

  setUp(() {
    signedOut = 0;
    store = AuthStore();
    pb = PocketBase('$_url/pb', authStore: store);
    api = OsApi(
      baseUrl: _url,
      client: http.Client(),
      token: () => store.token,
      refresh: () => refreshPbAuth(pb),
      onSignedOut: () {
        signedOut++;
        store.clear();
      },
    );
  });

  Future<void> signIn() async {
    final res = await api.post<Map<String, dynamic>>('/auth/login', {'action': 'password', 'email': _email, 'password': _password});
    store.save(res['token'] as String, RecordModel.fromJson(res['record'] as Map<String, dynamic>));
  }

  test('signs in, reads the deployment and PocketBase, then a dead token signs out', () async {
    // Wrong password: a plain error, not a sign-out.
    try {
      await api.post<Object?>('/auth/login', {'action': 'password', 'email': _email, 'password': 'definitely-wrong'});
      fail('expected an ApiError');
    } on ApiError catch (e) {
      expect(e.kind, ApiErrorKind.validation);
      expect(e.message, isNotEmpty);
    }
    expect(signedOut, 0);

    await signIn();
    final deployment = await api.get<Map<String, dynamic>>('/deployment');
    expect(deployment, isNotEmpty);
    // PocketBase answers through the app's /pb door with the same session.
    final me = await pb.collection('users').getOne(store.record!.id);
    expect(me.id, store.record!.id);
    expect(signedOut, 0);

    // A well-formed token the server does not recognise (the PocketBase client
    // only sends tokens that have not expired): refresh once, refused, signed out.
    String part(Object o) => base64Url.encode(utf8.encode(jsonEncode(o))).replaceAll('=', '');
    final exp = DateTime.now().millisecondsSinceEpoch ~/ 1000 + 3600;
    store.save('${part({'alg': 'HS256'})}.${part({'exp': exp})}.bad', null);
    try {
      await api.get<Object?>('/deployment');
      fail('expected an ApiError');
    } on ApiError catch (e) {
      expect(e.kind, ApiErrorKind.unauthorized);
    }
    expect(signedOut, 1);
    expect(store.token, isEmpty);
  }, skip: skip);
}
