import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/account_sheet.dart' show roleLabel;
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/avatar.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../settings/settings_common.dart';

/// One account in `GET /api/os/people`.
class Person {
  const Person({required this.id, required this.name, required this.email, required this.role, this.initials = '', this.disabled = false});

  factory Person.fromJson(Map j) => Person(
    id: '${j['id'] ?? ''}',
    name: '${j['name'] ?? ''}',
    email: '${j['email'] ?? ''}',
    role: Role.fromWire(j['role']),
    initials: '${j['initials'] ?? ''}',
    disabled: j['disabled'] == true,
  );

  final String id;
  final String name;
  final String email;
  final Role role;
  final String initials;
  final bool disabled;
}

/// What `/people` and `/auth/two-factor/firm` say, together.
class PeopleData {
  const PeopleData({required this.people, required this.invites, required this.canManage, required this.me, this.seats = 0, this.plan = '', this.twoStep});

  final List<Person> people;
  final List<Map> invites;
  final bool canManage;
  final String me;
  final int seats;
  final String plan;

  /// `{required, people: {id: on}}`; null when the person may not see it.
  final Map? twoStep;

  bool get iAmAdmin => people.where((p) => p.id == me).firstOrNull?.role == Role.admin;
  bool twoStepOn(String id) => (twoStep?['people'] as Map?)?[id] == true;
}

const _roles = [Role.partner, Role.associate, Role.paralegal, Role.knowledge, Role.admin];

/// People: the firm's accounts. Account admins (admins and partners) see open
/// links and can deactivate; only an admin changes roles, sends reset links or
/// resets two-step sign-in. New people are added by CouncilGPT, as on the web.
class PeoplePage extends ConsumerStatefulWidget {
  const PeoplePage({super.key});

  @override
  ConsumerState<PeoplePage> createState() => _PeoplePageState();
}

class _PeoplePageState extends ConsumerState<PeoplePage> {
  final _load = GlobalKey<ApiLoadState<PeopleData>>();

  OsApi get _api => ref.read(osApiProvider);

  Future<PeopleData> _fetch(OsApi api) async {
    final d = await api.get<Map<String, dynamic>>('/people');
    final canManage = d['canManage'] == true;
    Map? tf;
    if (canManage) {
      try {
        tf = await api.get<Map<String, dynamic>>('/auth/two-factor/firm');
      } catch (_) {
        tf = null;
      }
    }
    return PeopleData(
      people: [for (final u in (d['users'] as List? ?? const []).whereType<Map>()) Person.fromJson(u)],
      invites: (d['invites'] as List? ?? const []).whereType<Map>().toList(),
      canManage: canManage,
      me: '${d['me'] ?? ''}',
      seats: (d['seats'] as num?)?.toInt() ?? 0,
      plan: '${d['plan'] ?? ''}',
      twoStep: tf,
    );
  }

