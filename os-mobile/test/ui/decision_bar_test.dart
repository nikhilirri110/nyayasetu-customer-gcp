import 'dart:async';

import 'package:councilgpt_os/app/theme/theme.dart';
import 'package:councilgpt_os/ui/decision_bar.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

void main() {
  late List<String> haptics;

  setUp(() {
    haptics = [];
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'HapticFeedback.vibrate') {
          haptics.add(call.arguments as String);
        }
        return null;
      },
    );
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      null,
    );
  });

  Widget bar(List<DecisionAction> actions) => themed(
    Align(
      alignment: Alignment.bottomCenter,
      child: DecisionBar(actions: actions),
    ),
  );

  bool enabled(WidgetTester tester, String label) {
    final button = tester.widget<ButtonStyleButton>(
      find.ancestor(of: find.text(label), matching: find.bySubtype<ButtonStyleButton>()),
    );
    return button.onPressed != null;
  }

  testWidgets('decision_bar_is_single_flight', (tester) async {
    final gate = Completer<void>();
    var approves = 0;
    var rejects = 0;
    await tester.pumpWidget(
      bar([
        DecisionAction(
          label: 'Approve',
          kind: DecisionKind.primary,
          onPressed: () {
            approves++;
            return gate.future;
          },
        ),
        DecisionAction(
          label: 'Reject',
          kind: DecisionKind.destructive,
          onPressed: () async => rejects++,
        ),
      ]),
    );

    expect(enabled(tester, 'Approve'), isTrue);
    expect(enabled(tester, 'Reject'), isTrue);

    await tester.tap(find.text('Approve'));
    await tester.pump();

    // In flight: every button is disabled and shows the spinner on the pressed one.
    expect(enabled(tester, 'Approve'), isFalse);
    expect(enabled(tester, 'Reject'), isFalse);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    // A second tap on the same button and a tap on the other button do nothing.
    await tester.tap(find.text('Approve'), warnIfMissed: false);
    await tester.tap(find.text('Reject'), warnIfMissed: false);
    await tester.pump();
    expect(approves, 1);
    expect(rejects, 0);
    expect(haptics, isEmpty);

    gate.complete();
    await tester.pump();
    await tester.pump();

    // Done: enabled again, one haptic fired for the success.
    expect(enabled(tester, 'Approve'), isTrue);
    expect(enabled(tester, 'Reject'), isTrue);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(haptics, ['HapticFeedbackType.lightImpact']);
  });

  testWidgets('a throwing action re-enables the bar, reports, and calls onError', (tester) async {
    final seen = <Object>[];
    var enabledWhenReported = false;
    await tester.pumpWidget(
      bar([
        DecisionAction(
          label: 'Approve',
          kind: DecisionKind.primary,
          onPressed: () async => throw StateError('server said no'),
          onError: (error) {
            seen.add(error);
            enabledWhenReported = enabled(tester, 'Approve');
          },
        ),
      ]),
    );
    await tester.tap(find.text('Approve'));
    await tester.pump();
    await tester.pump();

    expect(enabled(tester, 'Approve'), isTrue);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(haptics, isEmpty);
    expect(seen.single, isA<StateError>());
    expect(enabledWhenReported, isTrue, reason: 'bar is usable again before onError runs');
    // Also reported through FlutterError.reportError (the test binding records it).
    expect(tester.takeException(), isA<StateError>());
  });

  testWidgets('a throwing action without onError is still reported and re-enables', (tester) async {
    await tester.pumpWidget(
      bar([
        DecisionAction(
          label: 'Approve',
          kind: DecisionKind.primary,
          onPressed: () async => throw StateError('boom'),
        ),
      ]),
    );
    await tester.tap(find.text('Approve'));
    await tester.pump();
    await tester.pump();
    expect(enabled(tester, 'Approve'), isTrue);
    expect(tester.takeException(), isA<StateError>());
  });

  testWidgets('buttons are full width and at least 48pt tall', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(
      bar([
        DecisionAction(label: 'Approve', kind: DecisionKind.primary, onPressed: () async {}),
        DecisionAction(
          label: 'Ask Lisa to revise',
          kind: DecisionKind.secondary,
          onPressed: () async {},
        ),
        DecisionAction(label: 'Reject', kind: DecisionKind.destructive, onPressed: () async {}),
      ]),
    );
    for (final label in ['Approve', 'Ask Lisa to revise', 'Reject']) {
      final size = tester.getSize(
        find.ancestor(of: find.text(label), matching: find.bySubtype<ButtonStyleButton>()),
      );
      expect(size.height, greaterThanOrEqualTo(kDecisionButtonHeight), reason: label);
      expect(size.width, 390 - 32, reason: label);
    }
  });

  testWidgets('two actions sit side by side, and stack at large text', (tester) async {
    usePhone(tester);
    List<DecisionAction> two() => [
      DecisionAction(label: 'Approve', kind: DecisionKind.primary, onPressed: () async {}),
      DecisionAction(label: 'Reject', kind: DecisionKind.destructive, onPressed: () async {}),
    ];
    await tester.pumpWidget(bar(two()));
    expect(tester.getTopLeft(find.text('Approve')).dy, tester.getTopLeft(find.text('Reject')).dy);

    await tester.pumpWidget(
      themed(
        Align(
          alignment: Alignment.bottomCenter,
          child: DecisionBar(actions: two()),
        ),
        textScale: 2,
      ),
    );
    expect(
      tester.getTopLeft(find.text('Reject')).dy,
      greaterThan(tester.getTopLeft(find.text('Approve')).dy),
    );
  });

  testWidgets('a greyed-out action cannot be pressed; the others can, and the message shows', (tester) async {
    var approves = 0;
    var rejects = 0;
    await tester.pumpWidget(
      themed(
        Align(
          alignment: Alignment.bottomCenter,
          child: DecisionBar(
            message: const Text('Needs a partner: Priya Patel'),
            actions: [
              DecisionAction(label: 'Approve', kind: DecisionKind.primary, enabled: false, onPressed: () async => approves++),
              DecisionAction(label: 'Reject', kind: DecisionKind.destructive, onPressed: () async => rejects++),
            ],
          ),
        ),
      ),
    );
    expect(find.text('Needs a partner: Priya Patel'), findsOneWidget);
    expect(enabled(tester, 'Approve'), isFalse);
    await tester.tap(find.text('Approve'), warnIfMissed: false);
    await tester.tap(find.text('Reject'));
    await tester.pumpAndSettle();
    expect(approves, 0);
    expect(rejects, 1);
    expect(enabled(tester, 'Approve'), isFalse, reason: 'stays greyed out after another action ran');
  });

  testWidgets('confirm runs first: backing out sends nothing and buzzes nothing', (tester) async {
    var runs = 0;
    var answer = false;
    final asked = <int>[];
    await tester.pumpWidget(
      bar([
        DecisionAction(
          label: 'Reject',
          kind: DecisionKind.destructive,
          confirm: () async {
            asked.add(1);
            return answer;
          },
          onPressed: () async => runs++,
        ),
      ]),
    );
    await tester.tap(find.text('Reject'));
    await tester.pumpAndSettle();
    expect(asked, hasLength(1));
    expect(runs, 0);
    expect(haptics, isEmpty);

    answer = true;
    await tester.tap(find.text('Reject'));
    await tester.pumpAndSettle();
    expect(runs, 1);
    expect(haptics, hasLength(1));
  });

  testWidgets('a decision that went away while its question was open does not run, and says so', (tester) async {
    final answer = Completer<bool>();
    var runs = 0;
    var gone = 0;
    Widget withEnabled(bool on) => bar([
      DecisionAction(
        label: 'Reject',
        kind: DecisionKind.destructive,
        enabled: on,
        confirm: () => answer.future,
        onPressed: () async => runs++,
        onGone: () => gone++,
      ),
    ]);
    await tester.pumpWidget(withEnabled(true));
    await tester.tap(find.text('Reject'));
    await tester.pump();
    // Someone else decided it meanwhile: the button is now off.
    await tester.pumpWidget(withEnabled(false));
    answer.complete(true);
    await tester.pumpAndSettle();
    expect(runs, 0);
    expect(haptics, isEmpty);
    expect(gone, 1);
  });

  testWidgets('a bar that left the screen while its question was open still says so', (tester) async {
    final answer = Completer<bool>();
    var gone = 0;
    await tester.pumpWidget(
      bar([
        DecisionAction(label: 'Reject', kind: DecisionKind.destructive, confirm: () => answer.future, onPressed: () async {}, onGone: () => gone++),
      ]),
    );
    await tester.tap(find.text('Reject'));
    await tester.pump();
    await tester.pumpWidget(themed(const SizedBox()));
    answer.complete(true);
    await tester.pumpAndSettle();
    expect(gone, 1);
  });

  testWidgets('at the largest text the bar caps its own text and stays under 45% of the screen', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(
      themed(
        Align(
          alignment: Alignment.bottomCenter,
          child: DecisionBar(
            message: const Text('Needs a partner: Priya Patel or Asha Rao. You can still return it to Lisa with a note.'),
            actions: [
              DecisionAction(label: 'Approve and send', kind: DecisionKind.primary, onPressed: () async {}),
              DecisionAction(label: 'Return to Lisa', kind: DecisionKind.secondary, onPressed: () async {}),
              DecisionAction(label: 'Reject', kind: DecisionKind.destructive, onPressed: () async {}),
            ],
          ),
        ),
        textScale: 3.1,
      ),
    );
    expect(tester.getSize(find.byType(DecisionBar)).height, lessThanOrEqualTo(844 * 0.45));
    expect(tester.takeException(), isNull);
  });

  testWidgets('a question that fails leaves the bar usable and sends nothing', (tester) async {
    var runs = 0;
    var asks = 0;
    await tester.pumpWidget(
      bar([
        DecisionAction(
          label: 'Return',
          kind: DecisionKind.secondary,
          confirm: () async {
            if (asks++ == 0) throw StateError('the sheet could not open');
            return true;
          },
          onPressed: () async => runs++,
        ),
      ]),
    );
    await tester.tap(find.text('Return'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isStateError, reason: 'reported, not swallowed');
    expect(runs, 0);
    expect(enabled(tester, 'Return'), isTrue);
    await tester.tap(find.text('Return'));
    await tester.pumpAndSettle();
    expect(runs, 1, reason: 'a second tap works');
  });
}
