import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/segmented_tabs.dart';
import '../../ui/skeleton.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import '../evidence/evidence_data.dart' show lawyerWord;
import '../matters/shell_matters.dart';
import '../today/today_common.dart' show QuietLine, TodayCard, TodaySection;
import 'approval_row.dart';
import 'approvals_data.dart';
import 'proposal_sheet.dart';

/// Which part of the queue shows (`?tab=proposals` opens Proposed updates).
enum QueueView { all, approvals, proposals }

/// Approvals: one queue for every consequential action Lisa has stopped for,
/// and the updates she proposes. Pending first, then recent decisions. Each row
/// opens the record; nothing is decided from the list.
class ApprovalsScreen extends ConsumerStatefulWidget {
  const ApprovalsScreen({super.key, this.tab});

  /// `?tab=` from the link.
  final String? tab;

  @override
  ConsumerState<ApprovalsScreen> createState() => _ApprovalsScreenState();
}

class _ApprovalsScreenState extends ConsumerState<ApprovalsScreen> {
  late QueueView _view = _viewFor(widget.tab);
  late DateTime _now = DateTime.now();

  static QueueView _viewFor(String? tab) => tab == 'proposals' ? QueueView.proposals : QueueView.all;

  @override
  void didUpdateWidget(ApprovalsScreen old) {
    super.didUpdateWidget(old);
    if (old.tab != widget.tab) _view = _viewFor(widget.tab);
  }

  Future<void> _refresh() async {
    setState(() => _now = DateTime.now());
    ref.read(liveRefreshProvider.notifier).refreshAll();
    try {
      await ref.read(liveListProvider(queuePendingQuery).future).timeout(const Duration(seconds: 10));
    } catch (_) {
      // The list says what went wrong; the spinner only has to stop.
    }
  }

  void _retry() => ref.read(liveRefreshProvider.notifier).refreshAll();

