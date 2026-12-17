import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:councilgpt_os/features/auth/auth_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import '../../core/pb_client_test.dart' show FakeSecrets, container, fakeJwt, us, india;

class Call {
  Call(this.method, this.path, this.body, this.auth);
  final String method;
  final String path;
  final Map<String, dynamic> body;
  final String? auth;
  String get action => '${body['action']}';
}

/// A scripted sign-in server: answers PocketBase (`/pb/...`) and `/api/os/...`.
class Server {
  final calls = <Call>[];

  /// Answers by `action` (login route) or by path (everything else).
  final replies = <String, FutureOr<(int, Object)>>{};

  Completer<void>? gate;

  Iterable<Call> login(String action) => calls.where((c) => c.path == '/api/os/auth/login' && c.action == action);

  http.Client client() => MockClient((req) async {
        final raw = req.body;
        final body = raw.isEmpty ? <String, dynamic>{} : jsonDecode(raw) as Map<String, dynamic>;
        final call = Call(req.method, req.url.path.replaceFirst(RegExp(r'^/pb'), '/pb'), body, req.headers['Authorization']);
        calls.add(call);
        final key = call.path == '/api/os/auth/login' ? call.action : '${call.method} ${call.path}';
        final reply = replies[key];
        if (gate != null) await gate!.future;
        final FutureOr<(int, Object)> scripted = reply ?? (404, <String, Object>{'error': 'no script for $key'});
        final (status, json) = await scripted;
        return http.Response(jsonEncode(json), status, headers: {'content-type': 'application/json'});
      });
}

Map<String, dynamic> session([String name = 'J. Smith']) => {
      'token': fakeJwt(),
      'record': {'id': 'u1', 'collectionId': 'c1', 'collectionName': 'users', 'name': name, 'email': 'j.smith@ashfordkeane.com', 'firm': 'f1'},
    };

Future<(ProviderContainer, Server, FakeSecrets)> rig({Map<String, Object> prefs = const {}, String site = us, bool siteSaved = true}) async {
  final server = Server();
  final secrets = FakeSecrets();
  final c = await container(
    secrets: secrets,
    prefs: {if (siteSaved) 'site': site == us ? 'us' : 'india', ...prefs},
    overrides: [
      httpClientProvider.overrideWithValue(server.client()),
      pbInnerClientProvider.overrideWithValue(server.client),
    ],
  );
  // Keep the auth state and the flow alive, like the app does.
  c.listen(authStateProvider, (_, _) {});
  c.listen(authControllerProvider, (_, _) {});
  return (c, server, secrets);
}

const otpPath = '/pb/api/collections/users/request-otp';

