import 'package:councilgpt_os/ui/skeleton.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

void main() {
  testWidgets('skeleton_respects_reduce_motion', (tester) async {
    await tester.pumpWidget(themed(const Skeleton(width: 100), disableAnimations: true));
    expect(tester.hasRunningAnimations, isFalse);
    // pumpAndSettle would time out if anything were looping.
    await tester.pumpAndSettle();

    await tester.pumpWidget(themed(const Skeleton(width: 100)));
    await tester.pump(const Duration(milliseconds: 100));
    expect(tester.hasRunningAnimations, isTrue);
  });

  testWidgets('skeleton stops when Reduce Motion is switched on while showing', (tester) async {
    await tester.pumpWidget(themed(const SkeletonList()));
    await tester.pump(const Duration(milliseconds: 100));
    expect(tester.hasRunningAnimations, isTrue);

    await tester.pumpWidget(themed(const SkeletonList(), disableAnimations: true));
    await tester.pumpAndSettle();
    expect(tester.hasRunningAnimations, isFalse);
  });

  testWidgets('skeleton list announces Loading once', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(themed(const SkeletonList(count: 3), disableAnimations: true));
    expect(find.bySemanticsLabel('Loading'), findsOneWidget);
    handle.dispose();
  });
}
