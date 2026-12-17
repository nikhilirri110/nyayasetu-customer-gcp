import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/routes.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/lisa_markdown.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/tone.dart';
import '../evidence/evidence_data.dart' show personNameProvider;
import '../matter_tabs/matter_tab_data.dart' show workListFields;
import '../matter_tabs/review_tab.dart' show GridDocumentCard;
import '../matter_tabs/tab_kit.dart';
import '../matters/matter_controller.dart' show matterFilter, matterProvider;
import '../matters/matter_ui.dart' show countOf;
import 'work_export.dart';
import 'work_ui.dart';

final _workRecordProvider = Provider.autoDispose.family<AsyncValue<RecordModel>, String>(
  (ref, id) => ref.watch(liveRecordProvider(LiveRecordQuery('work_products', id))),
);

/// Every version of one work product: the same matter and kind, newest first.
final _versionsProvider = Provider.autoDispose.family<List<WorkProduct>, (String, String)>((ref, key) {
  final q = LiveQuery('work_products', filter: matterFilter(key.$1, 'kind = "${key.$2}"'), sort: '-version', fields: workListFields, perPage: 50);
  return [for (final r in ref.watch(liveListProvider(q)).value ?? const <RecordModel>[]) WorkProduct.fromRecord(r)];
});

/// The newest approval that holds this work product.
final _approvalProvider = Provider.autoDispose.family<Approval?, String>((ref, id) {
  final safe = id.replaceAll(r'\', r'\\').replaceAll('"', r'\"');
  final q = LiveQuery('approvals', filter: 'work_product = "$safe"', sort: '-created', perPage: 5);
  final records = ref.watch(liveListProvider(q)).value ?? const <RecordModel>[];
  return records.isEmpty ? null : Approval.fromRecord(records.first);
});

/// The document a work product is: rendered with its numbered citation chips,
/// its verification record, versions and approval state, and the exports (Word,
/// PDF, PowerPoint, Excel, CSV, Markdown) to the share sheet.
class WorkProductScreen extends ConsumerStatefulWidget {
  const WorkProductScreen({super.key, required this.id});

  final String id;

  @override
  ConsumerState<WorkProductScreen> createState() => _WorkProductScreenState();
}

class _WorkProductScreenState extends ConsumerState<WorkProductScreen> {
  /// Table or document, for a work product that carries a table. Null: its natural view.
  bool? _table;
  var _exporting = false;

  /// The export formats as a sheet, with the note on what every export carries.
  Future<ExportFormat?> _pickFormat(bool tabular) => AppSheet.show<ExportFormat>(
    context,
    title: 'Export',
    useRootNavigator: true,
    child: Builder(
      builder: (sheet) {
        final text = AppText.of(sheet);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final f in ExportFormat.values)
              if (!f.needsTable || tabular)
                InkWell(
                  onTap: () => Navigator.of(sheet).pop(f),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 52),
                    child: Row(
                      children: [
                        Icon(f.icon, size: 22),
                        const SizedBox(width: 14),
                        Expanded(child: Text(f.label, style: text.body.weight(500))),
                        Text(f.ext, style: text.meta),
                      ],
                    ),
                  ),
                ),
            const SizedBox(height: 8),
            Text('Privilege legend and citations as footnotes. Every export is recorded in the ${terms.matter} audit trail.', style: text.meta.copyWith(fontSize: 13)),
          ],
        );
      },
    ),
  );

  Future<void> _export(WorkProduct wp, Rect? origin) async {
    final tabular = wp.tabular != null;
    final formats = [
      for (final f in ExportFormat.values)
        if (!f.needsTable || tabular) f,
    ];
    final picked = await showAdaptiveMenu(
      context,
      title: 'Export',
      at: origin,
      actions: [for (final f in formats) SheetAction(f.wire, f.icon, f.label, symbol: f.symbol, subtitle: f.ext)],
      fallback: () async => (await _pickFormat(tabular))?.wire,
    );
    final format = formats.where((f) => f.wire == picked).firstOrNull;
    if (format == null || !mounted) return;
    setState(() => _exporting = true);
    try {
      await exportWorkProduct(context, ref, wp.id, format, origin: origin);
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final value = ref.watch(_workRecordProvider(widget.id));
    final record = value.value;
    final wp = record == null ? null : WorkProduct.fromRecord(record);
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    final text = AppText.of(context);

    Widget body;
    if (wp == null) {
      final e = value.error;
      if (value.hasError) {
        body = ListView(
          children: [
            EmptyState(
              icon: Icons.description_outlined,
              title: e is ApiError && e.isForbidden ? ApiError.forbiddenMessage : 'This work product is not available',
              body: 'It may have been removed, or an ethical wall prevents you from seeing its ${terms.matter}.',
            ),
          ],
        );
      } else {
        body = ListView(
          padding: const EdgeInsets.all(16),
          children: const [
            Skeleton(height: 28, width: 240),
            SizedBox(height: Space.stack),
            Skeleton(height: 14, width: 180),
            SizedBox(height: 24),
            Skeleton(height: 320, radius: 12),
          ],
        );
      }
    } else {
      body = _WorkBody(
        work: wp,
        contentHash: record!.getStringValue('content_hash'),
        table:
            _table ??
            (wp.tabular != null && const {WorkProductKind.consentMatrix, WorkProductKind.issueRegister, WorkProductKind.tabularReview}.contains(wp.kind)),
        onView: (t) => setState(() => _table = t),
      );
    }

    return Scaffold(
      appBar: AppBar(
        centerTitle: ios,
        title: Text('Work product', style: text.title.copyWith(fontSize: 18)),
        leading: IconButton(
          tooltip: 'Back',
          icon: Icon(ios ? Icons.arrow_back_ios_new_rounded : Icons.arrow_back_rounded, size: ios ? 20 : 24),
          onPressed: () => context.canPop() ? context.pop() : context.go(wp == null ? AppRoutes.matters : AppRoutes.matter(wp.matter, tab: 'work')),
        ),
        actions: [
          if (wp != null)
            Builder(
              builder: (button) => IconButton(
                tooltip: 'Export',
                onPressed: _exporting ? null : () => _export(wp, NativeUi.rectOf(button)),
                icon: _exporting
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Icon(ios ? Icons.ios_share_rounded : Icons.share_outlined),
              ),
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            const ConnectivityBanner(),
            Expanded(child: body),
          ],
        ),
      ),
    );
  }
}