void main() {
  group('email code', () {
    test('email_code_flow_reaches_signed_in', () async {
      final (c, server, _) = await rig();
      server.replies['POST $otpPath'] = (200, {'otpId': 'otp1'});
      server.replies['email-code'] = (200, session());
      final flow = c.read(authControllerProvider.notifier);

      await flow.sendCode('  j.smith@ashfordkeane.com ');
      expect(c.read(authControllerProvider).stage, AuthStage.emailCode);
      expect(c.read(authControllerProvider).email, 'j.smith@ashfordkeane.com');
      expect(server.calls.single.body['email'], 'j.smith@ashfordkeane.com');
      expect(c.read(authStateProvider), isNull);

      // Five digits do nothing; the sixth sends.
      await flow.verifyEmailCode('12345');
      expect(server.login('email-code'), isEmpty);
      await flow.verifyEmailCode('123456');

      final sent = server.login('email-code').single;
      expect(sent.body, {'action': 'email-code', 'otpId': 'otp1', 'code': '123456'});
      expect(sent.auth, isNull, reason: 'nobody is signed in yet');
      expect(c.read(authStateProvider)?.getStringValue('name'), 'J. Smith');
      expect(c.read(authStoreProvider).token, isNotEmpty);
      expect(c.read(authControllerProvider).stage, AuthStage.start);
      expect(c.read(authControllerProvider).busy, isFalse);
    });

    test('a wrong code keeps the code screen and says so; a second tap while sending is ignored', () async {
      final (c, server, _) = await rig();
      server.replies['POST $otpPath'] = (200, {'otpId': 'otp1'});
      final slow = Completer<(int, Object)>();
      server.replies['email-code'] = slow.future;
      final flow = c.read(authControllerProvider.notifier);
      await flow.sendCode('a@b.co');
      final afterRequest = c.read(authControllerProvider).attempts;

      final first = flow.verifyEmailCode('111111');
      await flow.verifyEmailCode('111111');
      await pumpEventQueue();
      expect(server.login('email-code'), hasLength(1), reason: 'single flight');
      expect(c.read(authControllerProvider).busy, isTrue);
      slow.complete((400, {'error': 'That code is wrong or has expired.'}));
      await first;

      final s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.emailCode);
      expect(s.error, 'That code is wrong or has expired.');
      expect(s.busy, isFalse);
      expect(s.attempts, afterRequest + 1, reason: 'a wrong code tells the field to clear');
      expect(c.read(authStateProvider), isNull);
    });

    test('asking for a code: bad address and unreachable server read plainly', () async {
      final (c, server, _) = await rig();
      final flow = c.read(authControllerProvider.notifier);
      server.replies['POST $otpPath'] = (400, {'message': 'Failed to authenticate.', 'data': {}});
      await flow.sendCode('nope');
      expect(c.read(authControllerProvider).error, 'Enter a valid email address.');
      expect(c.read(authControllerProvider).stage, AuthStage.start);

      await flow.sendCode('   ');
      expect(c.read(authControllerProvider).error, 'Enter your email address.');
    });
  });

  group('password and second step', () {
    test('password_then_authenticator_step', () async {
      final (c, server, secrets) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.sealed-ticket', 'step': 'code', 'email': 'j.smith@ashfordkeane.com'});
      server.replies['verify'] = (200, {...session(), 'recovery_left': 7});
      final flow = c.read(authControllerProvider.notifier);

      await flow.signInWithPassword('j.smith@ashfordkeane.com', 'councilgpt-demo');
      expect(server.login('password').single.body, {'action': 'password', 'email': 'j.smith@ashfordkeane.com', 'password': 'councilgpt-demo'});
      expect(c.read(authControllerProvider).stage, AuthStage.secondStep);
      expect(c.read(authStateProvider), isNull, reason: 'no session until the second step passes');
      expect(c.read(authStoreProvider).token, isEmpty);

      // A wrong code leaves the ticket usable.
      server.replies['verify'] = (401, {'error': 'That code is not right. Check the time on your phone and try again.'});
      await flow.submitSecondStep(code: '000000');
      expect(c.read(authControllerProvider).stage, AuthStage.secondStep);
      expect(c.read(authControllerProvider).error, startsWith('That code is not right.'));

      server.replies['verify'] = (200, {...session(), 'recovery_left': 7});
      await flow.submitSecondStep(code: '482913');
      await pumpEventQueue();
      final sent = server.login('verify').last;
      expect(sent.body, {'action': 'verify', 'pending': 'lp1.sealed-ticket', 'code': '482913'});
      expect(c.read(authStateProvider)?.id, 'u1');
      expect(c.read(authControllerProvider).stage, AuthStage.start);
      expect(c.read(signInNoticeProvider), '7 recovery codes left. Make new ones in Settings.');

      await c.read(authStoreProvider).settled;
      expect(secrets.map.keys, [pbAuthKey], reason: 'the pending ticket is never stored');
      expect(secrets.map.values.any((v) => v.contains('lp1.sealed-ticket')), isFalse);
    });

    test('a recovery code is sent as recovery, not code', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.t', 'step': 'code', 'email': 'a@b.co'});
      server.replies['verify'] = (200, {...session(), 'recovery_left': 1});
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      await flow.submitSecondStep(recovery: ' abcde-fghij ');
      expect(server.login('verify').single.body, {'action': 'verify', 'pending': 'lp1.t', 'recovery': 'abcde-fghij'});
      expect(c.read(signInNoticeProvider), '1 recovery code left. Make new ones in Settings.');
    });

    test('a ticket that timed out sends the person back to the start with the server words', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.t', 'step': 'code', 'email': 'a@b.co'});
      server.replies['verify'] = (401, {'error': signInTimedOutMessage});
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      await flow.submitSecondStep(code: '123456');
      final s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.start);
      expect(s.error, signInTimedOutMessage);
      expect(s.email, 'a@b.co');
      // The dead ticket is gone: another submit sends nothing.
      await flow.submitSecondStep(code: '123456');
      expect(server.login('verify'), hasLength(1));
    });

    test('a wrong password says so and stays on the form', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (400, {'error': 'Email or password is incorrect.'});
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'bad');
      expect(c.read(authControllerProvider).error, 'Email or password is incorrect.');
      expect(c.read(authControllerProvider).stage, AuthStage.start);
      expect(c.read(authControllerProvider).busy, isFalse);
    });

    test('the choice of password or emailed code is remembered', () async {
      final (c, _, _) = await rig();
      expect(c.read(authControllerProvider).mode, SignInMode.emailCode);
      c.read(authControllerProvider.notifier).setMode(SignInMode.password);
      expect(c.read(authControllerProvider).mode, SignInMode.password);
      final (c2, _, _) = await rig(prefs: {signInModeKey: 'password'});
      expect(c2.read(authControllerProvider).mode, SignInMode.password);
    });
  });

  group('first-time setup', () {
    test('first_time_setup_shows_recovery_codes_once', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.setup', 'step': 'setup', 'email': 'a@b.co'});
      server.replies['setup'] = (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://totp/CouncilGPT:a%40b.co?secret=JBSWY3DPEHPK3PXP', 'qr': '<svg/>'});
      server.replies['setup-confirm'] = (200, {...session(), 'recovery_codes': ['aaaaa-bbbbb', 'ccccc-ddddd']});
      final flow = c.read(authControllerProvider.notifier);

      await flow.signInWithPassword('a@b.co', 'pw');
      var s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.setup);
      expect(s.setupSecret, 'JBSWY3DPEHPK3PXP');
      expect(s.setupUri, startsWith('otpauth://totp/'));
      expect(server.login('setup').single.body, {'action': 'setup', 'pending': 'lp1.setup'});
      expect(c.read(authStateProvider), isNull);

      // A wrong code asks again.
      server.replies['setup-confirm'] = (401, {'error': 'That code is not right. Check the time on your phone and try again.'});
      await flow.confirmSetup('000000');
      expect(c.read(authControllerProvider).stage, AuthStage.setup);
      expect(c.read(authControllerProvider).error, isNotNull);

      server.replies['setup-confirm'] = (200, {...session(), 'recovery_codes': ['aaaaa-bbbbb', 'ccccc-ddddd']});
      await flow.confirmSetup('482913');
      await pumpEventQueue();
      expect(server.login('setup-confirm').last.body, {'action': 'setup-confirm', 'pending': 'lp1.setup', 'code': '482913'});
      s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.recoveryCodes);
      expect(s.recoveryCodes, ['aaaaa-bbbbb', 'ccccc-ddddd']);
      expect(s.setupSecret, isNull, reason: 'the key is not kept once setup is confirmed');
      expect(c.read(authStateProvider), isNotNull, reason: 'signed in underneath');

      // Done: the codes are dropped and cannot be shown again.
      flow.finishRecoveryCodes();
      s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.start);
      expect(s.recoveryCodes, isEmpty);
    });

    test('the recovery screen survives a start-over request', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.setup', 'step': 'setup', 'email': 'a@b.co'});
      server.replies['setup'] = (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://x', 'qr': ''});
      server.replies['setup-confirm'] = (200, {...session(), 'recovery_codes': ['aaaaa-bbbbb']});
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      await flow.confirmSetup('482913');
      flow.startOver();
      expect(c.read(authControllerProvider).stage, AuthStage.recoveryCodes);
    });

    test('a failed setup start shows the error on the setup screen and can be retried', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.setup', 'step': 'setup', 'email': 'a@b.co'});
      server.replies['setup'] = (500, {'error': 'boom'});
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      expect(c.read(authControllerProvider).stage, AuthStage.setup);
      expect(c.read(authControllerProvider).setupSecret, isNull);
      expect(c.read(authControllerProvider).error, isNotNull);
      server.replies['setup'] = (200, {'secret': 'ABCD', 'uri': 'otpauth://x', 'qr': ''});
      await flow.beginSetup();
      expect(c.read(authControllerProvider).setupSecret, 'ABCD');
      expect(c.read(authControllerProvider).error, isNull);
    });
  });


  test('sending a new code always tells the code field to clear', () async {
    final (c, server, _) = await rig();
    server.replies['POST $otpPath'] = (200, {'otpId': 'otp1'});
    final flow = c.read(authControllerProvider.notifier);
    await flow.sendCode('a@b.co');
    final first = c.read(authControllerProvider).attempts;
    await flow.sendCode('a@b.co');
    expect(c.read(authControllerProvider).attempts, isNot(first));
  });

  test('any 401 in the second step other than a wrong code ends the sign-in, keeping the server words', () async {
    final (c, server, _) = await rig();
    server.replies['password'] = (200, {'pending': 'lp1.t', 'step': 'code', 'email': 'a@b.co'});
    server.replies['verify'] = (401, {'error': 'Sign in again to continue.'});
    final flow = c.read(authControllerProvider.notifier);
    await flow.signInWithPassword('a@b.co', 'pw');
    await flow.submitSecondStep(code: '123456');
    expect(c.read(authControllerProvider).stage, AuthStage.start);
    expect(c.read(authControllerProvider).error, 'Sign in again to continue.');
  });

  group('rate limits', () {
    test('rate_limited_message_is_shown', () async {
      final (c, server, _) = await rig();
      final flow = c.read(authControllerProvider.notifier);

      server.replies['password'] = (429, {'error': 'Too many attempts. Try again in 12 minutes.'});
      await flow.signInWithPassword('a@b.co', 'pw');
      expect(c.read(authControllerProvider).error, 'Too many attempts. Try again in 12 minutes.');
      expect(c.read(authControllerProvider).busy, isFalse);

      // PocketBase's own limit on asking for a code.
      server.replies['POST $otpPath'] = (429, {'message': 'Too many requests, please try again later.'});
      await flow.sendCode('a@b.co');
      expect(c.read(authControllerProvider).error, 'Too many attempts. Wait a few minutes and try again.');

      // Too many wrong emailed codes: the code is dead, back to the start with the server's words.
      server.replies['POST $otpPath'] = (200, {'otpId': 'otp1'});
      await flow.sendCode('a@b.co');
      server.replies['email-code'] = (429, {'error': 'Too many wrong codes. Wait a few minutes, then send a new code, or sign in with your password.'});
      await flow.verifyEmailCode('123456');
      expect(c.read(authControllerProvider).stage, AuthStage.start);
      expect(c.read(authControllerProvider).error, startsWith('Too many wrong codes.'));
      await flow.verifyEmailCode('123456');
      expect(server.login('email-code'), hasLength(1), reason: 'the dead code is not sent again');

      // Too many wrong authenticator codes.
      server.replies['password'] = (200, {'pending': 'lp1.t', 'step': 'code', 'email': 'a@b.co'});
      await flow.signInWithPassword('a@b.co', 'pw');
      server.replies['verify'] = (429, {'error': 'Too many wrong codes. Try again in 9 minutes.'});
      await flow.submitSecondStep(code: '123456');
      expect(c.read(authControllerProvider).stage, AuthStage.secondStep);
      expect(c.read(authControllerProvider).error, 'Too many wrong codes. Try again in 9 minutes.');
    });

    test('a lost connection is plain, not a stack trace', () async {
      final server = Server();
      final c = await container(
        prefs: {'site': 'us'},
        overrides: [
          httpClientProvider.overrideWithValue(MockClient((_) async => throw http.ClientException('down'))),
          pbInnerClientProvider.overrideWithValue(server.client),
        ],
      );
      c.listen(authControllerProvider, (_, _) {});
      await c.read(authControllerProvider.notifier).signInWithPassword('a@b.co', 'pw');
      expect(c.read(authControllerProvider).error, "Can't reach the firm server. Check your connection and try again.");
    });
  });

  group('site', () {
    test('site_change_signs_out_previous_site', () async {
      final (c, server, secrets) = await rig();
      server.replies['password'] = (200, session());
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      await c.read(authStoreProvider).settled;
      expect(c.read(authStateProvider), isNotNull);
      expect(secrets.map[pbAuthKey], isNotNull);

      await c.read(siteProvider.notifier).choose(Site.india);

      expect(c.read(authStateProvider), isNull);
      expect(c.read(authStoreProvider).token, isEmpty);
      expect(secrets.map[pbAuthKey], isNull, reason: 'the old site session is wiped from secure storage');
      expect(c.read(authControllerProvider).stage, AuthStage.start);
    });

    test('changing site mid sign-in drops the pending ticket', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.t', 'step': 'code', 'email': 'a@b.co'});
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      expect(c.read(authControllerProvider).stage, AuthStage.secondStep);

      await c.read(siteProvider.notifier).choose(Site.india);
      expect(c.read(authControllerProvider).stage, AuthStage.start);
      await c.read(authControllerProvider.notifier).submitSecondStep(code: '123456');
      expect(server.login('verify'), isEmpty, reason: 'a ticket from one site is never sent to another');
    });

    test('a reply that arrives after the site changed is not saved under the new site', () async {
      final (c, server, secrets) = await rig();
      server.replies['password'] = (200, session());
      server.gate = Completer<void>();
      final flow = c.read(authControllerProvider.notifier);
      final inFlight = flow.signInWithPassword('a@b.co', 'pw');
      await Future<void>.delayed(Duration.zero);

      await c.read(siteProvider.notifier).choose(Site.india);
      server.gate!.complete();
      await inFlight;
      await c.read(authStoreProvider).settled;

      expect(c.read(authStateProvider), isNull);
      expect(c.read(authStoreProvider).token, isEmpty);
      expect(secrets.map[pbAuthKey], isNull);
      expect(c.read(authStoreProvider).site, india);
    });

    test('a successful sign-in saves the site, which then outlives sign-out', () async {
      for (final path in ['password', 'email-code', 'verify', 'setup-confirm']) {
        final (c, server, _) = await rig(siteSaved: false);
        final prefs = c.read(sharedPreferencesProvider);
        final here = c.read(siteProvider);
        expect(prefs.getString(siteKey), isNull);
        final flow = c.read(authControllerProvider.notifier);
        switch (path) {
          case 'password':
            server.replies['password'] = (200, session());
            await flow.signInWithPassword('a@b.co', 'pw');
          case 'email-code':
            server.replies['POST $otpPath'] = (200, {'otpId': 'otp1'});
            server.replies['email-code'] = (200, session());
            await flow.sendCode('a@b.co');
            await flow.verifyEmailCode('123456');
          case 'verify':
            server.replies['password'] = (200, {'pending': 'lp1.t', 'step': 'code', 'email': 'a@b.co'});
            server.replies['verify'] = (200, session());
            await flow.signInWithPassword('a@b.co', 'pw');
            expect(prefs.getString(siteKey), isNull, reason: 'not until the second step passes');
            await flow.submitSecondStep(code: '123456');
          case 'setup-confirm':
            server.replies['password'] = (200, {'pending': 'lp1.t', 'step': 'setup', 'email': 'a@b.co'});
            server.replies['setup'] = (200, {'secret': 'S', 'uri': 'otpauth://totp/x?secret=S'});
            server.replies['setup-confirm'] = (200, {...session(), 'recovery_codes': ['a', 'b']});
            await flow.signInWithPassword('a@b.co', 'pw');
            await flow.confirmSetup('123456');
        }
        await pumpEventQueue();
        expect(c.read(authStateProvider), isNotNull, reason: path);
        expect(prefs.getString(siteKey), here.stored, reason: path);

        await flow.signOut();
        expect(prefs.getString(siteKey), here.stored, reason: 'sign-out keeps the region');
      }
    });

    test('a failed sign-in saves nothing', () async {
      final (c, server, _) = await rig(siteSaved: false);
      server.replies['password'] = (401, {'error': 'Wrong email or password.'});
      await c.read(authControllerProvider.notifier).signInWithPassword('a@b.co', 'pw');
      await pumpEventQueue();
      expect(c.read(sharedPreferencesProvider).getString(siteKey), isNull);
    });

    test('sign out clears the session and the flow', () async {
      final (c, server, secrets) = await rig();
      server.replies['password'] = (200, session());
      await c.read(authControllerProvider.notifier).signInWithPassword('a@b.co', 'pw');
      c.read(authControllerProvider.notifier).signOut();
      await c.read(authStoreProvider).settled;
      expect(c.read(authStateProvider), isNull);
      expect(secrets.map[pbAuthKey], isNull);
    });
  });

  group('invitations', () {
    final code = 'A' * 32;

    test('parses links, the app scheme and a bare code', () {
      expect(InviteLink.parse('https://app.us.councilgpt.com/invite/$code')?.code, code);
      expect(InviteLink.parse(' https://app.in.councilgpt.com/m/invite/$code\n')?.authority, 'app.in.councilgpt.com');
      expect(InviteLink.parse('http://localhost:3100/invite/$code')?.authority, 'localhost:3100');
      expect(InviteLink.parse('councilgptos://invite/$code')?.authority, isNull);
      expect(InviteLink.parse(code)?.code, code);
      expect(InviteLink.parse('https://app.us.councilgpt.com/invite/short'), isNull);
      expect(InviteLink.parse('https://app.us.councilgpt.com/login'), isNull);
      expect(InviteLink.parse('https://x.test/other/invite/$code'), isNull);
      expect(InviteLink.parse('hello'), isNull);
    });

    test('opens the link, redeems it, then signs in with the new password', () async {
      final (c, server, _) = await rig();
      server.replies['GET /api/os/people/redeem'] = (200, {'kind': 'invite', 'email': 'new@ashfordkeane.com', 'name': 'New Person', 'role': 'associate', 'firm': 'Ashford Keane LLP'});
      server.replies['POST /api/os/people/redeem'] = (200, {'email': 'new@ashfordkeane.com'});
      server.replies['password'] = (200, session('New Person'));
      final flow = c.read(authControllerProvider.notifier);

      await flow.openInvite(code);
      var s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.invite);
      expect(s.inviteLoad, InviteLoad.ready);
      expect(s.invite?.firm, 'Ashford Keane LLP');
      expect(s.invite?.roleLine, 'an associate');

      // Checked on the phone before anything is sent.
      await flow.redeemInvite(name: 'New Person', password: 'short', confirm: 'short');
      expect(c.read(authControllerProvider).error, 'Use at least 10 characters.');
      await flow.redeemInvite(name: 'New Person', password: 'a-long-password', confirm: 'a-different-one');
      expect(c.read(authControllerProvider).error, 'Passwords do not match.');
      expect(server.calls.where((x) => x.method == 'POST'), isEmpty);

      await flow.redeemInvite(name: ' New Person ', password: 'a-long-password', confirm: 'a-long-password');
      final post = server.calls.firstWhere((x) => x.method == 'POST' && x.path == '/api/os/people/redeem');
      expect(post.body, {'code': code, 'name': 'New Person', 'password': 'a-long-password'});
      expect(server.login('password').single.body['email'], 'new@ashfordkeane.com');
      expect(c.read(authStateProvider)?.getStringValue('name'), 'New Person');
    });

    test('an expired link is shown as such; a reset link is a reset', () async {
      final (c, server, _) = await rig();
      server.replies['GET /api/os/people/redeem'] = (404, {'error': 'This link has expired or was already used'});
      await c.read(authControllerProvider.notifier).openInvite(code);
      expect(c.read(authControllerProvider).inviteLoad, InviteLoad.invalid);

      server.replies['GET /api/os/people/redeem'] = (200, {'kind': 'reset', 'email': 'a@b.co', 'name': 'A B', 'role': 'partner', 'firm': 'Ashford Keane LLP'});
      await c.read(authControllerProvider.notifier).openInvite(code);
      expect(c.read(authControllerProvider).invite?.kind, InviteKind.reset);
    });

    test('an account made but not signed in sends the person to the password form', () async {
      final (c, server, _) = await rig();
      server.replies['GET /api/os/people/redeem'] = (200, {'kind': 'invite', 'email': 'new@ashfordkeane.com', 'name': '', 'role': 'partner', 'firm': 'AK'});
      server.replies['POST /api/os/people/redeem'] = (200, {'email': 'new@ashfordkeane.com'});
      server.replies['password'] = (500, {'error': 'x'});
      final flow = c.read(authControllerProvider.notifier);
      await flow.openInvite(code);
      await flow.redeemInvite(name: 'N', password: 'a-long-password', confirm: 'a-long-password');
      final s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.start);
      expect(s.mode, SignInMode.password);
      expect(s.email, 'new@ashfordkeane.com');
      expect(s.error, 'Your account is ready. Sign in with your new password.');
    });

    test('a link for the other region switches site; one for any other address is refused', () async {
      final (c, server, _) = await rig();
      server.replies['GET /api/os/people/redeem'] = (200, {'kind': 'invite', 'email': 'a@b.co', 'name': '', 'role': 'partner', 'firm': 'AK'});
      final flow = c.read(authControllerProvider.notifier);

      await flow.openInviteLink('https://evil.example.com/invite/$code');
      expect(c.read(siteProvider), Site.us);
      expect(c.read(authControllerProvider).stage, AuthStage.start);
      expect(c.read(authControllerProvider).error, contains('evil.example.com'));
      expect(server.calls, isEmpty, reason: 'nothing is sent to an address that is not one of the regions');

      await flow.openInviteLink('not a link');
      expect(c.read(authControllerProvider).error, startsWith('That does not look like an invitation link'));

      await flow.openInviteLink('https://app.in.councilgpt.com/invite/$code');
      expect(c.read(siteProvider), Site.india);
      expect(c.read(authControllerProvider).stage, AuthStage.invite);
      expect(c.read(authControllerProvider).inviteLoad, InviteLoad.ready);
      expect(server.calls.single.path, '/api/os/people/redeem');
    });

    test('a link that arrives while recovery codes are on screen waits; the codes survive', () async {
      final (c, server, _) = await rig();
      server.replies['password'] = (200, {'pending': 'lp1.setup', 'step': 'setup', 'email': 'a@b.co'});
      server.replies['setup'] = (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://x', 'qr': ''});
      server.replies['setup-confirm'] = (200, {...session(), 'recovery_codes': ['aaaaa-bbbbb', 'ccccc-ddddd']});
      server.replies['GET /api/os/people/redeem'] = (200, {'kind': 'invite', 'email': 'n@b.co', 'name': '', 'role': 'partner', 'firm': 'AK'});
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      await flow.confirmSetup('482913');
      await pumpEventQueue();

      final link = 'https://app.us.councilgpt.com/invite/$code';
      expect(await flow.openInviteLink(link), InviteOpen.deferred);
      expect(await flow.openInvite(code), InviteOpen.deferred);
      var s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.recoveryCodes);
      expect(s.recoveryCodes, ['aaaaa-bbbbb', 'ccccc-ddddd']);
      expect(server.calls.where((x) => x.method == 'GET'), isEmpty);
      expect(flow.pendingInviteLink, isNotNull);

      // Codes saved: the person is signed in, so the link keeps waiting (nothing is opened or signed out).
      flow.finishRecoveryCodes();
      expect(c.read(authControllerProvider).stage, AuthStage.start);
      expect(c.read(authStoreProvider).token, isNotEmpty);
      expect(flow.pendingInviteLink, endsWith(code), reason: 'the latest link wins');
      expect(server.calls.where((x) => x.method == 'GET'), isEmpty);

      // Signing out is what lets it open.
      flow.signOut();
      await pumpEventQueue();
      s = c.read(authControllerProvider);
      expect(s.stage, AuthStage.invite);
      expect(s.inviteLoad, InviteLoad.ready);
      expect(flow.pendingInviteLink, isNull);
    });

    test('a signed-in person is never signed out or switched by a link for the other region', () async {
      final (c, server, secrets) = await rig();
      server.replies['password'] = (200, session());
      final flow = c.read(authControllerProvider.notifier);
      await flow.signInWithPassword('a@b.co', 'pw');
      await pumpEventQueue();
      expect(c.read(authStateProvider), isNotNull);

      final result = await flow.openInviteLink('https://app.in.councilgpt.com/invite/$code');
      await pumpEventQueue();
      expect(result, InviteOpen.needsSignOut);
      expect(c.read(siteProvider), Site.us);
      expect(c.read(authStateProvider), isNotNull);
      expect(c.read(authStoreProvider).token, isNotEmpty);
      await c.read(authStoreProvider).settled;
      expect(secrets.map[pbAuthKey], isNotNull);
      expect(server.calls.where((x) => x.path.contains('redeem')), isEmpty);
      expect(flow.pendingInviteLink, endsWith(code));
    });

    test('only a 404 or 410 means the link is dead; other failures say what happened and can be retried', () async {
      final (c, server, _) = await rig();
      final flow = c.read(authControllerProvider.notifier);

      server.replies['GET /api/os/people/redeem'] = (410, {'error': 'gone'});
      await flow.openInvite(code);
      expect(c.read(authControllerProvider).inviteLoad, InviteLoad.invalid);

      server.replies['GET /api/os/people/redeem'] = (500, {'error': 'database is down'});
      await flow.openInvite(code);
      var s = c.read(authControllerProvider);
      expect(s.inviteLoad, InviteLoad.failed);
      expect(s.error, 'database is down');

      server.replies['GET /api/os/people/redeem'] = (200, {'kind': 'invite', 'email': 'a@b.co', 'name': '', 'role': 'partner', 'firm': 'AK'});
      await flow.retryInvite();
      expect(c.read(authControllerProvider).inviteLoad, InviteLoad.ready);

      // No connection.
      final c2 = await container(
        prefs: {'site': 'us'},
        overrides: [
          httpClientProvider.overrideWithValue(MockClient((_) async => throw http.ClientException('down'))),
          pbInnerClientProvider.overrideWithValue(server.client),
        ],
      );
      c2.listen(authControllerProvider, (_, _) {});
      await c2.read(authControllerProvider.notifier).openInvite(code);
      s = c2.read(authControllerProvider);
      expect(s.inviteLoad, InviteLoad.failed);
      expect(s.error, "Can't reach the firm server. Check your connection and try again.");
    });
  });
}
