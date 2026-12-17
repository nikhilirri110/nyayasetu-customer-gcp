import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/approval_display.dart';
import '../../data/citations.dart' show dedash;
import '../../data/lisa_text.dart' show cleanRefs;
import '../../data/models.dart';
import '../../ui/avatar.dart';
import '../../ui/pill.dart';
import '../../ui/risk_badge.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import 'approvals_data.dart';

class ApprovalHeader extends StatelessWidget {
  const ApprovalHeader({super.key, required this.approval});

  final Approval approval;

  @override
  Widget build(BuildContext context) {
    final a = approval;
    final text = AppText.of(context);
    final meta = approvalStatusMeta(a.status);
    final ready = approvalReadiness(a);
    final summary = cleanRefs(approvalSummaryText(a.summary));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text(dedash(a.title), style: text.display.copyWith(fontSize: 24), textScaler: headlineScaler(context))),
        const SizedBox(height: Space.x3),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Pill(label: meta.label, tone: meta.tone),
            if (a.status.isPending && ready.state == ApprovalState.needsRecipient)
              Pill(label: ready.label, tone: Tone.blocked, icon: Icons.warning_amber_rounded),
            if (a.riskClass != RiskClass.unknown) RiskBadge(risk: a.riskClass),
            Text('Requested by Lisa · ${agoAt(a.created)}', style: text.meta),
          ],
        ),
        if (summary.isNotEmpty) ...[const SizedBox(height: Space.stack), Text(summary, style: text.body.copyWith(color: StatusColors.of(context).mutedFg))],
      ],
    );
  }
}

/// What this approval covers, in three groups: the act (what, to whom, which
/// matter), its basis (sources, open issues, data), and the rule (policy, why,
/// who may say yes).
class ConsequenceCard extends ConsumerWidget {
  const ConsequenceCard({
    super.key,
    required this.approval,
    required this.matter,
    required this.partners,
    required this.workProductId,
    required this.canApprove,
    required this.lawyer,
  });

  final Approval approval;
  final Matter? matter;
  final List<OsUser> partners;
  final String workProductId;
  final bool canApprove;
  final String lawyer;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final a = approval;
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final judgment = ToneColors.of(context, Tone.judgment).foreground;
    final pending = a.status.isPending;
    final wp = workProductId.isEmpty
        ? null
        : ref.watch(liveRecordProvider(LiveRecordQuery('work_products', workProductId, fields: 'id,citations_total,citations_verified'))).value;
    final citationsTotal = wp?.getIntValue('citations_total') ?? 0;
    final citationsVerified = wp?.getIntValue('citations_verified') ?? 0;
    final policy = policyParts(a.policy);
    final none = Text('None', style: text.meta);

