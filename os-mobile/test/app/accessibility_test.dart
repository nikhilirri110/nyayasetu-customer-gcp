import 'package:councilgpt_os/app/routes.dart';
import 'package:councilgpt_os/core/lifecycle.dart' show ConnectivitySource, connectivitySourceProvider;
import 'package:councilgpt_os/features/voice/audio_io.dart';
import 'package:councilgpt_os/ui/decision_bar.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../features/voice_fakes.dart';
import 'app_rig.dart';

/// The screens a lawyer lives in, light and dark: every control has a name and
/// a 44pt target, and at twice the text size the decisions are whole on a
/// 390pt phone. (Text contrast is checked from the tokens in contrast_test.dart:
/// the screenshot-based textContrastGuideline misreads 11pt pill labels, whose
/// antialiased glyphs are fewer pixels than the pill's border.)

class _Online implements ConnectivitySource {
  @override
  Future<bool> isUp() async => true;

  @override
  Stream<bool> get changes => const Stream.empty();
}

Map<String, dynamic> _firm() => {
  'id': 'f1',
  'collectionName': 'firms',
  'name': 'Ashford Keane LLP',
  'settings': {
    'model_policy': {'voice_agent': true, 'email_triage': true, 'calendar': true},
  },
};

Map<String, dynamic> _matter() => {
  ...matterJson('m1', 'Project Carnation', number: '22-1020', lisa: 'working'),
  'client': 'c1',
  'team': ['u1'],
  'responsible_partner': 'u1',
  'lisa_note': 'Reading the data room',
  'objective': 'Close the acquisition by the signing date',
  'health': <String, dynamic>{},
};

Map<String, dynamic> _approval() => {
  'id': 'a1',
  'collectionName': 'approvals',
  'matter': 'm1',
  'title': 'Send the consent request to Acme',
  'status': 'pending',
  'action': 'email.send_external',
  'required_role': 'any',
  'risk_class': 3,
  'basis_count': 4,
  'unresolved_count': 0,
  'summary': 'Asks Acme to consent to the assignment.',
  'reason': 'The supply agreement needs consent before closing.',
  'policy': 'Class 3 needs a lawyer to approve (execution_policy.class_3)',
  'payload': {
    'to': ['legal@acme-corp.com'],
    'cc': <String>[],
    'subject': 'Consent to assignment',
    'body': 'Dear Acme,\n\nWe write to ask for your consent.',
  },
  'created': '2026-10-18 11:00:00.000Z',
  'updated': '2026-10-18 11:00:00.000Z',
};

final _lists = <String, List<Map<String, dynamic>>>{
  'clients': [
    {'id': 'c1', 'collectionName': 'clients', 'name': 'Meridian Holdings'},
  ],
  'users': [
    {'id': 'u1', 'collectionName': 'users', 'name': 'Jordan Smith', 'role': 'partner', 'title': 'Partner'},
  ],
  'issues': [
    for (var i = 0; i < 3; i++)
      {'id': 'i$i', 'collectionName': 'issues', 'matter': 'm1', 'title': 'Assignment needs consent $i', 'severity': 'high', 'status': i == 0 ? 'needs_judgment' : 'open'},
  ],
};

Future<AppRig> _app(WidgetTester tester, {bool dark = false, double textScale = 1}) => pumpApp(
  tester,
  firmRecord: _firm(),
  matters: [_matter()],
  approvals: [_approval()],
  lists: _lists,
  dark: dark,
  textScale: textScale,
  overrides: [voiceAudioProvider.overrideWithValue(FakeAudio.new), connectivitySourceProvider.overrideWithValue(_Online())],
);

const _screens = {
  'Today': '/today',
  'a matter': '/matters/m1',
  'an approval': '/approvals/a1',
  'Lisa voice': AppRoutes.voice,
};

void main() {
  for (final dark in [false, true]) {
    for (final MapEntry(key: name, value: path) in _screens.entries) {
      testWidgets('$name (${dark ? 'dark' : 'light'}): named controls, 44pt targets', (tester) async {
        final semantics = tester.ensureSemantics();
        final rig = await _app(tester, dark: dark);
        if (path == AppRoutes.voice) {
          rig.router.push(path);
        } else {
          rig.router.go(path);
        }
        await tester.pumpAndSettle();
        await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
        await expectLater(tester, meetsGuideline(iOSTapTargetGuideline));
        semantics.dispose();
      });
    }
  }

  for (final path in [
    '/matters',
    '/approvals',
    '/inbox',
    '/calendar',
    '/settings',
    '/matters/m1?tab=lisa',
    '/matters/m1?tab=documents',
    '/matters/m1?tab=issues',
    '/matters/m1?tab=plan',
    '/matters/m1?tab=activity',
  ]) {
    testWidgets('$path: every control has a name and a 44pt target', (tester) async {
      final semantics = tester.ensureSemantics();
      final rig = await _app(tester);
      if (path == '/settings') {
        rig.router.push(path);
      } else {
        rig.router.go(path);
      }
      await tester.pumpAndSettle();
      await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
      await expectLater(tester, meetsGuideline(iOSTapTargetGuideline));
      semantics.dispose();
    });
  }

  testWidgets('VoiceOver and TalkBack read an approval top to bottom: what it is, why, the email, then the decisions', (tester) async {
    final semantics = tester.ensureSemantics();
    final rig = await _app(tester);
    rig.router.go('/approvals/a1');
    await tester.pumpAndSettle();
    // What a screen reader says for each stop: the label, or the tooltip (the back button).
    final order = [for (final n in tester.semantics.simulatedAccessibilityTraversal()) n.label.isEmpty ? n.tooltip : n.label];
    int at(String part) {
      final i = order.indexWhere((l) => l.contains(part));
      expect(i, isNot(-1), reason: '"$part" is read');
      return i;
    }

    final back = at('Back');
    final title = at('Send the consent request to Acme');
    final reason = at('The supply agreement needs consent before closing.');
    final email = at('Consent to assignment');
    final returnIt = at('Return to Lisa');
    final reject = at('Reject');
    expect(back, lessThan(title));
    expect(title, lessThan(reason));
    expect(reason, lessThan(returnIt));
    expect(email, lessThan(returnIt));
    expect(returnIt, lessThan(reject), reason: 'the decisions come last, in the order they sit');
    semantics.dispose();
  });

  for (final path in ['/today', '/matters/m1', '/approvals/a1']) {
    testWidgets('$path at twice the text size: nothing overflows, decisions are whole', (tester) async {
      final rig = await _app(tester, textScale: 2);
      rig.router.go(path);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      if (path.startsWith('/approvals')) {
        final screen = tester.getRect(find.byType(Scaffold).last);
        final bar = find.byType(DecisionBar);
        expect(bar, findsOneWidget);
        final buttons = find.descendant(of: bar, matching: find.bySubtype<ButtonStyleButton>());
        expect(buttons, findsWidgets);
        for (final e in buttons.evaluate()) {
          final label = e.widget.toString();
          final r = tester.getRect(find.byElementPredicate((x) => identical(x, e)));
          expect(r.left, greaterThanOrEqualTo(screen.left), reason: label);
          expect(r.right, lessThanOrEqualTo(screen.right), reason: label);
          expect(r.bottom, lessThanOrEqualTo(screen.bottom), reason: label);
        }
      }
    });
  }
}
