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
import '../../data/models.dart';
import '../../ui/lisa_markdown.dart';
import '../../ui/section_title.dart';
import '../../ui/skeleton.dart';
import '../../ui/tone.dart';
import 'approvals_data.dart';

/// Where the email's facts come from: the consent matrix if Lisa made one, else
/// the matter's work, and Lisa's draft.
class EvidenceLinks extends ConsumerWidget {
  const EvidenceLinks({super.key, required this.approval, required this.workProductId});

  final Approval approval;
  final String workProductId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final matrix = ref
        .watch(
          liveListProvider(
            LiveQuery(
              'work_products',
              filter: 'matter = "${approval.matter}" && kind = "consent_matrix" && status != "superseded"',
              sort: '-version',
              fields: 'id,citations_total,citations_verified',
              perPage: 1,
            ),
          ),
        )
        .value
        ?.firstOrNull;
    final primary = Theme.of(context).colorScheme.primary;
    final style = AppText.of(context).meta.copyWith(color: primary).weight(500);
    return Wrap(
      spacing: 4,
      children: [
        TextButton.icon(
          onPressed: () => context.push(matrix != null ? AppRoutes.workProduct(matrix.id) : AppRoutes.matter(approval.matter, tab: 'work')),
          icon: const Icon(Icons.find_in_page_outlined, size: 16),
          label: Text(
            matrix != null
                ? 'View evidence: consent matrix (${matrix.getIntValue('citations_verified')}/${matrix.getIntValue('citations_total')} verified)'
                : 'View evidence in the ${terms.matter}',
            style: style,
          ),
        ),
        if (workProductId.isNotEmpty)
          TextButton(
            onPressed: () => context.push(AppRoutes.workProduct(workProductId)),
            child: Text("Lisa's draft", style: style),
          ),
      ],
    );
  }
}

/// The work product being signed off, inline, so the partner reads what they sign.
class SignoffWork extends ConsumerWidget {
  const SignoffWork({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final v = ref.watch(liveRecordProvider(LiveRecordQuery('work_products', id)));
    final record = v.value;
    final wp = record == null ? null : WorkProduct.fromRecord(record);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionTitle(
          'The work product',
          action: wp == null || wp.citationsTotal == 0
              ? null
              : Text('${wp.citationsVerified} of ${wp.citationsTotal} citations verified', style: text.meta.copyWith(fontSize: 12.5)),
        ),
        if (wp == null)
          v.hasError ? Text("Couldn't load the work product.", style: text.meta) : const Skeleton(height: 200, radius: 12)
        else
          DecoratedBox(
            decoration: BoxDecoration(
              color: scheme.surfaceContainerLowest,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: status.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 4, 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text('${dedash(wp.title)} · v${wp.version}', style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
                      ),
                      TextButton(onPressed: () => context.push(AppRoutes.workProduct(wp.id)), child: const Text('Open full document')),
                    ],
                  ),
                ),
                Divider(height: 1, thickness: 1, color: status.border),
                Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 16), child: LisaMarkdown(wp.content)),
                Divider(height: 1, thickness: 1, color: status.border),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                  child: Text(
                    'Every numbered chip opens the exact quoted span in its source. Unverified quotes were excluded before drafting.',
                    style: text.meta.copyWith(fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class WhatHappens extends StatelessWidget {
  const WhatHappens({super.key, required this.kind});

  final ApprovalKind kind;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final points = switch (kind) {
      ApprovalKind.externalSend => [
        'Approving records exactly this email, including any edits you make here. CouncilGPT does not send external email yet: you send the approved text from your own mail.',
        'The approved text is bound by a SHA-256 hash. If anything differs from what you approved, Lisa refuses to send.',
        'Sending is idempotent: a retry can never send twice.',
        "Your name, role, time, note and the hash are written to the ${terms.matter}'s hash-chained audit trail.",
      ],
      ApprovalKind.signoff => [
        'The work product is marked Approved under your name and can be treated as final.',
        'The plan continues to the next step; nothing is sent outside the firm by this approval.',
        "Your decision, role and time are written to the ${terms.matter}'s hash-chained audit trail.",
      ],
      ApprovalKind.other => [
        "Lisa performs this step exactly as described above. Your decision, role and time are written to the ${terms.matter}'s audit trail.",
      ],
    };
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: status.border),
      ),
      child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          title: Text('What happens when you approve', style: text.body.weight(500)),
          shape: const Border(),
          collapsedShape: const Border(),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final p in points)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('•  ', style: text.meta),
                    Expanded(child: Text(p, style: text.meta.copyWith(fontSize: 13.5, height: 1.45))),
                  ],
                ),
              ),
            Text(
              'Return to Lisa sends your note back to the drafting step; Reject stops this action without running it.',
              style: text.meta.copyWith(fontSize: 13.5, height: 1.45),
            ),
          ],
        ),
      ),
    );
  }
}

/// The recorded decision: who, when, their note, and the audit fingerprint.
class DecidedCard extends ConsumerWidget {
  const DecidedCard({super.key, required this.approval, required this.decider, required this.lawyer, required this.email});

  final Approval approval;
  final OsUser? decider;
  final String lawyer;
  final bool email;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final a = approval;
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final meta = approvalStatusMeta(a.status);
    final colors = ToneColors.of(context, meta.tone);
    final icon = switch (a.status) {
      ApprovalStatus.approved => Icons.check_rounded,
      ApprovalStatus.rejected => Icons.close_rounded,
      ApprovalStatus.returned => Icons.undo_rounded,
      _ => Icons.schedule_rounded,
    };
    final who = decider?.name.isNotEmpty == true ? decider!.name : someLawyer(lawyer);
    final title = decider?.title.isNotEmpty == true ? ', ${decider!.title}' : '';
    final when = a.decidedAt == null ? '' : ' · ${dateTime(a.decidedAt!.toIso8601String())}';
    final outbox = email && a.status == ApprovalStatus.approved
        ? ref.watch(liveListProvider(LiveQuery('outbox', filter: 'approval = "${a.id}"', fields: 'id,status,sent_at'))).value?.firstOrNull
        : null;
    final hash = a.payloadHash.length > 16 ? a.payloadHash.substring(0, 16) : a.payloadHash;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: scheme.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: status.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(color: colors.background, shape: BoxShape.circle),
            child: Icon(icon, size: 18, color: colors.foreground),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Semantics(
                  liveRegion: true,
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: meta.label, style: text.body.weight(600)),
                        TextSpan(text: a.status == ApprovalStatus.expired ? when : ' by $who$title$when'),
                      ],
                    ),
                    style: text.body,
                  ),
                ),
                if (a.decisionNote.isNotEmpty) ...[const SizedBox(height: 4), Text('“${a.decisionNote}”', style: text.meta.copyWith(fontSize: 14))],
                if (email && a.status == ApprovalStatus.approved) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      ExcludeSemantics(child: Icon(Icons.mail_outline, size: 14, color: status.mutedFg)),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          outbox == null
                              ? 'Lisa is recording it'
                              : outbox.getStringValue('status') == 'sent'
                              ? 'Sent · ${dateTime(outbox.getStringValue('sent_at'))}'
                              : 'Not delivered: send the approved text from your own mail',
                          style: text.meta,
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 8),
                Row(
                  children: [
                    ExcludeSemantics(child: Icon(Icons.fingerprint_rounded, size: 14, color: status.mutedFg)),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        'Recorded in the audit trail${hash.isEmpty ? '' : ' · approved text sha256 $hash…'}',
                        style: text.mono.copyWith(fontSize: 11, color: status.mutedFg),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
