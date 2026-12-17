import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../matter_tabs/tab_kit.dart' show confirmSheet;
import 'listening_controller.dart';

/// The words of the discard question, exactly as the pilot asked for them.
const discardTitle = 'Discard this recording?';
const discardBody = 'It moves to Recently discarded. You can restore it for 24 hours.';

/// Stop: "Stop listening?" with Send to Lisa, Discard (asked again), or Keep
/// recording. The recording carries on while the question is up.
Future<void> confirmStop(BuildContext context, WidgetRef ref) async {
  final listening = ref.read(listeningProvider.notifier);
  final router = GoRouter.maybeOf(context);
  HapticFeedback.selectionClick();
  final choice = await AppSheet.show<StopChoice>(context, title: 'Stop listening?', useRootNavigator: true, child: const _StopBody());
  if (choice == null || !context.mounted) return;
  if (choice == StopChoice.send) {
    HapticFeedback.mediumImpact();
    await listening.stop();
    return;
  }
  final yes = await confirmDiscard(context);
  if (!yes) return;
  HapticFeedback.mediumImpact();
  await listening.discard();
  if (!context.mounted) return;
  AppToast.show(context, 'Moved to Recently discarded');
  if (router == null) return;
  router.canPop() ? router.pop() : router.go(AppRoutes.today);
}

/// "Discard this recording?" with Discard and Cancel.
Future<bool> confirmDiscard(BuildContext context) =>
    confirmSheet(context, title: discardTitle, body: discardBody, confirmLabel: 'Discard', destructive: true);

class _StopBody extends StatelessWidget {
  const _StopBody();

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(key: const Key('stop-send'), onPressed: () => Navigator.of(context).pop(StopChoice.send), child: const Text('Send to Lisa')),
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: kDecisionButtonHeight,
          child: OutlinedButton(
            key: const Key('stop-discard'),
            style: OutlinedButton.styleFrom(foregroundColor: status.blocked, side: BorderSide(color: status.blocked.withValues(alpha: 0.5))),
            onPressed: () => Navigator.of(context).pop(StopChoice.discard),
            child: const Text('Discard'),
          ),
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: kDecisionButtonHeight,
          child: TextButton(key: const Key('stop-keep'), onPressed: () => Navigator.of(context).pop(), child: const Text('Keep recording')),
        ),
      ],
    );
  }
}