    Widget? recipients;
    if (approvalKind(a.action) == ApprovalKind.externalSend) {
      final r = recipientState(a.payload.to);
      recipients = Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (r.valid.isNotEmpty) Text(r.valid.join(', '), style: text.body),
          // The alarm is for a decision still to take; once decided it is only a fact.
          if (r.status != RecipientStatus.ok && pending) ...[
            Text(
              r.status == RecipientStatus.missing ? 'Recipient required' : 'Fix recipients',
              style: text.body.copyWith(color: status.blocked).weight(500),
            ),
            if (r.invalid.isNotEmpty) Text('Not a usable address: ${r.invalid.join(', ')}', style: text.meta.copyWith(color: status.blocked)),
            Text('Add one in the email below before approving.', style: text.meta),
          ] else if (r.status != RecipientStatus.ok) ...[
            if (r.valid.isEmpty && r.invalid.isEmpty) Text('No recipient', style: text.meta),
            if (r.invalid.isNotEmpty) Text(r.invalid.join(', '), style: text.meta),
          ],
          if (a.payload.cc.isNotEmpty) Text('cc ${a.payload.cc.join(', ')}', style: text.meta),
        ],
      );
    }

    final m = matter;
    final groups = <List<Widget>>[
      [
        _Fact('Action', Text('${actionLabel(a.action)} · ${a.riskClass.label}', style: text.body)),
        if (recipients != null) _Fact('To', recipients),
        _Fact(
          terms.Matter,
          m == null
              ? none
              : _Link(
                  onTap: () => context.push(AppRoutes.matter(m.id)),
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: m.name),
                        if (m.number.isNotEmpty)
                          TextSpan(
                            text: '  #${m.number}',
                            style: text.mono.copyWith(fontSize: 12, color: status.mutedFg),
                          ),
                      ],
                    ),
                    style: text.body,
                  ),
                ),
        ),
      ],
      [
        _Fact(
          'Basis',
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  ExcludeSemantics(child: Icon(Icons.verified_outlined, size: 15, color: a.basisCount > 0 ? status.ok : judgment)),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(plural(a.basisCount, 'verified source'), style: text.body.copyWith(color: a.basisCount > 0 ? null : judgment)),
                  ),
                ],
              ),
              if (citationsTotal > 0) Text('$citationsVerified of $citationsTotal citations resolve to the source', style: text.meta),
            ],
          ),
        ),
        _Fact(
          'Unresolved',
          a.unresolvedCount > 0
              ? _Link(
                  onTap: () => context.push(AppRoutes.matter(a.matter, tab: 'issues')),
                  child: Text("${a.unresolvedCount} still need a lawyer's judgment", style: text.body.copyWith(color: judgment).weight(500)),
                )
              : none,
        ),
        _Fact(
          'Data',
          m == null || classificationLabel(m.classification).isEmpty ? none : Text(classificationLabel(m.classification), style: text.body),
        ),
      ],
      [
        _Fact(
          'Policy',
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(policy.text.isNotEmpty ? policy.text : (policy.ref.isNotEmpty ? policy.ref : 'Firm execution policy'), style: text.body),
              if (policy.text.isNotEmpty && policy.ref.isNotEmpty) Text(policy.ref, style: text.meta),
            ],
          ),
        ),
        _Fact('Why', a.reason.isEmpty ? none : Text(cleanRefs(a.reason), style: text.body)),
        _Fact(
          'Reviewer',
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  for (final p in partners.take(3))
                    Padding(
                      padding: const EdgeInsets.only(right: 4),
                      child: Avatar(name: p.name, initials: p.avatarInitials, size: 20),
                    ),
                  if (partners.isNotEmpty) const SizedBox(width: 2),
                  Flexible(
                    child: Text(reviewerText(a.requiredRole, partners, lawyer: lawyer), style: text.body),
                  ),
                ],
              ),
              if (pending && !canApprove)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Row(
                    children: [
                      ExcludeSemantics(child: Icon(Icons.lock_outline, size: 14, color: judgment)),
                      const SizedBox(width: 4),
                      Flexible(
                        child: Text(
                          '${requiredRoleLabel(a.requiredRole, lawyer: lawyer)} (not you)',
                          style: text.meta.copyWith(color: judgment).weight(500),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    ];

    return Semantics(
      container: true,
      label: 'What this approval covers',
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: scheme.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: status.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var i = 0; i < groups.length; i++) ...[
              if (i > 0) Divider(height: 1, thickness: 1, color: status.border),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (var j = 0; j < groups[i].length; j++) ...[if (j > 0) const SizedBox(height: Space.x3), groups[i][j]],
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Short muted label on the left; the value carries the weight.
class _Fact extends StatelessWidget {
  const _Fact(this.label, this.value);

  final String label;
  final Widget value;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return MergeSemantics(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 84,
            child: Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(label, style: text.meta.copyWith(fontSize: 12.5)),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(child: value),
        ],
      ),
    );
  }
}

/// A tappable value with a 44pt target.
class _Link extends StatelessWidget {
  const _Link({required this.onTap, required this.child});

  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      link: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(6),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 44),
          child: Row(
            children: [
              Flexible(child: child),
              const SizedBox(width: 4),
              ExcludeSemantics(child: Icon(Icons.chevron_right_rounded, size: 18, color: StatusColors.of(context).mutedFg)),
            ],
          ),
        ),
      ),
    );
  }
}
