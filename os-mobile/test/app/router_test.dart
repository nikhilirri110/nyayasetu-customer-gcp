import 'package:councilgpt_os/app/platform_only_screen.dart';
import 'package:councilgpt_os/app/routes.dart';
import 'package:councilgpt_os/app/router.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/features/admin/admin_screen.dart';
import 'package:councilgpt_os/features/approvals/approval_screen.dart';
import 'package:councilgpt_os/features/approvals/approvals_screen.dart';
import 'package:councilgpt_os/features/auth/auth_controller.dart';
import 'package:councilgpt_os/features/browser/browser_screen.dart';
import 'package:councilgpt_os/features/browser/browser_task_screen.dart';
import 'package:councilgpt_os/features/calendar/calendar_screen.dart';
import 'package:councilgpt_os/features/inbox/inbox_item_screen.dart';
import 'package:councilgpt_os/features/inbox/inbox_screen.dart';
import 'package:councilgpt_os/features/library/library_screen.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/features/matters/matters_screen.dart';
import 'package:councilgpt_os/features/matters/new_matter_screen.dart';
import 'package:councilgpt_os/features/identity/identity_page.dart' show IdentityPage;
import 'package:councilgpt_os/features/settings/settings_screen.dart';
import 'package:councilgpt_os/features/today/today_screen.dart';
import 'package:councilgpt_os/features/voice/voice_screen.dart';
import 'package:councilgpt_os/features/work/work_product_screen.dart';
import 'package:councilgpt_os/features/work/work_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import '../core/pb_client_test.dart' show fakeJwt;
import 'app_rig.dart';

Future<Map<String, dynamic>> _session() async => {
  'token': fakeJwt(),
  'record': userJson(),
};

