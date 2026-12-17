import 'package:flutter/material.dart';


import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/tone.dart';
import '../../ui/trailing_time.dart';
import '../today/today_common.dart' show TodayRowTap;

// Work product's words and marks, shared by the matter's Work tab, the firm's
// Work list and the work product screen (the web's `components/os/work/shared`).

IconData workKindIcon(WorkProductKind k) => switch (k) {
  WorkProductKind.diligenceMemo => Icons.article_outlined,
  WorkProductKind.consentMatrix || WorkProductKind.tabularReview => Icons.grid_view_outlined,
  WorkProductKind.issueRegister || WorkProductKind.closingChecklist => Icons.checklist_rounded,
  WorkProductKind.reviewPack => Icons.inventory_2_outlined,
  WorkProductKind.emailDraft => Icons.mail_outline,
  WorkProductKind.researchNote => Icons.edit_note_outlined,
  WorkProductKind.changeReport => Icons.difference_outlined,
  WorkProductKind.hearingBundle => Icons.gavel_outlined,
  _ => Icons.description_outlined,
};

(String, Tone) workStatusView(WorkProductStatus s) => switch (s) {
  WorkProductStatus.draft => ('Draft', Tone.muted),
  WorkProductStatus.inReview => ('In review', Tone.judgment),
  WorkProductStatus.approved => ('Approved', Tone.ok),
  WorkProductStatus.delivered => ('Delivered', Tone.ok),
  WorkProductStatus.superseded => ('Superseded', Tone.muted),
  WorkProductStatus.unknown => ('Draft', Tone.muted),
};

class WorkStatusPill extends StatelessWidget {
  const WorkStatusPill({super.key, required this.status});

  final WorkProductStatus status;

  @override
  Widget build(BuildContext context) {
    final (label, tone) = workStatusView(status);
    return Pill(label: label, tone: tone);
  }
}

/// "12/14 verified" with a shield, green when every citation checks out.
class CitationsLine extends StatelessWidget {
  const CitationsLine({super.key, required this.verified, required this.total});

  final int verified;
  final int total;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    if (total == 0) return Text('No citations', style: text.meta.copyWith(fontSize: 12.5));
    final all = verified == total;
    final color = all ? status.ok : status.judgment;
    return Semantics(
      label: '$verified of $total citations verified against the source',
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(all ? Icons.verified_user_outlined : Icons.gpp_maybe_outlined, size: 14, color: color),
          const SizedBox(width: 4),
          Text('$verified/$total verified', style: text.meta.copyWith(fontSize: 12.5, color: color, fontFeatures: const [FontFeature.tabularFigures()])),
        ],
      ),
    );
  }
}

/// One work product in a list: icon, title (two lines at most) with when on
/// the right, what it is and where, then its status and citations. The whole
/// row opens it.
class WorkRow extends StatelessWidget {
  const WorkRow({super.key, required this.work, required this.onTap, this.matterName = '', this.now});

  final WorkProduct work;
  final VoidCallback onTap;

  /// Shown on the firm-wide list.
  final String matterName;
  final DateTime? now;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final w = work;
    final old = w.status == WorkProductStatus.superseded;
    // What it is (unless the title already says it) and where.
    final meta = [if (matterName.isNotEmpty) matterName, if (!dedash(w.title).toLowerCase().startsWith(w.kind.label.toLowerCase())) w.kind.label, if (w.version > 1) 'v${w.version}'].join(' · ');
    return Opacity(
      opacity: old ? 0.65 : 1,
      child: TodayRowTap(
        onTap: onTap,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        label: '${dedash(w.title)}, ${w.kind.label}, version ${w.version}, ${workStatusView(w.status).$1}',
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 32,
              height: 32,
              decoration: BoxDecoration(color: ToneColors.of(context, Tone.primary).background, borderRadius: BorderRadius.circular(8)),
              child: Icon(workKindIcon(w.kind), size: 18, color: Theme.of(context).colorScheme.primary),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(child: Text(dedash(w.title), style: text.body.copyWith(height: 1.3).weight(500), maxLines: 2, overflow: TextOverflow.ellipsis)),
                      const SizedBox(width: 8),
                      Padding(padding: const EdgeInsets.only(top: 2), child: TrailingTime(w.updated ?? w.created, now: now ?? DateTime.now())),
                    ],
                  ),
                  if (meta.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(meta, style: text.meta.copyWith(fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                  ],
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 10,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      WorkStatusPill(status: w.status),
                      if (w.citationsTotal > 0) CitationsLine(verified: w.citationsVerified, total: w.citationsTotal),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
