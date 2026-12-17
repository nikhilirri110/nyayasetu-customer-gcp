import 'package:flutter/material.dart';

import '../../app/theme/typography.dart';
import '../../data/approval_display.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/risk_badge.dart';
import '../../ui/status_dot.dart';
import '../../ui/tone.dart';
import '../../ui/trailing_time.dart';
import '../today/today_common.dart' show TodayRowTap;
import 'approvals_data.dart';

/// One approval in the queue (the web's `ApprovalSummary`): its state, what it
/// does, the matter and risk, then the facts a lawyer weighs. Opening it never
/// approves, sends or signs anything.
class ApprovalRow extends StatelessWidget {
  const ApprovalRow({
    super.key,
    required this.approval,
    required this.matterName,
    required this.role,
    required this.lawyer,
    required this.now,
    required this.onTap,
  });

  final Approval approval;
  final String matterName;
  final Role? role;
  final String lawyer;
  final DateTime now;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final a = approval;
    final text = AppText.of(context);
    final pending = a.status.isPending;
    final ready = approvalReadiness(a);
    final meta = approvalStatusMeta(a.status);
    final tone = pending ? readinessTone(ready.tone) : meta.tone;
    final label = pending ? ready.label : meta.label;
    final judgment = ToneColors.of(context, Tone.judgment).foreground;
    final blocked = ToneColors.of(context, Tone.blocked).foreground;
    final small = text.meta.copyWith(fontSize: 13);
    final mayApprove = canRoleApprove(a.requiredRole, role);
    final r = approvalKind(a.action) == ApprovalKind.externalSend ? recipientState(a.payload.to) : null;

    // Only what the lawyer weighs: who it goes to, and what stands in the
    // way. Nothing that says all is well ("No unresolved issues"), and nothing
    // the label above already says.
    final facts = <Widget>[
      if (r != null && r.status == RecipientStatus.ok) _Fact(icon: Icons.mail_outline, label: '${r.valid.first}${r.valid.length > 1 ? ' +${r.valid.length - 1}' : ''}', style: small),
      if (r != null && r.status != RecipientStatus.ok && !pending) _Fact(icon: Icons.warning_amber_rounded, label: 'No valid recipient', style: small),
      if (r != null && r.status != RecipientStatus.ok && pending && r.status != RecipientStatus.missing)
        _Fact(icon: Icons.warning_amber_rounded, label: 'Fix recipients', style: small.copyWith(color: blocked).weight(500)),
      if (a.basisCount <= 0) _Fact(icon: Icons.verified_outlined, label: 'No verified sources', style: small.copyWith(color: judgment)),
      if (a.unresolvedCount > 0) _Fact(icon: Icons.error_outline, label: plural(a.unresolvedCount, 'unresolved issue'), style: small.copyWith(color: judgment).weight(500)),
      if (pending && !mayApprove) _Fact(icon: Icons.lock_outline, label: 'Reviewer: ${requiredRoleLabel(a.requiredRole, lawyer: lawyer)} (not you)', style: small.copyWith(color: judgment)),
    ];

    return TodayRowTap(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(16, 11, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              StatusDot(tone: tone, size: 7),
              const SizedBox(width: 7),
              Expanded(
                child: Text(label, style: text.meta.copyWith(fontSize: 13, color: ToneColors.of(context, tone).foreground).weight(600), maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              const SizedBox(width: 8),
              TrailingTime(pending ? a.created : (a.decidedAt ?? a.updated), now: now),
            ],
          ),
          const SizedBox(height: 3),
          Text(dedash(a.title), style: text.body.copyWith(height: 1.3).weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 2),
          Row(
            children: [
              Flexible(child: Text(matterName, style: text.meta.copyWith(fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis)),
              if (a.riskClass != RiskClass.unknown) ...[const SizedBox(width: 8), RiskBadge(risk: a.riskClass)],
            ],
          ),
          if (pending && facts.isNotEmpty) ...[
            const SizedBox(height: 4),
            Wrap(spacing: 12, runSpacing: 2, children: facts),
          ],
        ],
      ),
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact({required this.label, required this.style, this.icon});

  final String label;
  final TextStyle style;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (icon != null) ...[ExcludeSemantics(child: Icon(icon, size: 14, color: style.color)), const SizedBox(width: 4)],
        Flexible(
          child: Text(label, style: style, maxLines: 1, overflow: TextOverflow.ellipsis),
        ),
      ],
    );
  }
}

/// One proposed update in the queue: where it came from, what Lisa suggests
/// and why. Opening it shows the details and the decision.
class ProposalRow extends StatelessWidget {
  const ProposalRow({super.key, required this.proposal, required this.matterName, required this.now, required this.onTap});

  final Proposal proposal;
  final String matterName;
  final DateTime now;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = proposal;
    final text = AppText.of(context);
    final pending = p.status == ProposalStatus.pending;
    final meta = proposalStatusMeta(p.status);
    final tone = pending ? Tone.judgment : meta.tone;
    final kicker = pending ? 'Proposed update' : meta.label;
    final under = [proposalSourceLabel(p.sourceKind), if (matterName.isNotEmpty) matterName].join(' · ');
    return TodayRowTap(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(16, 11, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              StatusDot(tone: tone, size: 7),
              const SizedBox(width: 7),
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: kicker, style: text.meta.copyWith(fontSize: 13, color: ToneColors.of(context, tone).foreground).weight(600)),
                      if (pending && p.confidence > 0 && p.confidence < 0.6)
                        TextSpan(text: '  Check carefully', style: text.meta.copyWith(fontSize: 13, color: ToneColors.of(context, Tone.judgment).foreground)),
                    ],
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              const SizedBox(width: 8),
              TrailingTime(pending ? p.created : (p.decidedAt ?? p.updated), now: now),
            ],
          ),
          const SizedBox(height: 3),
          Text(dedash(p.title), style: text.body.copyWith(height: 1.3).weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
          if (p.rationale.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(dedash(p.rationale), style: text.meta.copyWith(fontSize: 13.5), maxLines: 2, overflow: TextOverflow.ellipsis),
          ],
          const SizedBox(height: 2),
          Text(under, style: text.meta.copyWith(fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
        ],
      ),
    );
  }
}
