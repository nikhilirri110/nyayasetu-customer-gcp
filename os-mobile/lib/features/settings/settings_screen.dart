import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/account_sheet.dart' show roleLabel;
import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/lock/app_lock.dart';
import '../../core/me.dart';
import '../../core/site.dart';
import '../../ui/avatar.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/list_row.dart';
import '../../ui/toast.dart';
import '../auth/auth_controller.dart';
import '../identity/identity_page.dart';
import 'brief_page.dart';
import 'connected_apps_page.dart';
import 'mail_calendar_page.dart';
import 'notifications_page.dart';
import 'phone_line_page.dart';
import 'profile_page.dart';
import 'settings_common.dart';
import 'two_step_page.dart';

/// Settings: the person's own account, how Lisa reaches them, this phone, and
/// sign out. Each part opens its own page.
class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final me = ref.watch(meProvider);
    final firm = ref.watch(firmProvider);
    final features = firm?.features;
    final lock = ref.watch(appLockProvider);
    final site = ref.watch(siteProvider);
    final bottom = MediaQuery.paddingOf(context).bottom;
    final role = me == null ? '' : (me.title.isNotEmpty ? me.title : roleLabel(me.role));
    final india = ref.watch(indiaSiteProvider);
    // Cause-list names may have been saved on the web: the live record, not the sign-in copy.
    final freshMe = india ? ref.watch(freshMeProvider) : null;
    final showMail =(features?.emailTriage ?? false) || (features?.calendar ?? false);

    Widget row(String title, IconData icon, Widget page, {String? subtitle}) => ListRow(
      title: title,
      subtitle: subtitle,
      leading: Icon(icon, size: 22, color: status.mutedFg),
      chevron: true,
      divider: false,
      onTap: () => pushPage<void>(context, page),
    );

    return DetailScreen(
      title: 'Settings',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
              children: [
                SettingsGroup(
                  children: [
                    Semantics(
                      button: true,
                      label: 'Profile, ${me?.name ?? ''}',
                      excludeSemantics: true,
                      child: InkWell(
                        onTap: () => pushPage<void>(context, const ProfilePage()),
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Row(
                            children: [
                              Avatar(name: me?.name, initials: me?.avatarInitials, size: 48),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(me?.name ?? '', style: text.title, maxLines: 2, overflow: TextOverflow.ellipsis),
                                    if (role.isNotEmpty || firm != null)
                                      Text([role, if (firm != null) firm.name].where((s) => s.isNotEmpty).join(' at '), style: text.meta, maxLines: 2, overflow: TextOverflow.ellipsis),
                                    if (me != null) Text(me.email, style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
                                  ],
                                ),
                              ),
                              const SizedBox(width: Space.x3),
                              const Disclosure(),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                SettingsGroup(
                  title: 'Sign-in and security',
                  children: [
                    row('Password', Icons.password_rounded, const PasswordPage()),
                    row('Two-step sign-in', Icons.verified_user_outlined, const TwoStepPage()),
                    SwitchRow(
                      title: 'App lock',
                      subtitle: Theme.of(context).platform == TargetPlatform.iOS ? 'Face ID when the app opens' : 'Unlock when the app opens',
                      value: lock.enabled,
                      onChanged: (v) => _setLock(context, ref, v),
                    ),
                  ],
                ),
                SettingsGroup(
                  title: 'Lisa and you',
                  children: [
                    row('Notifications', Icons.notifications_none_rounded, const NotificationsPage()),
                    row('Phone line', Icons.phone_outlined, const PhoneLinePage(), subtitle: 'Call Lisa from your mobile'),
                    ListRow(
                      key: const Key('settings-discarded'),
                      title: 'Recently discarded',
                      subtitle: 'Restore within 24 hours',
                      leading: Icon(Icons.delete_outline_rounded, size: 22, color: status.mutedFg),
                      chevron: true,
                      divider: false,
                      onTap: () => GoRouter.of(context).push(AppRoutes.discardedConversations),
                    ),
                    if (features?.dailyBrief ?? false) row('Brief and reminders', Icons.wb_sunny_outlined, const BriefPage()),
                    if (india)
                      row(
                        'Identity, numbers and courts',
                        Icons.badge_outlined,
                        const IdentityPage(),
                        // The one place for the name as cause lists print it (the older "Name on cause lists" page is retired).
                        subtitle: (freshMe?.causelistNames.isEmpty ?? true)
                            ? 'Your name on cause lists, enrolment number, courts'
                            : freshMe!.causelistNames.join(', '),
                      ),
                  ],
                ),
                SettingsGroup(
                  title: 'Connections',
                  footer: 'Word and Outlook add-ins, Claude Code and ChatGPT or Claude.ai connectors are set up on the web.',
                  children: [
                    if (showMail) row('Mail and calendar', Icons.mail_outline_rounded, const MailCalendarPage()),
                    row('Connected apps', Icons.extension_outlined, const ConnectedAppsPage()),
                    ListRow(
                      title: 'Set up add-ins and Claude on the web',
                      leading: Icon(Icons.open_in_new_rounded, size: 22, color: status.mutedFg),
                      divider: false,
                      onTap: () => openOnWeb(context, ref, '/settings#claude-code'),
                    ),
                  ],
                ),
                SettingsGroup(
                  title: 'This phone',
                  children: [
                    ListRow(
                      title: 'Region and server',
                      subtitle: site.summary,
                      leading: Icon(Icons.public, size: 22, color: status.mutedFg),
                      divider: false,
                      chevron: true,
                      onTap: () => _changeSite(context, ref, site),
                    ),
                  ],
                ),
                SizedBox(
                  height: kMinTouchTarget + 4,
                  child: OutlinedButton.icon(
                    icon: const Icon(Icons.logout_rounded, size: 18),
                    label: const Text('Sign out'),
                    onPressed: () => ref.read(authControllerProvider.notifier).signOut(),
                  ),
                ),
                const SizedBox(height: 16),
                Center(child: Text('CouncilGPT OS 1.0.0', style: text.meta.copyWith(fontSize: 12))),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _setLock(BuildContext context, WidgetRef ref, bool on) async {
    final result = await ref.read(appLockProvider.notifier).setEnabled(on);
    if (!context.mounted || !on) return;
    final message = switch (result) {
      UnlockResult.unlocked => null,
      UnlockResult.cancelled => null,
      UnlockResult.unavailable => 'This phone has no passcode, Face ID or fingerprint set up. Set one in the phone settings first.',
      UnlockResult.lockedOut => 'Too many tries. Wait a moment and try again.',
      UnlockResult.failed => 'Could not turn on the app lock. Try again.',
    };
    if (result == UnlockResult.unlocked) {
      AppToast.show(context, 'App lock is on.', tone: ToastTone.success);
    } else if (message != null) {
      AppToast.show(context, message, tone: ToastTone.error);
    }
  }

  Future<void> _changeSite(BuildContext context, WidgetRef ref, Site site) async {
    final out = await confirmAction(
      context,
      title: 'Region and server',
      body:
          'You are signed in to ${site is CustomSite ? 'a custom server' : site.label} (${Uri.parse(site.baseUrl).authority}). To use the other region or your firm\'s own server, sign out and choose it on the sign-in screen.',
      confirm: 'Sign out',
    );
    if (out) await ref.read(authControllerProvider.notifier).signOut();
  }
}
