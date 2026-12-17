import 'package:councilgpt_os/app/theme/theme.dart';
import 'package:councilgpt_os/core/ui/adaptive/adaptive.dart';
import 'package:councilgpt_os/ui/sheet.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import '../ui/harness.dart';

/// The adaptive layer: on iOS each helper hands the question to UIKit over
/// `com.councilgpt.os/native_ui` and returns its answer; without the channel
/// (Android, tests, a failed call) it shows the Flutter widget it replaced.
void main() {
  final calls = <MethodCall>[];
  Object? Function(MethodCall call)? answer;

  void mockChannel() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(NativeUi.channel, (call) async {
      calls.add(call);
      final a = answer?.call(call);
      if (a is Exception) throw a;
      return a;
    });
  }

  setUp(() {
    calls.clear();
    answer = null;
    mockChannel();
  });

  tearDown(() {
    NativeUi.debugAvailable = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(NativeUi.channel, null);
  });

  /// A button at a known place that runs [onTap] with its own context.
  Widget trigger(Future<void> Function(BuildContext button) onTap, {TargetPlatform platform = TargetPlatform.iOS}) {
    return MaterialApp(
      theme: AppTheme.light().copyWith(platform: platform),
      home: Scaffold(
        body: Align(
          alignment: Alignment.topLeft,
          child: Padding(
            padding: const EdgeInsets.only(left: 40, top: 100),
            child: Builder(
              builder: (button) => SizedBox(
                width: 44,
                height: 44,
                child: TextButton(onPressed: () => onTap(button), child: const Text('Go')),
              ),
            ),
          ),
        ),
      ),
    );
  }

  const actions = [
    SheetAction('export', Icons.download_outlined, 'Export matter', symbol: 'square.and.arrow.down'),
    SheetAction('status', Icons.check, 'Open', checked: true, subtitle: '3 matters'),
    SheetAction('delete', Icons.delete_outline, 'Delete matter', destructive: true, symbol: 'trash'),
  ];

  test('native presentation is off under flutter test unless a test turns it on', () {
    expect(NativeUi.available, isFalse);
    NativeUi.debugAvailable = true;
    expect(NativeUi.available, isTrue);
  });

  group('showAdaptiveMenu', () {
    testWidgets('iOS: sends the items and the button rect to UIKit and returns the pick', (tester) async {
      usePhone(tester);
      NativeUi.debugAvailable = true;
      answer = (_) => 'delete';
      String? picked;
      await tester.pumpWidget(trigger((b) async => picked = await showAdaptiveMenu(b, title: 'Harbor Lease', actions: actions)));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();

      expect(picked, 'delete');
      expect(calls.single.method, 'menu');
      final args = (calls.single.arguments as Map).cast<String, Object?>();
      expect(args['title'], 'Harbor Lease');
      expect(args['rect'], {'x': 40.0, 'y': 100.0, 'w': 44.0, 'h': 44.0});
      expect(args['items'], [
        {'id': 'export', 'title': 'Export matter', 'symbol': 'square.and.arrow.down', 'subtitle': null, 'destructive': false, 'checked': false},
        {'id': 'status', 'title': 'Open', 'symbol': null, 'subtitle': '3 matters', 'destructive': false, 'checked': true},
        {'id': 'delete', 'title': 'Delete matter', 'symbol': 'trash', 'subtitle': null, 'destructive': true, 'checked': false},
      ]);
      expect((args['tint'] as Map).keys, containsAll(['light', 'dark']));
      expect(find.byType(BottomSheet), findsNothing);
    });

    testWidgets('iOS: a dismissed menu returns null', (tester) async {
      NativeUi.debugAvailable = true;
      answer = (_) => null;
      var picked = 'unset' as String?;
      await tester.pumpWidget(trigger((b) async => picked = await showAdaptiveMenu(b, actions: actions)));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(picked, isNull);
    });

    testWidgets('a long-press point goes as the rect', (tester) async {
      NativeUi.debugAvailable = true;
      await tester.pumpWidget(trigger((b) async => showAdaptiveMenu(b, actions: actions, at: const Rect.fromLTWH(10, 20, 1, 1))));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect((calls.single.arguments as Map)['rect'], {'x': 10.0, 'y': 20.0, 'w': 1.0, 'h': 1.0});
    });

    testWidgets('Android: the same sheet of actions as before, and no channel call', (tester) async {
      NativeUi.debugAvailable = true;
      String? picked;
      await tester.pumpWidget(trigger((b) async => picked = await showAdaptiveMenu(b, actions: actions), platform: TargetPlatform.android));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(calls, isEmpty);
      expect(find.byType(BottomSheet), findsOneWidget);
      await tester.tap(find.text('Export matter'));
      await tester.pumpAndSettle();
      expect(picked, 'export');
    });

    testWidgets('iOS without the channel (a test, a failed call): the sheet', (tester) async {
      NativeUi.debugAvailable = true;
      answer = (_) => MissingPluginException();
      await tester.pumpWidget(trigger((b) async => showAdaptiveMenu(b, actions: actions)));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(calls, hasLength(1));
      expect(find.byType(BottomSheet), findsOneWidget);
    });

    testWidgets('iOS look under flutter test (native off): the sheet', (tester) async {
      await tester.pumpWidget(trigger((b) async => showAdaptiveMenu(b, actions: actions)));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(calls, isEmpty);
      expect(find.text('Delete matter'), findsOneWidget);
    });

    testWidgets('a call site fallback replaces the default sheet off iOS', (tester) async {
      String? picked;
      await tester.pumpWidget(trigger((b) async => picked = await showAdaptiveMenu(b, actions: actions, fallback: () async => 'own'), platform: TargetPlatform.android));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(picked, 'own');
    });
  });

  group('showAdaptiveActionSheet', () {
    testWidgets('iOS: an action sheet with the message, Cancel label and source rect', (tester) async {
      usePhone(tester);
      NativeUi.debugAvailable = true;
      answer = (_) => 'export';
      String? picked;
      await tester.pumpWidget(trigger((b) async => picked = await showAdaptiveActionSheet(b, title: 'Question in progress', message: 'Replace it?', cancelLabel: 'Keep it', actions: actions)));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(picked, 'export');
      final args = (calls.single.arguments as Map).cast<String, Object?>();
      expect(calls.single.method, 'actionSheet');
      expect(args['message'], 'Replace it?');
      expect(args['cancelLabel'], 'Keep it');
      expect(args['rect'], isNotNull);
    });
  });

  group('showAdaptiveConfirm', () {
    testWidgets('iOS: a native alert; true only when confirmed', (tester) async {
      NativeUi.debugAvailable = true;
      answer = (_) => true;
      bool? yes;
      await tester.pumpWidget(trigger((b) async => yes = await showAdaptiveConfirm(b, title: 'Delete this note?', body: 'It is hidden.', confirmLabel: 'Delete', destructive: true)));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(yes, isTrue);
      expect(calls.single.method, 'alert');
      final args = (calls.single.arguments as Map).cast<String, Object?>();
      expect(args['title'], 'Delete this note?');
      expect(args['message'], 'It is hidden.');
      expect(args['confirmLabel'], 'Delete');
      expect(args['cancelLabel'], 'Cancel');
      expect(args['destructive'], isTrue);

      answer = (_) => false;
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(yes, isFalse);
    });

    testWidgets('elsewhere: the Material dialog with Cancel and the confirm button', (tester) async {
      bool? yes;
      await tester.pumpWidget(trigger((b) async => yes = await showAdaptiveConfirm(b, title: 'Open this link?', body: 'Outside CouncilGPT.', confirmLabel: 'Open'), platform: TargetPlatform.android));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'Open'), findsOneWidget);
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      expect(yes, isTrue);
    });

    testWidgets('elsewhere with a call site dialog: that dialog', (tester) async {
      bool? yes;
      await tester.pumpWidget(trigger((b) async => yes = await showAdaptiveConfirm(b, title: 't', confirmLabel: 'c', fallback: () async => null), platform: TargetPlatform.android));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(yes, isFalse);
    });
  });

  group('dates and times', () {
    testWidgets('iOS: a date picker with the range; the day comes back at local midnight', (tester) async {
      NativeUi.debugAvailable = true;
      answer = (_) => {'year': 2026, 'month': 11, 'day': 3, 'hour': 0, 'minute': 0};
      DateTime? picked;
      await tester.pumpWidget(
        trigger((b) async => picked = await showAdaptiveDate(b, initialDate: DateTime(2026, 10, 20), firstDate: DateTime(2025), lastDate: DateTime(2027, 12, 31), helpText: 'Next date')),
      );
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(picked, DateTime(2026, 11, 3));
      final args = (calls.single.arguments as Map).cast<String, Object?>();
      expect(calls.single.method, 'datePicker');
      expect(args['mode'], 'date');
      expect(args['title'], 'Next date');
      expect(args['initial'], {'year': 2026, 'month': 10, 'day': 20, 'hour': 0, 'minute': 0});
      expect(args['min'], {'year': 2025, 'month': 1, 'day': 1, 'hour': 0, 'minute': 0});
      expect(args['max'], {'year': 2027, 'month': 12, 'day': 31, 'hour': 23, 'minute': 59});
    });

    testWidgets('iOS: a dismissed date picker returns null', (tester) async {
      NativeUi.debugAvailable = true;
      var picked = DateTime(1) as DateTime?;
      await tester.pumpWidget(trigger((b) async => picked = await showAdaptiveDate(b, initialDate: DateTime(2026), firstDate: DateTime(2025), lastDate: DateTime(2027))));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(picked, isNull);
    });

    testWidgets('iOS: a time picker returns the time of day', (tester) async {
      NativeUi.debugAvailable = true;
      answer = (_) => {'year': 2026, 'month': 10, 'day': 20, 'hour': 7, 'minute': 45};
      TimeOfDay? picked;
      await tester.pumpWidget(trigger((b) async => picked = await showAdaptiveTime(b, initialTime: const TimeOfDay(hour: 9, minute: 30))));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(picked, const TimeOfDay(hour: 7, minute: 45));
      final args = (calls.single.arguments as Map).cast<String, Object?>();
      expect(args['mode'], 'time');
      expect((args['initial'] as Map)['hour'], 9);
      expect((args['initial'] as Map)['minute'], 30);
    });

    testWidgets('iOS: date and time in one picker', (tester) async {
      NativeUi.debugAvailable = true;
      answer = (_) => {'year': 2026, 'month': 12, 'day': 1, 'hour': 14, 'minute': 5};
      DateTime? picked;
      await tester.pumpWidget(
        trigger((b) async => picked = await showAdaptiveDateTime(b, initial: DateTime(2026, 10, 20, 9), firstDate: DateTime(2025), lastDate: DateTime(2030), fallback: () async => null)),
      );
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(picked, DateTime(2026, 12, 1, 14, 5));
      expect((calls.single.arguments as Map)['mode'], 'dateAndTime');
    });

    testWidgets('Android: the Material date picker, as before', (tester) async {
      await tester.pumpWidget(
        trigger((b) async => showAdaptiveDate(b, initialDate: DateTime(2026, 10, 20), firstDate: DateTime(2025), lastDate: DateTime(2027)), platform: TargetPlatform.android),
      );
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(calls, isEmpty);
      expect(find.byType(DatePickerDialog), findsOneWidget);
    });

    testWidgets('Android: the Material time picker, as before', (tester) async {
      await tester.pumpWidget(trigger((b) async => showAdaptiveTime(b, initialTime: const TimeOfDay(hour: 9, minute: 0)), platform: TargetPlatform.android));
      await tester.tap(find.text('Go'));
      await tester.pumpAndSettle();
      expect(find.byType(TimePickerDialog), findsOneWidget);
    });
  });
}
