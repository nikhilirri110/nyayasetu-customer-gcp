import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/app/theme/theme.dart';
import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:councilgpt_os/features/auth/auth_controller.dart';
import 'package:councilgpt_os/features/auth/auth_flow_screen.dart';
import 'package:councilgpt_os/features/auth/authenticator_setup_screen.dart';
import 'package:councilgpt_os/features/auth/code_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../app_fonts.dart';
import '../../core/pb_client_test.dart' show FakeSecrets, fakeJwt;

/// Stands in for the signed-in app: the sign-in flow until a session exists (and
/// while the recovery codes are up), then a line saying who is signed in.
class AuthGate extends ConsumerWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final record = ref.watch(authStateProvider);
    final seeingCodes = ref.watch(authControllerProvider.select((f) => f.stage == AuthStage.recoveryCodes));
    if (record == null || seeingCodes) return const AuthFlowScreen();
    return Scaffold(
      body: Column(
        children: [
          const Text('Signed in'),
          Text(record.getStringValue('name')),
          OutlinedButton(onPressed: ref.read(authControllerProvider.notifier).signOut, child: const Text('Sign out')),
        ],
      ),
    );
  }
}

typedef Script = Future<(int, Object)> Function(http.Request req, Map<String, dynamic> body);

class Harness {
  Harness(this.script);
  final Script script;
  final requests = <(String, Map<String, dynamic>)>[];
  final launched = <Uri>[];
  bool launchResult = true;

  http.Client client() => MockClient((req) async {
        final body = req.body.isEmpty ? <String, dynamic>{} : jsonDecode(req.body) as Map<String, dynamic>;
        requests.add((req.url.path, body));
        final (status, json) = await script(req, body);
        return http.Response(jsonEncode(json), status, headers: {'content-type': 'application/json'});
      });
}

Map<String, dynamic> session() => {
      'token': fakeJwt(),
      'record': {'id': 'u1', 'collectionId': 'c1', 'collectionName': 'users', 'name': 'J. Smith', 'email': 'j@ak.com', 'firm': ''},
    };

Future<ProviderContainer> pump(
  WidgetTester tester,
  Harness h, {
  bool dark = false,
  double textScale = 1,
  Widget home = const AuthFlowScreen(),
  Map<String, Object> prefs = const {},
  DateTime Function()? clock,
}) async {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  SharedPreferences.setMockInitialValues({'site': 'us', ...prefs});
  final sp = await SharedPreferences.getInstance();
  final store = await SecureAuthStore.open(FakeSecrets(), site: Site.us.baseUrl);
  final container = ProviderContainer(overrides: [
    sharedPreferencesProvider.overrideWithValue(sp),
    authStoreProvider.overrideWithValue(store),
    httpClientProvider.overrideWithValue(h.client()),
    pbInnerClientProvider.overrideWithValue(h.client),
    if (clock != null) authClockProvider.overrideWithValue(clock),
    otpauthLauncherProvider.overrideWithValue((uri) async {
      h.launched.add(uri);
      return h.launchResult;
    }),
  ]);
  addTearDown(container.dispose);
  await tester.pumpWidget(UncontrolledProviderScope(
    container: container,
    child: MaterialApp(
      theme: dark ? AppTheme.dark() : AppTheme.light(),
      builder: (context, app) => MediaQuery(
        data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)),
        child: app!,
      ),
      home: home,
    ),
  ));
  await tester.pump();
  return container;
}

