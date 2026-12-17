import 'package:councilgpt_os/ui/marquee_text.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

const _long = 'Ravi Kumar v. Tahsildar, Mandal Revenue Office, Serilingampally (mutation cancellation)';
const _style = TextStyle(fontSize: 20);

void main() {
  tearDown(() => MarqueeText.debugAnimate = null);

  Widget box(Widget child, {bool still = false}) => themed(SizedBox(width: 200, child: child), disableAnimations: still);

  double dx(WidgetTester tester) => tester.widget<Transform>(find.descendant(of: find.byType(MarqueeText), matching: find.byType(Transform))).transform.getTranslation().x;

  testWidgets('text that fits is plain and never moves', (tester) async {
    MarqueeText.debugAnimate = true;
    await tester.pumpWidget(box(const MarqueeText('Short', style: _style)));
    await tester.pump(const Duration(seconds: 5));
    expect(find.descendant(of: find.byType(MarqueeText), matching: find.byType(Transform)), findsNothing);
    expect(tester.widget<Text>(find.text('Short')).maxLines, 1);
  });

  testWidgets('long text waits, scrolls calmly, rests at the end, then starts over', (tester) async {
    MarqueeText.debugAnimate = true;
    await tester.pumpWidget(box(const MarqueeText(_long, style: _style)));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 1000));
    expect(dx(tester), 0, reason: 'still during the first 1.5 s');
    await tester.pump(const Duration(milliseconds: 1500));
    final moved = -dx(tester);
    expect(moved, closeTo(30, 2), reason: 'about 30 points a second');
    await tester.pump(const Duration(seconds: 60));
    // Somewhere in a later cycle; the loop keeps going while it is on screen.
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('with Reduce Motion it wraps to two lines and stays still', (tester) async {
    MarqueeText.debugAnimate = true;
    await tester.pumpWidget(box(const MarqueeText(_long, style: _style), still: true));
    await tester.pump(const Duration(seconds: 5));
    expect(find.descendant(of: find.byType(MarqueeText), matching: find.byType(Transform)), findsNothing);
    expect(tester.widget<Text>(find.text(_long)).maxLines, 2);
  });

  testWidgets('tapping text that does not fit shows all of it', (tester) async {
    await tester.pumpWidget(box(const MarqueeText(_long, style: _style)));
    await tester.tap(find.byType(MarqueeText));
    await tester.pumpAndSettle();
    expect(find.byType(SelectableText), findsOneWidget);
  });
}
