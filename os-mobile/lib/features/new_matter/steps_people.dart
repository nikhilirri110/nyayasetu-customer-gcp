import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/avatar.dart';
import '../../ui/pill.dart';
import '../../ui/section_title.dart';
import '../../ui/skeleton.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import 'form_bits.dart';
import 'intake_fields.dart';
import 'new_matter_controller.dart';

enum _Membership { none, team, walled }

/// Page 2: the matter team, the responsible partner and the ethical wall.
class PeopleStep extends ConsumerWidget {
  const PeopleStep({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(newMatterProvider);
    final dv = ref.watch(newMatterDirectoryProvider);
    final me = ref.watch(meProvider);
    final c = ref.read(newMatterProvider.notifier);
    final d = s.draft;
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final marks = liveMarks(s, dv.dir);
    final users = dv.dir.users;
    final others = [
      for (final u in users)
        if (u.id != me?.id) u,
    ];

    _Membership of(String id) => d.team.contains(id) ? _Membership.team : (d.walled.contains(id) ? _Membership.walled : _Membership.none);
    void setMembership(String id, _Membership m) {
      c.edit((x) {
        final team = [
          for (final t in x.team)
            if (t != id) t,
          if (m == _Membership.team) id,
        ];
        final walled = [
          for (final w in x.walled)
            if (w != id) w,
          if (m == _Membership.walled) id,
        ];
        return x.copyWith(team: team, walled: walled, responsiblePartner: m == _Membership.walled && x.responsiblePartner == id ? '' : x.responsiblePartner);
      });
    }

    final onMatter = [
      for (final u in users)
        if (u.id == me?.id || d.team.contains(u.id)) u,
    ];
    final partners = [
      for (final u in onMatter)
        if (u.role == Role.partner) u,
    ];
    final candidates = [
      ...(partners.isNotEmpty ? partners : onMatter),
      // Lisa may have named someone not on the team yet.
      for (final u in users)
        if (u.id == d.responsiblePartner && !onMatter.contains(u)) u,
    ];
    OsUser? partner;
    for (final u in users) {
      if (u.id == d.responsiblePartner) partner = u;
    }
    final walled = [
      for (final u in users)
        if (d.walled.contains(u.id)) u,
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StepHeading(title: 'People & ethical walls', lede: 'Only the ${terms.matter} team can see this ${terms.matter}; screened users are walled off entirely.'),
        FieldBlock(
          label: 'Responsible partner',
          required: true,
          error: s.errors['partner'],
          hint: partners.isEmpty ? 'No partner is on the team yet. Add one below.' : 'Approvals that require a partner route to them.',
          mark: marks[IntakeField.responsiblePartner],
          child: ChoiceField<OsUser>(
            key: const Key('new-matter-partner'),
            title: 'Responsible partner',
            options: candidates,
            labelOf: (u) => u.id == me?.id ? '${u.name} (you)' : u.name,
            subtitleOf: (u) => u.title,
            value: partner,
            loading: dv.peopleLoading,
            invalid: s.errors.containsKey('partner'),
            onChanged: (u) => c.edit((x) => x.copyWith(responsiblePartner: u.id)),
          ),
        ),
        if (marks[IntakeField.team] case final m?)
          Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: FromIntakeNote(mark: m),
          ),
        const SectionTitle('Firm directory'),
        DecoratedBox(
          decoration: BoxDecoration(
            border: Border.all(color: status.border),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Column(
            children: [
              if (me != null)
                _PersonRow(
                  name: me.name,
                  initials: me.avatarInitials,
                  title: me.title,
                  you: true,
                  trailing: const Pill(label: 'On the team', tone: Tone.primary),
                ),
              if (dv.peopleLoading && others.isEmpty)
                for (var i = 0; i < 4; i++)
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                    child: Row(
                      children: [
                        Skeleton.circle(size: 32),
                        SizedBox(width: 12),
                        Expanded(child: Skeleton(width: 160)),
                      ],
                    ),
                  ),
              for (final u in others)
                _PersonRow(
                  name: u.name,
                  initials: u.avatarInitials,
                  title: [u.title, u.office].where((x) => x.isNotEmpty).join(' · '),
                  screened: of(u.id) == _Membership.walled,
                  below: ChoiceSegments<_Membership>(
                    options: _Membership.values,
                    value: of(u.id),
                    labelOf: (m) => switch (m) {
                      _Membership.none => 'Not on ${terms.matter}',
                      _Membership.team => 'Team',
                      _Membership.walled => 'Screened',
                    },
                    onChanged: (m) => setMembership(u.id, m),
                  ),
                ),
              if (!dv.peopleLoading && others.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(14),
                  child: Text('No one else at the firm yet.', style: text.meta),
                ),
            ],
          ),
        ),
        const SizedBox(height: 22),
        const SectionTitle('Ethical wall'),
        if (walled.isEmpty)
          Text('No one is screened.', style: text.meta.copyWith(fontSize: 14))
        else
          for (final u in walled)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  Icon(Icons.shield_outlined, size: 16, color: status.blocked),
                  const SizedBox(width: 8),
                  Expanded(child: Text(u.name, style: text.body)),
                ],
              ),
            ),
        const SizedBox(height: Space.stack),
        FormNote(
          icon: Icons.verified_user_outlined,
          text: 'A screened user cannot open the ${terms.matter}, search its sources or see Lisa’s work. The database enforces the wall on every read, and the audit trail records it.',
        ),
      ],
    );
  }
}

class _PersonRow extends StatelessWidget {
  const _PersonRow({required this.name, required this.initials, required this.title, this.you = false, this.screened = false, this.trailing, this.below});

  final String name;
  final String initials;
  final String title;
  final bool you;
  final bool screened;
  final Widget? trailing;
  final Widget? below;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: screened ? status.blockedSoft.withValues(alpha: 0.4) : null,
        border: Border(bottom: BorderSide(color: status.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Opacity(
                opacity: screened ? 0.6 : 1,
                child: Avatar(name: name, initials: initials, size: 32),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text.rich(
                      TextSpan(
                        text: name,
                        children: [if (you) TextSpan(text: ' · you', style: text.meta.copyWith(fontSize: 14))],
                      ),
                      style: text.body.weight(500),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (title.isNotEmpty) Text(title, style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
                  ],
                ),
              ),
              ?trailing,
            ],
          ),
          if (below != null) ...[const SizedBox(height: 8), below!],
        ],
      ),
    );
  }
}
