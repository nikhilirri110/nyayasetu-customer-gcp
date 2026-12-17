import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/me.dart';
import '../data/models.dart';
import '../ui/empty_state.dart';
import 'screen_frame.dart';

/// Shows [child] while the firm has the feature on (and while the firm is still
/// loading); once the firm is known to have it off, a plain in-place note, so a
/// link to it (a push, a deep link) lands somewhere that explains itself instead
/// of on a screen for something the firm does not use. The web hides the page
/// from its menu the same way.
class FeatureGate extends ConsumerWidget {
  const FeatureGate({
    super.key,
    required this.isOn,
    required this.title,
    required this.offMessage,
    required this.icon,
    required this.asTab,
    required this.child,
  });

  final bool Function(FirmFeatures features) isOn;
  final String title;
  final String offMessage;
  final IconData icon;

  /// Draw the note as a tab's root (with the avatar) rather than a detail (with back).
  final bool asTab;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final features = ref.watch(firmProvider.select((f) => f?.features));
    if (features == null || isOn(features)) return child;
    final note = EmptyState(icon: icon, title: offMessage, body: 'An admin can turn it on in Admin.');
    return asTab ? TabScreen(title: title, child: note) : DetailScreen(title: title, child: note);
  }
}

/// The calendar needs the firm's calendar switch.
Widget calendarGate({required Widget child, required bool asTab}) => FeatureGate(
  isOn: (f) => f.calendar,
  title: 'Calendar',
  offMessage: 'The calendar is off for your firm',
  icon: Icons.calendar_today_outlined,
  asTab: asTab,
  child: child,
);

/// Inbox and its messages need email sorting.
Widget inboxGate({required Widget child, required bool asTab}) => FeatureGate(
  isOn: (f) => f.emailTriage,
  title: 'Inbox',
  offMessage: 'Email sorting is off for your firm',
  icon: Icons.inbox_outlined,
  asTab: asTab,
  child: child,
);