  @override
  Widget build(BuildContext context) {
    final pendingV = ref.watch(liveListProvider(queuePendingQuery));
    final decidedV = ref.watch(liveListProvider(queueDecidedQuery));
    final proposalsV = ref.watch(liveListProvider(proposalsQuery(_now)));
    final shell = ref.watch(shellMattersProvider);
    final role = ref.watch(meProvider)?.role;
    final lawyer = lawyerWord(ref.watch(siteProvider));

    final queue = buildQueue(
      [for (final r in pendingV.value ?? const []) Approval.fromRecord(r)],
      [for (final r in decidedV.value ?? const []) Approval.fromRecord(r)],
    );
    // Archived matters' proposals stay out until the matter is restored.
    final proposals = [
      for (final r in proposalsV.value ?? const [])
        if (Proposal.fromRecord(r) case final p when p.matter.isEmpty || !shell.archivedIds.contains(p.matter)) p,
    ];
    final pendingProposals = [
      for (final p in proposals)
        if (p.status == ProposalStatus.pending) p,
    ];
    final decidedProposals = [
      for (final p in proposals)
        if (p.status != ProposalStatus.pending) p,
    ];

    final loading = !pendingV.hasValue && !pendingV.hasError;
    final failed = pendingV.hasError && !pendingV.hasValue;
    String matterName(String id) => shell.all[id]?.name ?? terms.Matter;

    final showTabs = proposals.isNotEmpty || _view != QueueView.all;
    final Widget body;
    if (loading) {
      body = const SkeletonList(count: 4);
    } else if (failed) {
      final e = pendingV.error;
      body = e is ApiError && e.isForbidden
          ? const ErrorState.noAccess()
          : ErrorState(
              title: e is ApiError && e.isNetwork ? "You're offline" : "Couldn't load approvals",
              message: e is ApiError ? e.message : null,
              onRetry: _retry,
            );
    } else if (queue.isEmpty && proposals.isEmpty) {
      body = const EmptyState(icon: Icons.verified_outlined, title: 'No approvals', body: 'Lisa stops here before anything leaves the firm.');
    } else {
      body = _QueueList(
        view: _view,
        queue: queue,
        pendingProposals: pendingProposals,
        decidedProposals: decidedProposals,
        decidedFailed: decidedV.hasError && !decidedV.hasValue,
        matterName: matterName,
        role: role,
        lawyer: lawyer,
        now: _now,
        onRetry: _retry,
      );
    }

    return TabScreen(
      title: 'Approvals',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          if (showTabs && !loading && !failed)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: SegmentedTabs(
                tabs: [
                  const TabSpec(id: 'all', label: 'All'),
                  TabSpec(id: 'approvals', label: 'Approvals', count: queue.pending.isEmpty ? null : queue.pending.length),
                  TabSpec(id: 'proposals', label: 'Proposed updates', count: pendingProposals.isEmpty ? null : pendingProposals.length),
                ],
                current: _view.name,
                onSelect: (id) => setState(() => _view = QueueView.values.byName(id)),
              ),
            ),
          Expanded(
            child: RefreshIndicator.adaptive(
              onRefresh: withRefreshHaptic(_refresh),
              child: body is _QueueList
                  ? body
                  : LayoutBuilder(
                      builder: (context, c) => ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        children: [
                          ConstrainedBox(
                            constraints: BoxConstraints(minHeight: c.maxHeight),
                            child: body,
                          ),
                        ],
                      ),
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

class _QueueList extends StatelessWidget {
  const _QueueList({
    required this.view,
    required this.queue,
    required this.pendingProposals,
    required this.decidedProposals,
    required this.decidedFailed,
    required this.matterName,
    required this.role,
    required this.lawyer,
    required this.now,
    required this.onRetry,
  });

  final QueueView view;
  final ApprovalQueue queue;
  final List<Proposal> pendingProposals;
  final List<Proposal> decidedProposals;
  final bool decidedFailed;
  final String Function(String matterId) matterName;
  final Role? role;
  final String lawyer;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final showApprovals = view != QueueView.proposals;
    final showProposals = view == QueueView.proposals || (view == QueueView.all && pendingProposals.isNotEmpty);

    Widget approvalRows(List<Approval> list) => TodayCard(
      children: [
        for (final a in list)
          ApprovalRow(
            key: ValueKey('approval-${a.id}'),
            approval: a,
            matterName: matterName(a.matter),
            role: role,
            lawyer: lawyer,
            now: now,
            onTap: () => context.push(AppRoutes.approval(a.id)),
          ),
      ],
    );

    Widget proposalRows(List<Proposal> list) => TodayCard(
      children: [
        for (final p in list)
          ProposalRow(
            key: ValueKey('proposal-${p.id}'),
            proposal: p,
            matterName: p.matter.isEmpty ? '' : matterName(p.matter),
            now: now,
            onTap: () => ProposalSheet.show(context, p.id),
          ),
      ],
    );

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
      children: [
        if (showApprovals)
          TodaySection(
            title: 'Pending',
            count: queue.pending.length,
            topGap: 12,
            child: queue.pending.isEmpty ? const QuietLine('Nothing waiting for approval.') : approvalRows(queue.pending),
          ),
        if (showProposals)
          TodaySection(
            title: 'Proposed updates',
            count: pendingProposals.length,
            topGap: showApprovals ? 28 : 12,
            child: pendingProposals.isEmpty
                ? const QuietLine('Nothing to review.')
                : proposalRows(pendingProposals),
          ),
        if (showApprovals && (queue.decided.isNotEmpty || decidedFailed))
          TodaySection(
            title: 'Decided',
            count: queue.decided.length,
            child: decidedFailed
                ? Row(
                    children: [
                      Expanded(child: Text("Couldn't load past decisions.", style: text.meta)),
                      TextButton(onPressed: onRetry, child: const Text('Try again')),
                    ],
                  )
                : approvalRows(queue.decided),
          ),
        if (view == QueueView.proposals && decidedProposals.isNotEmpty)
          TodaySection(title: 'Decided in the last 30 days', count: decidedProposals.length, child: proposalRows(decidedProposals)),
      ],
    );
  }
}
