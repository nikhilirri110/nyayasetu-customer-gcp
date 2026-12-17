import 'package:councilgpt_os/ui/sheet.dart';
import 'package:councilgpt_os/ui/toast.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

void main() {
  Widget host({
    required Widget Function(BuildContext) child,
    Future<void> Function(BuildContext)? onOpen,
    bool dark = false,
  }) {
    return themed(
      Builder(
        builder: (context) =>
            TextButton(onPressed: () => onOpen!(context), child: const Text('open')),
      ),
      dark: dark,
    );
  }

  testWidgets('sheet shows a title and a grabber, returns its result, and dismisses by drag', (
    tester,
  ) async {
    usePhone(tester);
    String? result;
    await tester.pumpWidget(
      host(
        child: (_) => const SizedBox(),
        onOpen: (context) async {
          result = await AppSheet.show<String>(
            context,
            title: 'Move to',
            child: Builder(
              builder: (ctx) => TextButton(
                onPressed: () => Navigator.pop(ctx, 'picked'),
                child: const Text('Pick'),
              ),
            ),
          );
        },
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('Move to'), findsOneWidget);
    expect(
      find.byWidgetPredicate((w) => w.runtimeType.toString().contains('DragHandle')),
      findsOneWidget,
    );

    await tester.tap(find.text('Pick'));
    await tester.pumpAndSettle();
    expect(result, 'picked');
    expect(find.text('Move to'), findsNothing);

    // Drag down to dismiss.
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.fling(find.text('Move to'), const Offset(0, 500), 2000);
    await tester.pumpAndSettle();
    expect(find.text('Move to'), findsNothing);
    expect(result, isNull);
  });

  testWidgets('sheet content lifts above the keyboard', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(
      host(
        child: (_) => const SizedBox(),
        onOpen: (context) => AppSheet.show<void>(
          context,
          title: 'Note',
          child: const TextField(key: Key('field')),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    final before = tester.getBottomLeft(find.byKey(const Key('field'))).dy;

    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    addTearDown(tester.view.resetViewInsets);
    await tester.pumpAndSettle();
    final after = tester.getBottomLeft(find.byKey(const Key('field'))).dy;

    final keyboardTop = 844 - 300;
    expect(after, lessThanOrEqualTo(keyboardTop), reason: 'field must sit above the keyboard');
    expect(after, lessThan(before));
  });

  testWidgets('toast shows its message', (tester) async {
    await tester.pumpWidget(
      host(
        child: (_) => const SizedBox(),
        onOpen: (context) async {
          AppToast.show(context, 'Approval sent', tone: ToastTone.success);
        },
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Approval sent'), findsOneWidget);
  });

  testWidgets('a new toast replaces the one showing, and its action runs', (tester) async {
    var undone = 0;
    await tester.pumpWidget(
      host(
        child: (_) => const SizedBox(),
        onOpen: (context) async {
          AppToast.show(context, 'First');
          AppToast.show(
            context,
            'Removed from plan',
            actionLabel: 'Undo',
            onAction: () => undone++,
          );
        },
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('First'), findsNothing);
    expect(find.text('Removed from plan'), findsOneWidget);
    await tester.tap(find.text('Undo'));
    expect(undone, 1);
    await tester.pumpAndSettle();
  });

  testWidgets('toast error icon keeps 3:1 contrast on the snackbar in both themes', (tester) async {
    double luminance(Color c) => c.computeLuminance();
    double contrast(Color a, Color b) {
      final hi = luminance(a) > luminance(b) ? a : b;
      final lo = hi == a ? b : a;
      return (luminance(hi) + 0.05) / (luminance(lo) + 0.05);
    }

    for (final dark in [false, true]) {
      await tester.pumpWidget(
        host(
          child: (_) => const SizedBox(),
          onOpen: (context) async =>
              AppToast.show(context, 'Could not send', tone: ToastTone.error),
          dark: dark,
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('open'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      final icon = tester.widget<Icon>(find.byIcon(Icons.error_outline));
      final snack = tester.widget<Material>(
        find.descendant(of: find.byType(SnackBar), matching: find.byType(Material)).first,
      );
      expect(contrast(icon.color!, snack.color!), greaterThanOrEqualTo(3), reason: 'dark=$dark');
      ScaffoldMessenger.of(tester.element(find.text('open'))).clearSnackBars();
      await tester.pumpAndSettle();
    }
  });
}