class _WorkBody extends ConsumerWidget {
  const _WorkBody({required this.work, required this.contentHash, required this.table, required this.onView});

  final WorkProduct work;
  final String contentHash;
  final bool table;
  final ValueChanged<bool> onView;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final w = work;
    final matter = ref.watch(matterProvider(w.matter)).value;
    final versions = ref.watch(_versionsProvider((w.matter, w.kind.wire)));
    final approval = ref.watch(_approvalProvider(w.id));
    final approver = ref.watch(personNameProvider(w.approvedBy));
    final title = dedash(w.title);
    final kind = w.kind.label;
    final showKind = w.kind != WorkProductKind.other && w.kind != WorkProductKind.unknown && !title.toLowerCase().contains(kind.toLowerCase());
    final byline = [
      if (showKind) kind,
      'v${w.version}',
      if (matter != null) '${matter.name}${matter.number.isEmpty ? '' : ' #${matter.number}'}',
      if (w.updated != null) '${w.author == WorkAuthor.user ? 'Edited' : 'Drafted by Lisa'}, ${dateTime(w.updated!.toIso8601String())}',
    ].join(' · ');
    final tabular = w.tabular;
    final bottom = MediaQuery.paddingOf(context).bottom;
    final all = w.fullyVerified;

    return ListView(
      padding: EdgeInsets.fromLTRB(16, 12, 16, 40 + bottom),
      children: [
        Semantics(header: true, child: Text(title, style: text.title.copyWith(fontSize: 26, height: 1.2))),
        const SizedBox(height: 8),
        Text(byline, style: text.meta.copyWith(fontSize: 13)),
        if (matter?.classification == Classification.privilegedConfidential) ...[
          const SizedBox(height: 8),
          const Align(
            alignment: Alignment.centerLeft,
            child: Pill(label: 'Privileged & confidential', tone: Tone.judgment, icon: Icons.lock_outline),
          ),
        ],
        const SizedBox(height: 16),
        // Status, approval and verification: what a lawyer checks before relying on it.
        TabPanel(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 8,
                runSpacing: 4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  WorkStatusPill(status: w.status),
                  Text('Updated ${relTimeAt(w.updated ?? w.created)}', style: text.meta.copyWith(fontSize: 13)),
                ],
              ),
              if (approver.isNotEmpty && w.approvedAt != null) ...[
                const SizedBox(height: 6),
                Text('Approved by $approver · ${dateTime(w.approvedAt!.toIso8601String())}', style: text.body.copyWith(fontSize: 14)),
              ],
              if (approval != null) ...[
                const SizedBox(height: 8),
                InkWell(
                  onTap: () => context.push(AppRoutes.approval(approval.id)),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                    child: Row(
                      children: [
                        Icon(Icons.approval_outlined, size: 18, color: status.mutedFg),
                        const SizedBox(width: 8),
                        Expanded(child: Text('Approval', style: text.body.copyWith(fontSize: 14))),
                        Pill(label: _approvalLabel(approval.status), tone: _approvalTone(approval.status)),
                        const SizedBox(width: Space.x3),
                        const Disclosure(),
                      ],
                    ),
                  ),
                ),
              ],
              const Divider(height: 24),
              if (w.citationsTotal > 0) ...[
                Row(
                  children: [
                    Icon(all ? Icons.verified_user_outlined : Icons.gpp_maybe_outlined, size: 18, color: all ? status.ok : status.judgment),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ThinProgress(value: w.citationsVerified / w.citationsTotal * 100, tone: all ? Tone.ok : Tone.judgment),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: '${w.citationsVerified} of ${w.citationsTotal}',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      const TextSpan(text: ' citations resolve character for character to the source version.'),
                      if (!all) const TextSpan(text: ' The rest are flagged; unverifiable quotes are never presented as evidence.'),
                    ],
                  ),
                  style: text.body.copyWith(fontSize: 14, height: 1.4),
                ),
              ] else
                Text('This document carries no source citations.', style: text.meta.copyWith(fontSize: 13.5)),
            ],
          ),
        ),
        if (tabular != null) ...[
          const SizedBox(height: 16),
          SegmentedButton<bool>(
            segments: const [
              ButtonSegment(value: true, label: Text('Table'), icon: Icon(Icons.table_rows_outlined, size: 18)),
              ButtonSegment(value: false, label: Text('Document'), icon: Icon(Icons.description_outlined, size: 18)),
            ],
            selected: {table},
            showSelectedIcon: false,
            onSelectionChanged: (s) => onView(s.first),
          ),
        ],
        const SizedBox(height: 20),
        if (tabular != null && table) ...[
          Text('${countOf(tabular.rows.length, 'row')} · tap an answer to see the exact source text', style: text.meta.copyWith(fontSize: 13)),
          const SizedBox(height: Space.x3),
          for (final r in tabular.rows)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: GridDocumentCard(row: r, columns: tabular.columns, fastScreen: tabular.fastScreen),
            ),
        ] else if (w.content.trim().isEmpty)
          Text('Lisa is still drafting this document.', style: text.meta.copyWith(fontSize: 14))
        else
          LisaMarkdown(stripLeadingTitle(w.content)),
        const SizedBox(height: 20),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.fingerprint, size: 16, color: status.mutedFg),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                'Numbered chips open the exact quoted span inside the stored source version.'
                '${contentHash.isEmpty ? '' : ' Content hash ${contentHash.length > 16 ? contentHash.substring(0, 16) : contentHash}…'}',
                style: text.meta.copyWith(fontSize: 12.5),
              ),
            ),
          ],
        ),
        if (versions.length > 1) ...[
          const SizedBox(height: 24),
          const CapsLabel('Versions'),
          const SizedBox(height: 8),
          TabPanel(
            padding: EdgeInsets.zero,
            child: Column(
              children: [
                for (final v in versions)
                  InkWell(
                    onTap: v.id == w.id ? null : () => context.pushReplacement(AppRoutes.workProduct(v.id)),
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 48),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      color: v.id == w.id ? ToneColors.of(context, Tone.primary).background : null,
                      child: Row(
                        children: [
                          Text('v${v.version}', style: text.body.weight(v.id == w.id ? 600 : 400)),
                          const SizedBox(width: 8),
                          Expanded(child: Text(relTimeAt(v.created), style: text.meta.copyWith(fontSize: 13))),
                          Text(workStatusView(v.status).$1, style: text.meta.copyWith(fontSize: 13)),
                          if (v.id == w.id) ...[
                            const SizedBox(width: 6),
                            Text('Showing', style: text.meta.copyWith(fontSize: 12, color: Theme.of(context).colorScheme.primary)),
                          ],
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
        if (matter != null) ...[
          const SizedBox(height: 24),
          OutlinedButton.icon(
            style: compactButton(),
            onPressed: () => backToMatter(context, matter.id),
            icon: const Icon(Icons.work_outline, size: 18),
            label: Text('Back to ${matter.name}', overflow: TextOverflow.ellipsis),
          ),
        ],
      ],
    );
  }

  static String _approvalLabel(ApprovalStatus s) => switch (s) {
    ApprovalStatus.pending => 'Waiting',
    ApprovalStatus.approved => 'Approved',
    ApprovalStatus.rejected => 'Rejected',
    ApprovalStatus.returned => 'Returned',
    ApprovalStatus.expired => 'Expired',
    ApprovalStatus.unknown => 'Approval',
  };

  static Tone _approvalTone(ApprovalStatus s) => switch (s) {
    ApprovalStatus.pending => Tone.judgment,
    ApprovalStatus.approved => Tone.ok,
    ApprovalStatus.rejected => Tone.blocked,
    _ => Tone.muted,
  };
}

/// The page under this one, as a path; null when there is none or no router.
String? previousLocation(BuildContext context) {
  final router = GoRouter.maybeOf(context);
  if (router == null) return null;
  final matches = router.routerDelegate.currentConfiguration.matches;
  if (matches.length < 2) return null;
  final prev = matches[matches.length - 2];
  return prev is ImperativeRouteMatch ? prev.matches.uri.path : prev.matchedLocation;
}

/// Back to the matter's Work tab: a pop when the matter is the page underneath
/// (it keeps its scroll and tab), otherwise go there, never a second copy.
void backToMatter(BuildContext context, String matterId) {
  if (context.canPop() && previousLocation(context) == AppRoutes.matter(matterId)) {
    context.pop();
  } else {
    context.go(AppRoutes.matter(matterId, tab: 'work'));
  }
}

/// The screen shows the title itself; a leading `# Title` in the text would repeat it.
String stripLeadingTitle(String md) => md.replaceFirst(RegExp(r'^\s*#\s+[^\n]+\n+'), '');