  Future<void> _post(String path, Map<String, Object> body, String ok, {String? failedEmail}) async {
    try {
      final out = await _api.post<Map<String, dynamic>?>(path, body);
      if (!mounted) return;
      if (failedEmail != null && out?['emailed'] == false) {
        AppToast.show(context, 'The reset email to $failedEmail could not be sent. Ask your CouncilGPT contact.', tone: ToastTone.error);
      } else {
        AppToast.show(context, ok, tone: ToastTone.success);
      }
      await _load.currentState?.reload();
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e);
    }
  }

  Future<void> _actions(PeopleData d, Person u) async {
    final admin = d.iAmAdmin;
    final pick = await showAdaptiveMenu(
      context,
      title: u.name,
      actions: [
        if (admin) const SheetAction('role', Icons.badge_outlined, 'Change role', symbol: 'person.badge.key'),
        if (admin) const SheetAction('reset', Icons.mail_outline, 'Email a password reset link', symbol: 'envelope'),
        if (admin && d.twoStepOn(u.id)) const SheetAction('two-step', Icons.phonelink_erase_outlined, 'Reset two-step sign-in', symbol: 'iphone.slash'),
        const SheetAction('deactivate', Icons.person_off_outlined, 'Deactivate', destructive: true, symbol: 'person.crop.circle.badge.xmark'),
      ],
    );
    if (pick == null || !mounted) return;
    switch (pick) {
      case 'role':
        final role = await AppSheet.show<Role>(
          context,
          title: 'Role for ${u.name}',
          useRootNavigator: true,
          child: Builder(
            builder: (sheet) => Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final r in _roles)
                  ListRow(
                    title: roleLabel(r),
                    divider: false,
                    trailing: r == u.role ? const Icon(Icons.check_rounded, size: 20) : null,
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                    onTap: () => Navigator.of(sheet).pop(r),
                  ),
              ],
            ),
          ),
        );
        if (role == null || role == u.role) return;
        await _post('/people/${u.id}', {'action': 'role', 'role': role.wire}, '${u.name} is now ${roleLabel(role)}');
      case 'reset':
        await _post('/people/${u.id}', {'action': 'reset'}, 'Reset link emailed to ${u.email}', failedEmail: u.email);
      case 'two-step':
        final required = d.twoStep?['required'] == true;
        final yes = await confirmAction(
          context,
          title: 'Reset two-step sign-in for ${u.name}?',
          body: 'Use this when they lose their phone. ${required ? 'They set up a new phone at their next sign-in.' : 'They can sign in without a code until they turn it on again.'}',
          confirm: 'Reset',
        );
        if (yes) await _post('/auth/two-factor/firm', {'action': 'reset', 'user': u.id}, 'Two-step sign-in reset for ${u.name}');
      case 'deactivate':
        final yes = await confirmAction(
          context,
          title: 'Deactivate ${u.name}?',
          body: 'They are signed out everywhere and cannot sign in. Their ${terms.matter} teams are kept. Bringing them back is done by CouncilGPT.',
          confirm: 'Deactivate',
          destructive: true,
        );
        if (yes) await _post('/people/${u.id}', {'action': 'deactivate'}, '${u.name} deactivated');
    }
  }

  Future<void> _requireTwoStep(bool on) async {
    final yes = await confirmAction(
      context,
      title: on ? 'Require two-step sign-in for everyone?' : 'Stop requiring two-step sign-in?',
      body: on ? 'People without it set it up at their next sign-in.' : 'People can then turn it off.',
      confirm: on ? 'Require for everyone' : 'Make optional',
    );
    if (yes) await _post('/auth/two-factor/firm', {'action': 'require', 'on': on}, on ? 'Two-step sign-in is now required' : 'Two-step sign-in is now optional');
  }

  Future<void> _revoke(Map i) async {
    final yes = await confirmAction(
      context,
      title: 'Revoke this link?',
      body: '${i['name'] ?? i['email']} will not be able to use it.',
      confirm: 'Revoke',
      destructive: true,
    );
    if (!yes || !mounted) return;
    try {
      await _api.delete<Object?>('/people/invite?id=${Uri.encodeQueryComponent('${i['id']}')}');
      if (mounted) AppToast.show(context, 'Link revoked', tone: ToastTone.success);
      await _load.currentState?.reload();
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return SubPage(
      title: 'People',
      onRefresh: () async => _load.currentState?.reload(),
      children: [
        ApiLoad<PeopleData>(
          key: _load,
          load: _fetch,
          errorTitle: "Couldn't load people",
          skeletonRows: 6,
          builder: (context, d, _) {
            final active = d.people.where((p) => !p.disabled).length;
            final off = d.people.length - active;
            final tf = d.twoStep;
            final twoStepCount = d.people.where((p) => !p.disabled && d.twoStepOn(p.id)).length;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  [
                    '$active active${d.seats > 0 ? ' of ${d.seats} seats' : ''}',
                    if (off > 0) '$off deactivated',
                    if (d.plan.isNotEmpty) '${d.plan} plan',
                  ].join(' · '),
                  style: text.meta.copyWith(fontSize: 14),
                ),
                const SizedBox(height: 6),
                if (d.canManage)
                  Text('To add someone, ask your CouncilGPT contact.', style: text.meta)
                else
                  const Align(alignment: Alignment.centerLeft, child: Pill(label: 'View only', icon: Icons.lock_outline)),
                const SizedBox(height: 16),
                if (d.canManage && tf != null)
                  SettingsGroup(
                    children: [
                      GroupBody(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              spacing: 8,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Text('Two-step sign-in', style: text.body.weight(500)),
                                Pill(label: tf['required'] == true ? 'Required' : 'Optional', tone: tf['required'] == true ? Tone.ok : Tone.muted),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '$twoStepCount of $active people use an authenticator app.${tf['required'] == true ? ' Others set it up at their next sign-in.' : ''}',
                              style: text.meta,
                            ),
                            if (d.iAmAdmin) ...[
                              const SizedBox(height: Space.x3),
                              tf['required'] == true
                                  ? TextButton(onPressed: () => _requireTwoStep(false), child: const Text('Make optional'))
                                  : OutlinedButton(onPressed: () => _requireTwoStep(true), child: const Text('Require for everyone')),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                if (d.canManage && d.invites.isNotEmpty)
                  SettingsGroup(
                    title: 'Open links',
                    children: [
                      for (final i in d.invites)
                        ListRow(
                          title: '${i['name'] ?? ''}'.isEmpty ? '${i['email']}' : '${i['name']}',
                          subtitle: [
                            i['kind'] == 'reset' ? 'Password reset' : roleLabel(Role.fromWire(i['role'])),
                            '${i['email'] ?? ''}',
                            'Expires ${relTime('${i['expires'] ?? ''}')}',
                          ].where((s) => s.isNotEmpty).join(' · '),
                          divider: false,
                          leading: Icon(Icons.link_rounded, size: 20, color: status.mutedFg),
                          trailing: TextButton(onPressed: () => _revoke(i), child: const Text('Revoke')),
                        ),
                    ],
                  ),
                SettingsGroup(
                  title: 'Everyone',
                  footer: 'Access to ${terms.matters} comes only from ${terms.matter} teams.',
                  children: [
                    for (final u in d.people)
                      Builder(builder: (context) {
                        final me = u.id == d.me;
                        final editable = d.canManage && !me && !u.disabled && (d.iAmAdmin || u.role != Role.admin);
                        return ListRow(
                          title: '${u.name}${me ? ' (you)' : ''}',
                          subtitle: '${u.email}${d.twoStepOn(u.id) ? ' · Two-step on' : ''}',
                          divider: false,
                          leading: Opacity(opacity: u.disabled ? 0.6 : 1, child: Avatar(name: u.name, initials: u.initials, size: 32)),
                          trailing: u.disabled
                              ? const Pill(label: 'Deactivated', tone: Tone.blocked)
                              : Pill(label: roleLabel(u.role), tone: u.role == Role.partner ? Tone.primary : u.role == Role.admin ? Tone.run : Tone.muted),
                          chevron: editable,
                          onTap: editable ? () => _actions(d, u) : null,
                        );
                      }),
                  ],
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}