void main() {
  group('appRedirect', () {
    const out = SessionView(signedIn: false);
    const inn = SessionView(signedIn: true);

    test('signed out goes to sign-in and remembers where it was headed', () {
      expect(appRedirect(Uri.parse('/approvals/a1'), out), '/sign-in?from=%2Fapprovals%2Fa1');
      expect(appRedirect(Uri.parse('/matters/m1?tab=lisa'), out), '/sign-in?from=%2Fmatters%2Fm1%3Ftab%3Dlisa');
      expect(appRedirect(Uri.parse('/today'), out), '/sign-in', reason: 'the front door needs no memory');
      expect(appRedirect(Uri.parse('/sign-in'), out), isNull);
      expect(appRedirect(Uri.parse('/invite/${'A' * 32}'), out), isNull, reason: 'invitations are open to the signed out');
      expect(appRedirect(Uri.parse('/drive-done'), out), isNull, reason: 'it only closes');
      expect(appRedirect(Uri.parse('councilgptos://drive-done'), inn), '/drive-done');
    });

    test('signed in leaves sign-in for where the person was headed, and only inside the app', () {
      expect(appRedirect(Uri.parse('/sign-in?from=%2Fapprovals%2Fa1'), inn), '/approvals/a1');
      expect(appRedirect(Uri.parse('/sign-in'), inn), '/today');
      expect(appRedirect(Uri.parse('/sign-in?from=https%3A%2F%2Fevil.example'), inn), '/today');
      expect(appRedirect(Uri.parse('/sign-in?from=%2F%2Fevil.example'), inn), '/today');
      expect(appRedirect(Uri.parse('/'), inn), '/today');
      expect(appRedirect(Uri.parse('/approvals'), inn), isNull);
    });

    test('recovery codes keep the person on the sign-in area; no firm means the web screen', () {
      const codes = SessionView(signedIn: true, seeingRecoveryCodes: true);
      expect(appRedirect(Uri.parse('/today'), codes), '/sign-in');
      expect(appRedirect(Uri.parse('/sign-in'), codes), isNull);
      expect(appRedirect(Uri.parse('/approvals/a1'), codes), '/sign-in?from=%2Fapprovals%2Fa1', reason: 'a link that arrives meanwhile is remembered');
      expect(appRedirect(Uri.parse('/today'), codes), '/sign-in');
      const noFirm = SessionView(signedIn: true, hasFirm: false);
      expect(appRedirect(Uri.parse('/today'), noFirm), '/platform');
      expect(appRedirect(Uri.parse('/platform'), noFirm), isNull);
      expect(appRedirect(Uri.parse('/platform'), inn), '/today');
    });

    test('links from outside become the app\'s own paths', () {
      expect(appRedirect(Uri.parse('councilgptos://approvals/a1'), inn), '/approvals/a1');
      expect(appRedirect(Uri.parse('councilgptos://matters/m1?tab=plan'), inn), '/matters/m1?tab=plan');
      expect(appRedirect(Uri.parse('councilgptos://today'), inn), '/today');
      expect(appRedirect(Uri.parse('councilgptos:///inbox'), inn), '/inbox');
      expect(appRedirect(Uri.parse('https://app.us.councilgpt.com/m/browser/t1'), inn), '/browser/t1');
      expect(appRedirect(Uri.parse('/m/inbox'), inn), '/inbox');
      expect(appRedirect(Uri.parse('/m'), inn), '/today');
      expect(appRedirect(Uri.parse('https://app.us.councilgpt.com/m/invite/${'A' * 32}'), inn), '/invite/${'A' * 32}?at=app.us.councilgpt.com');
      expect(appRedirect(Uri.parse('https://app.us.councilgpt.com/somewhere'), inn), '/today', reason: 'not one of ours');
    });
  });

  testWidgets('signed_out_redirects_to_sign_in', (tester) async {
    final rig = await pumpApp(tester, signedIn: false);
    expect(rig.location, '/sign-in');
    expect(find.text('Email me a code'), findsOneWidget);
    expect(find.text('Matters'), findsNothing, reason: 'no tab bar before sign-in');

    // A link opened while signed out waits at sign-in, then carries on after.
    rig.router.go('councilgptos://approvals/a1');
    await tester.pumpAndSettle();
    expect(rig.location, '/sign-in?from=%2Fapprovals%2Fa1');
    expect(find.byType(ApprovalScreen), findsNothing);

    rig.store.save(fakeJwt(), RecordModel.fromJson(userJson()));
    await tester.pumpAndSettle();
    expect(rig.location, '/approvals/a1');
    expect(find.byType(ApprovalScreen), findsOneWidget);

    // Signing out (or a refused token) goes straight back to sign-in.
    rig.store.clear();
    await tester.pumpAndSettle();
    expect(rig.location, startsWith('/sign-in'));
    expect(find.text('Email me a code'), findsOneWidget);
  });

  testWidgets('deep_link_paths_resolve_to_routes', (tester) async {
    // The calendar is on, so /calendar opens the calendar rather than its "off" note.
    final rig = await pumpApp(tester, firmRecord: firmJson(calendar: true));
    expect(rig.location, '/today');
    expect(find.byType(TodayScreen), findsOneWidget);

    Future<void> opens(String link, Type screen, {String? at}) async {
      rig.router.go(link);
      await tester.pumpAndSettle();
      expect(find.byType(screen), findsOneWidget, reason: link);
      expect(rig.location, at ?? link, reason: link);
    }

    await opens('/today', TodayScreen);
    await opens('/matters', MattersScreen);
    await opens('/matters/new', NewMatterScreen);
    await opens('/matters/m1', MatterScreen);
    await opens('/approvals', ApprovalsScreen);
    await opens('/approvals/a1', ApprovalScreen);
    await opens('/inbox', InboxScreen);
    await opens('/inbox/i1', InboxItemScreen);
    await opens('/calendar', CalendarScreen);
    await opens('/work', WorkScreen);
    await opens('/work/w1', WorkProductScreen);
    await opens('/library', LibraryScreen);
    await opens('/browser', BrowserScreen);
    await opens('/browser/t1', BrowserTaskScreen);
    await opens('/admin', AdminScreen);
    await opens('/settings', SettingsScreen);
    await opens('/settings/identity', IdentityPage);
    // The retired "Name on cause lists" page's address opens the identity page.
    await opens('/settings/causelist', IdentityPage, at: '/settings/identity');
    await opens('/voice', VoiceScreen);
    await opens('/approvals', ApprovalsScreen);

    // `new` is the new-matter screen, not a matter called "new".
    rig.router.go('/matters/new');
    await tester.pumpAndSettle();
    expect(find.byType(MatterScreen), findsNothing);

    // The matter screen gets its query: tab, issue and document.
    rig.router.go('/matters/m9?tab=court&issue=i3&doc=d4');
    await tester.pumpAndSettle();
    final matter = tester.widget<MatterScreen>(find.byType(MatterScreen));
    expect((matter.id, matter.tab, matter.issue, matter.doc), ('m9', 'court', 'i3', 'd4'));

    // Push targets, after the /m prefix is dropped, and the app's own scheme.
    await opens('councilgptos://approvals/a2', ApprovalScreen, at: '/approvals/a2');
    await opens('https://app.us.councilgpt.com/m/matters/m2?tab=lisa', MatterScreen, at: '/matters/m2?tab=lisa');
    await opens('/m/inbox', InboxScreen, at: '/inbox');
    await opens('councilgptos://browser/t2', BrowserTaskScreen, at: '/browser/t2');

    // Every pattern in the table is a real route.
    for (final pattern in AppRoutes.linkPatterns.where((p) => !p.startsWith('/invite'))) {
      rig.router.go(pattern.replaceAll(':id', 'x1'));
      await tester.pumpAndSettle();
      expect(find.text("That page isn't in the app"), findsNothing, reason: pattern);
    }

    // Something that is not in the table says so, in place.
    rig.router.go('/nowhere');
    await tester.pumpAndSettle();
    expect(find.text("That page isn't in the app"), findsOneWidget);
    await tester.tap(find.text('Go to Today'));
    await tester.pumpAndSettle();
    expect(find.byType(TodayScreen), findsOneWidget);
    expect(rig.container.read(authStateProvider), isNotNull, reason: 'a bad link never signs anyone out');
  });

  testWidgets('a deep link opened from a tab backs out to that tab', (tester) async {
    final rig = await pumpApp(tester);
    rig.router.go('/approvals/a1');
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(rig.location, '/approvals');
    expect(find.byType(ApprovalsScreen), findsOneWidget);
  });

  testWidgets('a screen with nothing under it goes back to Today', (tester) async {
    final rig = await pumpApp(tester);
    rig.router.go('/settings');
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(rig.location, '/today');
  });

  testWidgets('a person with no firm sees the web screen and can only sign out', (tester) async {
    final launched = <Uri>[];
    final rig = await pumpApp(
      tester,
      firm: '',
      overrides: [
        webLauncherProvider.overrideWithValue((uri) async {
          launched.add(uri);
          return true;
        }),
      ],
    );
    expect(rig.location, '/platform');
    expect(find.text('Platform administration is on the web.'), findsOneWidget);
    expect(find.text('Matters'), findsNothing);

    rig.router.go('/matters');
    await tester.pumpAndSettle();
    expect(rig.location, '/platform');

    await tester.tap(find.text('Open on the web'));
    await tester.pump();
    expect(launched.single.toString(), 'https://app.us.councilgpt.com/platform');

    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();
    expect(rig.container.read(authStateProvider), isNull);
    expect(find.text('Email me a code'), findsOneWidget);
  });

  testWidgets('a deep link that arrives while the recovery codes are showing is kept and opened after them', (tester) async {
    final rig = await pumpApp(
      tester,
      signedIn: false,
      api: (r) async => (200, {...(await _session()), 'recovery_codes': ['aaaaa-bbbbb', 'ccccc-ddddd']}),
    );
    final auth = rig.container.read(authControllerProvider.notifier);
    await auth.signInWithPassword('j.smith@ashfordkeane.com', 'pw');
    await tester.pumpAndSettle();
    expect(find.text('Save your recovery codes'), findsOneWidget);

    rig.router.go('councilgptos://approvals/a1');
    await tester.pumpAndSettle();
    expect(rig.location, '/sign-in?from=%2Fapprovals%2Fa1');
    expect(find.text('Save your recovery codes'), findsOneWidget, reason: 'the codes stay up');

    auth.finishRecoveryCodes();
    await tester.pumpAndSettle();
    expect(rig.location, '/approvals/a1');
    expect(find.byType(ApprovalScreen), findsOneWidget);
  });

  testWidgets('councilgptos://drive-done that reaches the router just closes, with no error page', (tester) async {
    final rig = await pumpApp(tester);
    rig.router.go('/approvals');
    await tester.pumpAndSettle();
    rig.router.go('councilgptos://drive-done');
    await tester.pumpAndSettle();
    expect(find.text("That page isn't in the app"), findsNothing);
    expect(rig.location, '/today');
    expect(find.byType(TodayScreen), findsOneWidget);

    // From a screen opened on top of another, it goes back one.
    rig.router.push('/settings');
    await tester.pumpAndSettle();
    rig.router.push('/drive-done');
    await tester.pumpAndSettle();
    expect(find.byType(SettingsScreen), findsOneWidget);
    expect(find.text("That page isn't in the app"), findsNothing);
  });

  group('invitation links', () {
    final code = 'B' * 32;
    Future<(int, Object)> redeem(http_) async => (
      200,
      {'kind': 'invite', 'email': 'new@ak.com', 'name': 'New Person', 'role': 'associate', 'firm': 'Ashford Keane LLP'},
    );

    testWidgets('signed out: the link opens the invitation form', (tester) async {
      final rig = await pumpApp(tester, signedIn: false, api: (r) => redeem(r));
      rig.router.go('councilgptos://invite/$code');
      await tester.pumpAndSettle();
      expect(rig.location, '/sign-in');
      expect(find.text('Join Ashford Keane LLP'), findsOneWidget);
    });

    testWidgets('signed in: a sheet asks to sign out; Not now forgets the link and nothing changes', (tester) async {
      final rig = await pumpApp(tester, api: (r) => redeem(r));
      rig.router.go('councilgptos://invite/$code');
      await tester.pumpAndSettle();
      expect(find.text('Sign out to accept this invitation'), findsOneWidget);
      expect(rig.location, '/today');
      expect(rig.container.read(authControllerProvider.notifier).pendingInviteLink, isNotNull);
      expect(rig.container.read(authStateProvider), isNotNull);

      await tester.tap(find.text('Not now'));
      await tester.pumpAndSettle();
      expect(find.text('Sign out to accept this invitation'), findsNothing);
      expect(rig.container.read(authControllerProvider.notifier).pendingInviteLink, isNull);
      expect(rig.container.read(authStateProvider), isNotNull, reason: 'still signed in');
    });

    testWidgets('signed in: Sign out from the sheet opens the invitation', (tester) async {
      final rig = await pumpApp(tester, api: (r) => redeem(r));
      rig.router.go('councilgptos://invite/$code');
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Sign out'));
      await tester.pumpAndSettle();
      expect(rig.container.read(authStateProvider), isNull);
      expect(find.text('Join Ashford Keane LLP'), findsOneWidget);
      expect(rig.container.read(authControllerProvider.notifier).pendingInviteLink, isNull);
    });

    testWidgets('a session that ends on its own (a 401) drops the waiting link', (tester) async {
      final rig = await pumpApp(tester, api: (r) => redeem(r));
      rig.router.go('councilgptos://invite/$code');
      await tester.pumpAndSettle();
      expect(rig.container.read(authControllerProvider.notifier).pendingInviteLink, isNotNull);

      rig.store.clear(); // what a refused token does
      await tester.pumpAndSettle();
      expect(rig.container.read(authControllerProvider.notifier).pendingInviteLink, isNull);
      expect(rig.container.read(pendingInviteProvider), isNull);
      expect(find.text('Email me a code'), findsOneWidget, reason: 'sign-in, not the invitation form');
    });
  });
}
