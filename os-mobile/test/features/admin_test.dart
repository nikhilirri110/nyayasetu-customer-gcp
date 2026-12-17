import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/app/platform_only_screen.dart' show webLauncherProvider;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../app/app_rig.dart';

final _seen = <String>[];

Map<String, dynamic> _firm({bool pushShowMatter = false, Map<String, Object> policy = const {}}) => {
  ...firmJson(),
  'push_show_matter': pushShowMatter,
  'settings': {
    'model_policy': {'email_triage': true, ...policy},
    'default_execution_policy': {'class_2': 'approval'},
  },
};

const _deployment = {
  'country': 'US',
  'claude': {
    'provider': 'subscription',
    'region': 'US',
    'where': 'Claude subscription',
    'retention': 'Subscription terms',
    'models': [
      {
        'id': 'claude-opus-5-5',
        'roles': ['Planning'],
      },
    ],
  },
  'reviewer': {'model': '', 'running': false, 'region': 'US'},
  'decisions': {'model': 'typesafe/jev-1.13', 'running': false, 'region': 'US'},
  'voice': {'model': 'gemini-3.8-live', 'where': 'Google Vertex AI, us-central1', 'region': 'US'},
  'transcription': {'model': 'whisper', 'where': 'On this server', 'region': 'LOCAL'},
};

Map<String, dynamic> _people({bool canManage = true, String me = 'u1'}) => {
  'users': [
    {'id': 'u1', 'name': 'Jordan Smith', 'email': 'j.smith@ashfordkeane.com', 'role': 'partner', 'initials': 'JS', 'disabled': false},
    {'id': 'u2', 'name': 'Anika Rao', 'email': 'a.rao@ashfordkeane.com', 'role': 'associate', 'initials': 'AR', 'disabled': false},
    {'id': 'u3', 'name': 'Maya Chen', 'email': 'm.chen@ashfordkeane.com', 'role': 'admin', 'initials': 'MC', 'disabled': false},
    {'id': 'u4', 'name': 'Old Hand', 'email': 'o.hand@ashfordkeane.com', 'role': 'associate', 'initials': 'OH', 'disabled': true},
  ],
  'invites': canManage
      ? [
          {'id': 'i1', 'kind': 'invite', 'email': 'new@ashfordkeane.com', 'name': 'New Person', 'role': 'associate', 'expires': '2026-10-25 00:00:00.000Z'},
        ]
      : [],
  'canManage': canManage,
  'me': me,
  'seats': 10,
  'plan': 'Pilot',
};

Future<(int, Object)> _defaultApi(http.Request req) async {
  final p = req.url.path;
  if (p == '/api/os/deployment') return (200, _deployment);
  if (p == '/api/os/audit-verify') return (200, {'events': 20, 'tampered': 0, 'orphaned': 0, 'ok': true, 'checked_at': '2026-10-18 12:00:00.000Z'});
  if (p == '/api/os/people') return (200, _people());
  if (p == '/api/os/auth/two-factor/firm') return (200, {'required': false, 'people': {'u1': true, 'u2': false, 'u3': false}});
  return (200, {'ok': true});
}

Future<AppRig> _pump(
  WidgetTester tester, {
  String role = 'partner',
  Map<String, dynamic>? firm,
  Future<(int, Object)> Function(http.Request req)? api,
  Map<String, List<Map<String, dynamic>>> lists = const {},
  List<Uri>? launched,
  bool dark = false,
  double textScale = 1,
}) {
  _seen.clear();
  return pumpApp(
    tester,
    role: role,
    firmRecord: firm ?? _firm(),
    lists: lists,
    dark: dark,
    textScale: textScale,
    api: (req) async {
      _seen.add('${req.method} ${req.url.path}${req.url.hasQuery ? '?${req.url.query}' : ''}');
      return (api ?? _defaultApi)(req);
    },
    overrides: [
      webLauncherProvider.overrideWithValue((uri) async {
        launched?.add(uri);
        return true;
      }),
    ],
  );
}

Future<void> _open(WidgetTester tester, AppRig rig, String path) async {
  unawaited(rig.router.push(path));
  await tester.pumpAndSettle();
}

Future<void> _tapRow(WidgetTester tester, String label) async {
  await tester.scrollUntilVisible(find.text(label), 200, scrollable: find.byType(Scrollable).last);
  await tester.ensureVisible(find.text(label));
  await tester.pumpAndSettle();
  await tester.tap(find.text(label));
  await tester.pumpAndSettle();
}