void main() {
  setUpAll(loadAppFonts);

  testWidgets('first screen: welcome line, email field with autofill, region line, no overflow', (tester) async {
    final h = Harness((_, _) async => (404, {}));
    await pump(tester, h);

    expect(find.text('Give Lisa the objective.\nKeep the judgment.', findRichText: true), findsOneWidget);
    expect(find.text('Email me a code'), findsOneWidget);
    expect(find.textContaining('United States', findRichText: true), findsOneWidget);
    expect(find.textContaining('Change', findRichText: true), findsOneWidget);

    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.autofillHints, contains(AutofillHints.email));
    expect(field.keyboardType, TextInputType.emailAddress);
    expect(tester.takeException(), isNull);
  });

  testWidgets('every control is at least 44 points tall and the labels are announced', (tester) async {
    final semantics = tester.ensureSemantics();
    final h = Harness((_, _) async => (404, {}));
    await pump(tester, h);
    for (final label in ['Email me a code', 'Sign in with password instead', 'Have an invitation link?']) {
      final button = find.ancestor(of: find.text(label), matching: find.byWidgetPredicate((w) => w is ButtonStyleButton));
      expect(button, findsOneWidget, reason: label);
      expect(tester.getSize(button).height, greaterThanOrEqualTo(44), reason: label);
    }
    final field = tester.getSemantics(find.byType(TextField));
    expect(field.label, contains('Email'));
    expect(field.flagsCollection.isTextField, isTrue);
    semantics.dispose();
  });

  testWidgets('large text, dark theme and a short window do not overflow', (tester) async {
    final h = Harness((_, _) async => (404, {}));
    await pump(tester, h, dark: true, textScale: 2);
    expect(tester.takeException(), isNull);
    tester.view.physicalSize = const Size(320, 480);
    await tester.pump();
    expect(tester.takeException(), isNull);
  });

  testWidgets('email address, then the emailed code field with one-time-code autofill, signs in', (tester) async {
    final h = Harness((req, body) async {
      if (req.url.path.endsWith('/request-otp')) return (200, {'otpId': 'otp1'});
      if (body['action'] == 'email-code') return (200, session());
      return (404, {});
    });
    final c = await pump(tester, h);

    await tester.enterText(find.byType(TextField), 'j@ak.com');
    await tester.tap(find.text('Email me a code'));
    await tester.pumpAndSettle();
    expect(find.text('Check your email'), findsOneWidget);
    expect(find.textContaining('j@ak.com', findRichText: true), findsOneWidget);

    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.autofillHints, [AutofillHints.oneTimeCode]);
    expect(find.text('Send a new code in 30s'), findsOneWidget);

    // The sixth digit sends by itself.
    await tester.enterText(find.byType(TextField), '12345');
    await tester.pump();
    expect(h.requests.where((r) => r.$2['action'] == 'email-code'), isEmpty);
    await tester.enterText(find.byType(TextField), '123456');
    await tester.pumpAndSettle();
    expect(h.requests.where((r) => r.$2['action'] == 'email-code').single.$2['code'], '123456');
    expect(c.read(authStateProvider), isNotNull);
  });

  testWidgets('a wrong emailed code clears the field and says why', (tester) async {
    final h = Harness((req, body) async {
      if (req.url.path.endsWith('/request-otp')) return (200, {'otpId': 'otp1'});
      return (400, {'error': 'That code is wrong or has expired.'});
    });
    await pump(tester, h);
    await tester.enterText(find.byType(TextField), 'j@ak.com');
    await tester.tap(find.text('Email me a code'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '999999');
    await tester.pumpAndSettle();
    expect(find.text('That code is wrong or has expired.'), findsOneWidget);
    expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, isEmpty);
  });

  testWidgets('password mode: remembered, autofill hints, wrong password message', (tester) async {
    final h = Harness((_, body) async => (400, {'error': 'Email or password is incorrect.'}));
    final c = await pump(tester, h);
    await tester.tap(find.text('Sign in with password instead'));
    await tester.pumpAndSettle();
    expect(c.read(authControllerProvider).mode, SignInMode.password);
    final fields = tester.widgetList<TextField>(find.byType(TextField)).toList();
    expect(fields[0].autofillHints, contains(AutofillHints.username));
    expect(fields[1].autofillHints, [AutofillHints.password]);
    expect(fields[1].obscureText, isTrue);

    await tester.enterText(find.byType(TextField).at(0), 'j@ak.com');
    await tester.enterText(find.byType(TextField).at(1), 'nope');
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Email or password is incorrect.'), findsOneWidget);
  });

  testWidgets('region line opens the picker; choosing India switches site', (tester) async {
    final h = Harness((_, _) async => (404, {}));
    final c = await pump(tester, h);
    await tester.tap(find.textContaining('Change', findRichText: true));
    await tester.pumpAndSettle();
    expect(find.text('Where is your firm?'), findsOneWidget);
    expect(find.text('app.in.councilgpt.com'), findsOneWidget);
    await tester.tap(find.text('India'));
    await tester.pumpAndSettle();
    expect(c.read(siteProvider), Site.india);
    expect(find.textContaining('India', findRichText: true), findsOneWidget);
  });

  testWidgets('Advanced: a custom address is checked, then used', (tester) async {
    final h = Harness((_, _) async => (404, {}));
    final c = await pump(tester, h);
    await tester.tap(find.textContaining('Change', findRichText: true));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Advanced'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).last, 'http://example.com');
    await tester.tap(find.text('Use this address'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Use https://'), findsOneWidget);
    expect(c.read(siteProvider), Site.us);

    await tester.enterText(find.byType(TextField).last, 'http://localhost:3100');
    await tester.tap(find.text('Use this address'));
    await tester.pumpAndSettle();
    expect(c.read(siteProvider).baseUrl, 'http://localhost:3100');
    expect(find.textContaining('localhost', findRichText: true), findsOneWidget);
  });

  testWidgets('authenticator setup shows the key, copies it, and opens the otpauth link', (tester) async {
    final h = Harness((req, body) async {
      if (body['action'] == 'password') return (200, {'pending': 'lp1.t', 'step': 'setup', 'email': 'j@ak.com'});
      if (body['action'] == 'setup') {
        return (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://totp/CouncilGPT:j%40ak.com?secret=JBSWY3DPEHPK3PXP&issuer=CouncilGPT', 'qr': '<svg/>'});
      }
      return (404, {});
    });
    final c = await pump(tester, h, prefs: {signInModeKey: 'password'});
    await c.read(authControllerProvider.notifier).signInWithPassword('j@ak.com', 'pw');
    await tester.pumpAndSettle();

    expect(find.text('Set up two-step sign-in'), findsOneWidget);
    expect(find.text('JBSW Y3DP EHPK 3PXP'), findsOneWidget);
    expect(find.text('Copy'), findsOneWidget);

    final copied = <String>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'Clipboard.setData') copied.add((call.arguments as Map)['text'] as String);
      return null;
    });
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
    await tester.tap(find.text('Copy'));
    await tester.pump();
    expect(copied, ['JBSWY3DPEHPK3PXP']);
    await tester.pump(const Duration(seconds: 5));

    await tester.tap(find.text('Open in authenticator app'));
    await tester.pump();
    expect(h.launched.single.scheme, 'otpauth');
    expect(h.launched.single.queryParameters['secret'], 'JBSWY3DPEHPK3PXP');

    // No authenticator on the phone: say so.
    h.launchResult = false;
    await tester.tap(find.text('Open in authenticator app'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.textContaining('No authenticator app found'), findsOneWidget);
    await tester.pump(const Duration(seconds: 5));
  });

  testWidgets('recovery codes: Continue stays off until "I saved them"; then the sign-in area gives way', (tester) async {
    final h = Harness((req, body) async {
      if (body['action'] == 'password') return (200, {'pending': 'lp1.t', 'step': 'setup', 'email': 'j@ak.com'});
      if (body['action'] == 'setup') return (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://x', 'qr': ''});
      if (body['action'] == 'setup-confirm') return (200, {...session(), 'recovery_codes': ['aaaaa-bbbbb', 'ccccc-ddddd']});
      return (404, {});
    });
    final c = await pump(tester, h, home: const AuthGate());
    await c.read(authControllerProvider.notifier).signInWithPassword('j@ak.com', 'pw');
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '482913');
    await tester.pumpAndSettle();

    // Signed in underneath, but the codes are still on screen.
    expect(c.read(authStateProvider), isNotNull);
    expect(find.text('Save your recovery codes'), findsOneWidget);
    expect(find.text('aaaaa-bbbbb'), findsOneWidget);
    expect(find.text('Signed in'), findsNothing);
    final cont = find.widgetWithText(FilledButton, 'Continue');
    expect(tester.widget<FilledButton>(cont).onPressed, isNull);

    await tester.tap(find.text('I saved them'));
    await tester.pump();
    expect(tester.widget<FilledButton>(cont).onPressed, isNotNull);
    await tester.tap(cont);
    await tester.pumpAndSettle();
    expect(find.text('Signed in'), findsOneWidget);
    expect(find.text('J. Smith'), findsOneWidget);
    expect(find.text('Sign out'), findsOneWidget);
    expect(find.text('aaaaa-bbbbb'), findsNothing);
  });

  testWidgets('invitation: a pasted link opens the form; the form creates the account', (tester) async {
    final code = 'B' * 32;
    final h = Harness((req, body) async {
      if (req.method == 'GET' && req.url.path == '/api/os/people/redeem') {
        return (200, {'kind': 'invite', 'email': 'new@ak.com', 'name': 'New Person', 'role': 'associate', 'firm': 'Ashford Keane LLP'});
      }
      if (req.method == 'POST' && req.url.path == '/api/os/people/redeem') return (200, {'email': 'new@ak.com'});
      if (body['action'] == 'password') return (200, session());
      return (404, {});
    });
    final c = await pump(tester, h, home: const AuthGate());

    await tester.tap(find.text('Have an invitation link?'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'https://app.us.councilgpt.com/invite/$code');
    await tester.pump();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();

    expect(find.text('Join Ashford Keane LLP'), findsOneWidget);
    expect(find.text('You are invited as an associate.'), findsOneWidget);
    final fields = tester.widgetList<TextField>(find.byType(TextField)).toList();
    expect(fields[0].readOnly, isTrue);
    expect(fields[2].autofillHints, [AutofillHints.newPassword]);

    await tester.enterText(find.byType(TextField).at(2), 'a-long-password');
    await tester.enterText(find.byType(TextField).at(3), 'a-long-password');
    await tester.tap(find.text('Create account'));
    await tester.pumpAndSettle();
    expect(c.read(authStateProvider), isNotNull);
    expect(find.text('Sign out'), findsOneWidget);
  });

  testWidgets('an expired invitation says so and goes back to sign in', (tester) async {
    final h = Harness((_, _) async => (404, {'error': 'This link has expired or was already used'}));
    final c = await pump(tester, h);
    unawaited(c.read(authControllerProvider.notifier).openInvite('C' * 32));
    await tester.pumpAndSettle();
    expect(find.text('Link expired'), findsOneWidget);
    await tester.tap(find.text('Go to sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Email me a code'), findsOneWidget);
  });

  testWidgets('sign out returns to the sign-in screen', (tester) async {
    final h = Harness((_, _) async => (200, session()));
    final c = await pump(tester, h, home: const AuthGate(), prefs: {signInModeKey: 'password'});
    await c.read(authControllerProvider.notifier).signInWithPassword('j@ak.com', 'pw');
    await tester.pumpAndSettle();
    expect(find.text('Sign out'), findsOneWidget);
    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();
    expect(find.text('Sign in'), findsWidgets);
    expect(c.read(authStateProvider), isNull);
  });

  group('every stage fits a small phone at the largest text size, light and dark', () {
    for (final dark in [false, true]) {
      testWidgets('dark: $dark', (tester) async {
        final h = Harness((req, body) async {
          if (body['action'] == 'password') return (200, {'pending': 'lp1.t', 'step': 'setup', 'email': 'someone.with.a.long.address@a-large-firm-name.example.com'});
          if (body['action'] == 'setup') return (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://x', 'qr': ''});
          if (body['action'] == 'setup-confirm') return (200, {...session(), 'recovery_codes': ['aaaaa-bbbbb', 'ccccc-ddddd', 'eeeee-fffff', 'ggggg-hhhhh']});
          if (req.method == 'GET') return (200, {'kind': 'invite', 'email': 'new@ak.com', 'name': 'New Person', 'role': 'associate', 'firm': 'Ashford Keane LLP and Partners'});
          return (404, {});
        });
        final c = await pump(tester, h, dark: dark, textScale: 2, home: const AuthGate());
        tester.view.physicalSize = const Size(320, 568);
        final flow = c.read(authControllerProvider.notifier);
        Future<void> look(String what) async {
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: what);
        }

        await look('start');
        flow.setMode(SignInMode.password);
        await look('password');
        await flow.signInWithPassword('someone.with.a.long.address@a-large-firm-name.example.com', 'pw');
        await look('setup');
        await tester.enterText(find.byType(TextField).last, '482913');
        await look('recovery codes');
        flow.finishRecoveryCodes();
        await flow.openInvite('D' * 32);
        await look('invite');
        flow.startOver();
        await look('back to start');
      });
    }
  });

  testWidgets('the resend countdown stops its timer at zero and restarts for a new code', (tester) async {
    final timers = <_WatchedTimer>[];
    await runZoned(() async {
      var now = DateTime(2026, 1, 1, 12);
      var sentAt = now.subtract(const Duration(seconds: 28));
      late StateSetter set;
      await tester.pumpWidget(MaterialApp(
        theme: AppTheme.light(),
        home: StatefulBuilder(builder: (context, setState) {
          set = setState;
          return Scaffold(body: ResendButton(sentAt: sentAt, enabled: true, onResend: () {}, now: () => now));
        }),
      ));
      expect(find.text('Send a new code in 2s'), findsOneWidget);
      expect(timers.where((t) => t.isActive), hasLength(1));

      now = now.add(const Duration(seconds: 3));
      await tester.pump(const Duration(seconds: 3));
      expect(find.text('Send a new code'), findsOneWidget);
      expect(timers.where((t) => t.isActive), isEmpty, reason: 'nothing left ticking at zero');

      set(() => sentAt = now);
      await tester.pump();
      expect(find.text('Send a new code in 30s'), findsOneWidget);
      expect(timers.where((t) => t.isActive), hasLength(1));
    }, zoneSpecification: ZoneSpecification(
      createPeriodicTimer: (self, parent, zone, period, f) {
        final t = _WatchedTimer(parent.createPeriodicTimer(zone, period, f));
        timers.add(t);
        return t;
      },
    ));
  });

  testWidgets('sending a new code empties the code field', (tester) async {
    final h = Harness((req, body) async {
      if (req.url.path.endsWith('/request-otp')) return (200, {'otpId': 'otp1'});
      return (404, {});
    });
    var now = DateTime(2026, 1, 1, 12);
    final c = await pump(tester, h, clock: () => now);
    await tester.enterText(find.byType(TextField), 'j@ak.com');
    await tester.tap(find.text('Email me a code'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '123');
    await tester.pump();
    expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, '123');

    now = now.add(const Duration(seconds: 31));
    await tester.pump(const Duration(seconds: 1));
    await tester.tap(find.text('Send a new code'));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, isEmpty);
    expect(h.requests.where((r) => r.$1.endsWith('/request-otp')), hasLength(2));
    expect(c.read(authControllerProvider).stage, AuthStage.emailCode);
  });

  for (final scale in [1.0, 1.5]) {
    testWidgets('recovery codes at text scale $scale: a code never wraps', (tester) async {
      final h = Harness((req, body) async {
        if (body['action'] == 'password') return (200, {'pending': 'lp1.t', 'step': 'setup', 'email': 'a@b.co'});
        if (body['action'] == 'setup') return (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://x', 'qr': ''});
        if (body['action'] == 'setup-confirm') {
          return (200, {...session(), 'recovery_codes': ['aaaaa-bbbbb', 'ccccc-ddddd', 'eeeee-fffff', 'ggggg-hhhhh']});
        }
        return (404, {});
      });
      final c = await pump(tester, h, textScale: scale, home: const AuthGate());
      tester.view.physicalSize = const Size(320, 640);
      await c.read(authControllerProvider.notifier).signInWithPassword('a@b.co', 'pw');
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, '482913');
      await tester.pumpAndSettle();
      final first = tester.getSize(find.text('aaaaa-bbbbb'));
      final second = tester.getTopLeft(find.text('ccccc-ddddd'));
      expect(first.height, lessThan(30 * scale), reason: 'one line');
      if (scale > 1.3) {
        expect(second.dx, tester.getTopLeft(find.text('aaaaa-bbbbb')).dx, reason: 'single column');
      } else {
        expect(second.dx, greaterThan(tester.getTopLeft(find.text('aaaaa-bbbbb')).dx), reason: 'two columns');
      }
    });
  }

  testWidgets('a lookup that failed offers Try again instead of calling the link expired', (tester) async {
    var ok = false;
    final h = Harness((req, body) async {
      if (ok) return (200, {'kind': 'invite', 'email': 'n@ak.com', 'name': 'N', 'role': 'partner', 'firm': 'Ashford Keane LLP'});
      return (503, {'error': 'The firm server is starting up.'});
    });
    final c = await pump(tester, h);
    unawaited(c.read(authControllerProvider.notifier).openInvite('E' * 32));
    await tester.pumpAndSettle();
    expect(find.text('Could not open the link'), findsOneWidget);
    expect(find.text('The firm server is starting up.'), findsOneWidget);
    expect(find.text('Link expired'), findsNothing);
    ok = true;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Join Ashford Keane LLP'), findsOneWidget);
  });
}

class _WatchedTimer implements Timer {
  _WatchedTimer(this.inner);
  final Timer inner;
  @override
  void cancel() => inner.cancel();
  @override
  bool get isActive => inner.isActive;
  @override
  int get tick => inner.tick;
}
