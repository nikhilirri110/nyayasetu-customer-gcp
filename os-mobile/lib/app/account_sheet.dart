import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/me.dart';
import '../data/models.dart';
import '../features/auth/auth_controller.dart';
import '../ui/avatar.dart';
import '../ui/list_row.dart';
import '../ui/sheet.dart';
import 'routes.dart';
import 'tab_bar.dart' show fourthTab;
import 'theme/theme.dart';
import 'theme/tokens.dart';
import 'theme/typography.dart';

/// Where a person's role is named on screen.
String roleLabel(Role role) => switch (role) {
  Role.partner => 'Partner',
  Role.associate => 'Associate',
  Role.paralegal => 'Paralegal',
  Role.knowledge => 'Knowledge lawyer',
  Role.admin => 'Admin',
  Role.unknown => '',
};

/// One line of the account sheet.
class AccountDestination {
  const AccountDestination(this.label, this.icon, this.path);

  final String label;
  final IconData icon;
  final String path;
}

/// The places the tab bar has no room for. Calendar and Browser follow the
/// firm's switches, as on the web (the web also checks that the site runs
/// Lisa's browser, which a phone cannot see). Admin is listed for everyone, as
/// on the web. Calendar or Work is left out when it is the fourth tab already.
List<AccountDestination> accountDestinations({required Firm? firm}) {
  final tab = fourthTab(firm?.features).path;
  return [
    for (final d in _destinations(firm))
      if (d.path != tab) d,
  ];
}

List<AccountDestination> _destinations(Firm? firm) => [
  if (firm?.features.calendar ?? false) const AccountDestination('Calendar', Icons.calendar_today_outlined, AppRoutes.calendar),
  const AccountDestination('Work', Icons.description_outlined, AppRoutes.work),
  // Every conversation Lisa listened to, so a recording is never lost.
  const AccountDestination('Recordings', Icons.graphic_eq_rounded, AppRoutes.recordings),
  const AccountDestination('Library', Icons.local_library_outlined, AppRoutes.library),
  if (firm?.features.webBrowser ?? false) const AccountDestination('Browser', Icons.public, AppRoutes.browser),
  // Everyone, as in the web's side menu; what the page shows each role is the page's job.
  const AccountDestination('Admin', Icons.tune, AppRoutes.admin),
  const AccountDestination('Settings', Icons.settings_outlined, AppRoutes.settings),
];

/// The sheet behind the avatar at the top of every tab.
abstract final class AccountSheet {
  static Future<void> show(BuildContext context) {
    final router = GoRouter.of(context);
    return AppSheet.show<void>(context, useRootNavigator: true, child: _AccountContent(router: router));
  }
}

class _AccountContent extends ConsumerWidget {
  const _AccountContent({required this.router});

  final GoRouter router;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider);
    final firm = ref.watch(firmProvider);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final role = me == null ? '' : (me.title.isNotEmpty ? me.title : roleLabel(me.role));
    final subtitle = [role, if (firm != null) firm.name].where((s) => s.isNotEmpty).join(' at ');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Row(
            children: [
              Avatar(name: me?.name, initials: me?.avatarInitials, size: 48),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(me?.name ?? '', style: text.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                    if (subtitle.isNotEmpty) Text(subtitle, style: text.meta, maxLines: 2, overflow: TextOverflow.ellipsis),
                    if (me != null && me.email.isNotEmpty) Text(me.email, style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
                  ],
                ),
              ),
            ],
          ),
        ),
        Divider(color: status.border, height: 1),
        for (final d in accountDestinations(firm: firm))
          ListRow(
            title: d.label,
            leading: Icon(d.icon, size: 22, color: status.mutedFg),
            chevron: true,
            padding: const EdgeInsets.symmetric(horizontal: 0, vertical: 8),
            onTap: () {
              Navigator.of(context).pop();
              openPath(router, d.path);
            },
          ),
        const SizedBox(height: 16),
        SizedBox(
          height: kMinTouchTarget + 4,
          child: OutlinedButton.icon(
            icon: const Icon(Icons.logout_rounded, size: 18),
            label: const Text('Sign out'),
            onPressed: () {
              final auth = ref.read(authControllerProvider.notifier);
              Navigator.of(context).pop();
              auth.signOut();
            },
          ),
        ),
      ],
    );
  }
}
