import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/files/temp_files.dart';
import '../core/lifecycle.dart';
import '../core/push/device_cleanup.dart';
import '../core/push/push_service.dart';
import '../features/listening/listening_outbox.dart' show outboxResumeProvider;

/// Starts watching the app's foreground and background changes, and clearing old
/// downloaded files, for as long as it is on screen. Wrap the app in it, inside the `ProviderScope`.
class LifecycleHost extends ConsumerWidget {
  const LifecycleHost({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(appLifecycleProvider);
    ref.watch(downloadCleanupProvider);
    // A phone's notification row that a sign-out could not delete is deleted now.
    ref.watch(deviceCleanupProvider);
    // Push notices: restores this phone's device id, registers its token, routes taps.
    ref.watch(pushServiceProvider);
    // Recordings still on this phone are sent; a Send chosen before the app closed is carried out.
    ref.watch(outboxResumeProvider);
    return child;
  }
}