Switch _switchFor(WidgetTester tester, String title) =>
    tester.widget<Switch>(find.descendant(of: find.ancestor(of: find.text(title), matching: find.byType(InkWell)).first, matching: find.byType(Switch)));

void main() {
  group('admin_hidden_for_non_admin', () {
    for (final role in ['partner', 'associate', 'paralegal', 'knowledge']) {
      testWidgets('$role: Admin opens, Billing and Data are not offered', (tester) async {
        final rig = await _pump(tester, role: role);
        await _open(tester, rig, '/admin');
        expect(find.text('Governance and trust'), findsOneWidget);
        expect(find.text('People'), findsWidgets);
        expect(find.text('Model governance and policies'), findsOneWidget);
        expect(find.text('Billing'), findsNothing);
        expect(find.text('Data exports'), findsNothing);
        expect(find.text('View only'), role == 'partner' ? findsNothing : findsOneWidget);
      });
    }

    testWidgets('at the largest text the headline stays whole words', (tester) async {
      final rig = await _pump(tester, textScale: 3.1);
      await _open(tester, rig, '/admin');
      final p = tester.renderObject<RenderParagraph>(find.text('Governance and trust'));
      expect(p.textScaler.scale(26), lessThanOrEqualTo(26 * 2), reason: 'display text is capped so "Governance" fits on a line');
      expect(tester.takeException(), isNull);
    });

    testWidgets('admin: Billing and Data are offered', (tester) async {
      final rig = await _pump(tester, role: 'admin');
      await _open(tester, rig, '/admin');
      await tester.scrollUntilVisible(find.text('Data exports'), 200, scrollable: find.byType(Scrollable).last);
      expect(find.text('Billing'), findsOneWidget);
      expect(find.text('Data exports'), findsOneWidget);
    });

    testWidgets('an associate sees the firm controls but cannot change them', (tester) async {
      final rig = await _pump(tester, role: 'associate');
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'Model governance and policies');
      expect(_switchFor(tester, 'Knowledge graph').onChanged, isNull);
      expect(_switchFor(tester, 'Email triage').value, isTrue);
      expect(find.text('View only'), findsOneWidget);
      await tester.tap(find.text('Knowledge graph'));
      await tester.pumpAndSettle();
      expect(_seen.where((r) => r.startsWith('POST')), isEmpty);
    });
  });

  group('model governance', () {
    testWidgets('a partner flips a firm control; push privacy is for administrators only', (tester) async {
      final rig = await _pump(tester, role: 'partner');
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'Model governance and policies');
      expect(_switchFor(tester, 'Knowledge graph').value, isTrue, reason: 'on unless turned off');
      expect(_switchFor(tester, "Lisa's browser").value, isFalse, reason: 'off unless turned on');
      await tester.tap(find.text('Knowledge graph'));
      await tester.pumpAndSettle();
      expect(jsonDecode(rig.requests.singleWhere((r) => r.$2 == '/api/os/firm').$3! as String), {'knowledge_graph': false});
      expect(_switchFor(tester, 'Knowledge graph').value, isFalse);

      await tester.scrollUntilVisible(find.text('Show the matter reference in phone notifications'), 200, scrollable: find.byType(Scrollable).last);
      expect(_switchFor(tester, 'Show the matter reference in phone notifications').onChanged, isNull);
      expect(find.text('Administrators only'), findsOneWidget);
    });

    testWidgets('an admin turns on the matter reference in phone notifications', (tester) async {
      final rig = await _pump(tester, role: 'admin');
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'Model governance and policies');
      await _tapRow(tester, 'Show the matter reference in phone notifications');
      expect(jsonDecode(rig.requests.singleWhere((r) => r.$2 == '/api/os/firm').$3! as String), {'push_show_matter': true});
      expect(find.text('Phone notifications updated. Recorded in the audit trail.'), findsOneWidget);
    });

    testWidgets('a refused change goes back with the reason', (tester) async {
      final rig = await _pump(
        tester,
        role: 'partner',
        api: (req) async => req.url.path == '/api/os/firm' ? (403, {'error': 'Admins and partners only'}) : _defaultApi(req),
      );
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'Model governance and policies');
      await tester.tap(find.text('Knowledge graph'));
      await tester.pumpAndSettle();
      expect(_switchFor(tester, 'Knowledge graph').value, isTrue);
      expect(find.text('Not changed. Admins and partners only'), findsOneWidget);
    });

    testWidgets('the default execution policy and the models in use show', (tester) async {
      final rig = await _pump(tester);
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'Model governance and policies');
      await tester.scrollUntilVisible(find.text('Internal system change'), 200, scrollable: find.byType(Scrollable).last);
      expect(find.text('Lawyer approval'), findsWidgets, reason: 'class 2 set to approval by the firm');
      await tester.scrollUntilVisible(find.text('claude-opus-5-5'), 200, scrollable: find.byType(Scrollable).last);
      expect(find.text('Not running'), findsWidgets);
    });
  });

  group('people', () {
    testWidgets('an admin changes a role and deactivates after confirming', (tester) async {
      final rig = await _pump(
        tester,
        role: 'admin',
        api: (req) async => req.url.path == '/api/os/people' ? (200, _people(me: 'u3')) : _defaultApi(req),
      );
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'People');
      expect(find.text('To add someone, ask your CouncilGPT contact.'), findsOneWidget);
      expect(find.text('Deactivated'), findsOneWidget);
      await _tapRow(tester, 'Anika Rao');
      await tester.tap(find.text('Change role'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Paralegal').last);
      await tester.pumpAndSettle();
      expect(jsonDecode(rig.requests.singleWhere((r) => r.$2 == '/api/os/people/u2').$3! as String), {'action': 'role', 'role': 'paralegal'});

      await _tapRow(tester, 'Anika Rao');
      await tester.tap(find.text('Deactivate'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Deactivate'));
      await tester.pumpAndSettle();
      expect(jsonDecode(rig.requests.lastWhere((r) => r.$2 == '/api/os/people/u2').$3! as String), {'action': 'deactivate'});
    });

    testWidgets('an admin emails a reset link; a failed email says so', (tester) async {
      var emailed = true;
      final rig = await _pump(
        tester,
        role: 'admin',
        api: (req) async {
          if (req.url.path == '/api/os/people') return (200, _people(me: 'u3'));
          if (req.url.path == '/api/os/people/u2') return (200, {'expires': '2026-10-19 12:00:00.000Z', 'emailed': emailed});
          return _defaultApi(req);
        },
      );
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'People');
      await _tapRow(tester, 'Anika Rao');
      await tester.tap(find.text('Email a password reset link'));
      await tester.pumpAndSettle();
      expect(jsonDecode(rig.requests.singleWhere((r) => r.$2 == '/api/os/people/u2').$3! as String), {'action': 'reset'});
      expect(find.text('Reset link emailed to a.rao@ashfordkeane.com'), findsOneWidget);

      emailed = false;
      await _tapRow(tester, 'Anika Rao');
      await tester.tap(find.text('Email a password reset link'));
      await tester.pumpAndSettle();
      expect(find.text('The reset email to a.rao@ashfordkeane.com could not be sent. Ask your CouncilGPT contact.'), findsOneWidget);
    });

    testWidgets('a partner manages but is not offered roles or reset links, and cannot touch an admin', (tester) async {
      final rig = await _pump(tester, role: 'partner');
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'People');
      await _tapRow(tester, 'Anika Rao');
      expect(find.text('Deactivate'), findsOneWidget);
      expect(find.text('Change role'), findsNothing);
      expect(find.text('Email a password reset link'), findsNothing);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Maya Chen'));
      await tester.pumpAndSettle();
      expect(find.text('Deactivate'), findsNothing, reason: 'a partner cannot change an admin account');
    });

    testWidgets('an associate sees people, view only', (tester) async {
      final rig = await _pump(tester, role: 'associate', api: (req) async => req.url.path == '/api/os/people' ? (200, _people(canManage: false, me: 'u2')) : _defaultApi(req));
      await _open(tester, rig, '/admin');
      await _tapRow(tester, 'People');
      expect(find.text('View only'), findsOneWidget);
      expect(find.text('Open links'), findsNothing);
      expect(_seen.where((r) => r.contains('/two-factor/firm')), isEmpty);
    });
  });

  testWidgets('billing opens the Stripe portal in the browser', (tester) async {
    final launched = <Uri>[];
    final rig = await _pump(
      tester,
      role: 'admin',
      launched: launched,
      api: (req) async {
        if (req.url.path == '/api/os/billing') {
          return (200, {
            'enabled': true,
            'mode': 'stripe',
            'plan': 'Firm',
            'seats': 10,
            'status': 'active',
            'manual': {'price_monthly': 0, 'currency': 'USD', 'paid_through': ''},
            'payments': [],
            'billing': {'status': 'active', 'collection': 'charge_automatically', 'amount': 1250, 'currency': 'usd', 'period_end': '2026-11-18 00:00:00.000Z', 'cancel_at': '', 'trial_ends': '', 'upcoming': null, 'paymentMethod': 'visa 4242'},
            'invoices': [
              {'id': 'in1', 'number': 'AK-0001', 'status': 'paid', 'currency': 'usd', 'total': 1250, 'remaining': 0, 'issued_at': '2026-10-01 00:00:00.000Z', 'due_at': '', 'paid_at': '2026-10-02 00:00:00.000Z', 'hosted_url': 'https://invoice.stripe.com/i/1', 'pdf_url': ''},
            ],
          });
        }
        if (req.url.path == '/api/os/billing/portal') return (200, {'url': 'https://billing.stripe.com/p/session/abc'});
        return _defaultApi(req);
      },
    );
    await _open(tester, rig, '/admin');
    await _tapRow(tester, 'Billing');
    expect(find.text(r'$1,250.00'), findsOneWidget);
    expect(find.text('AK-0001'), findsOneWidget);
    await _tapRow(tester, 'Manage billing');
    expect(_seen, contains('POST /api/os/billing/portal'));
    expect(launched.single.toString(), 'https://billing.stripe.com/p/session/abc');
  });

  testWidgets('data: an admin starts a firm export and sees it build', (tester) async {
    final rig = await _pump(tester, role: 'admin', lists: {
      'data_exports': [
        {'id': 'x1', 'collectionName': 'data_exports', 'scope': 'firm', 'requested_by': 'u1', 'status': 'ready', 'size': 3145728, 'created': '2026-10-17 10:00:00.000Z', 'expires': '2026-10-24 10:00:00.000Z'},
      ],
    });
    await _open(tester, rig, '/admin');
    await _tapRow(tester, 'Data exports');
    expect(find.text('Ready'), findsOneWidget);
    expect(rig.queries.where((q) => q.collection == 'data_exports').first.filter, 'scope = "firm" && requested_by = "u1"');
    await tester.tap(find.text('Export firm data'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(jsonDecode(rig.requests.singleWhere((r) => r.$2 == '/api/os/data/exports').$3! as String), {'scope': 'firm'});
  });

  testWidgets('compliance: a partner sets a control status', (tester) async {
    final rig = await _pump(tester, lists: {
      'compliance_controls': [
        {'id': 'c1', 'collectionName': 'compliance_controls', 'control_id': 'MOD-01', 'domain': 'Models', 'priority': 'Critical', 'requirement': 'Exact model allowlist', 'owner': 'CTO', 'status': 'Not Started', 'evidence': ''},
        {'id': 'c2', 'collectionName': 'compliance_controls', 'control_id': 'LAW-02', 'domain': 'Law', 'priority': 'High', 'requirement': 'Client policy captured', 'owner': 'GC', 'status': 'Verified', 'evidence': 'Matter intake'},
      ],
    });
    await _open(tester, rig, '/admin');
    await _tapRow(tester, 'Compliance readiness');
    expect(find.text('50%'), findsOneWidget);
    expect(find.textContaining('LAW-02'), findsOneWidget, reason: 'workbook order puts LAW first');
    await tester.tap(find.textContaining('MOD-01'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Not started').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Implemented').last);
    await tester.pumpAndSettle();
    expect(jsonDecode(rig.requests.singleWhere((r) => r.$2 == '/api/os/compliance/c1').$3! as String), {'status': 'Implemented'});
  });

  testWidgets('audit: the chain check and recent events', (tester) async {
    final rig = await _pump(tester, lists: {
      'events': [
        {'id': 'e1', 'collectionName': 'events', 'actor_type': 'user', 'actor_label': 'Jordan Smith', 'type': 'policy.updated', 'summary': 'Jordan Smith changed a policy', 'created': '2026-10-18 11:00:00.000Z'},
      ],
    });
    await _open(tester, rig, '/admin');
    await _tapRow(tester, 'Audit and integrity');
    expect(find.text('Intact: no tampering detected'), findsOneWidget);
    expect(find.textContaining('changed a policy'), findsOneWidget);
    await tester.tap(find.text('Verify now'));
    await tester.pumpAndSettle();
    expect(_seen.where((r) => r == 'GET /api/os/audit-verify'), hasLength(2));
  });

  for (final dark in [false, true]) {
    testWidgets('admin fits at text scale 2 (${dark ? 'dark' : 'light'})', (tester) async {
      final rig = await _pump(tester, role: 'admin', dark: dark, textScale: 2);
      await _open(tester, rig, '/admin');
      expect(tester.takeException(), isNull);
      await _tapRow(tester, 'Model governance and policies');
      expect(tester.takeException(), isNull);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await _tapRow(tester, 'People');
      expect(tester.takeException(), isNull);
    });
  }
}
