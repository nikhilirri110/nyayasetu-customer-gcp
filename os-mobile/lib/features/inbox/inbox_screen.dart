import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/segmented_tabs.dart';
import '../../ui/skeleton.dart';
import '../../ui/tone.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import '../matters/matters_screen.dart' show FilterPill;
import '../matters/shell_matters.dart';
import 'email_body.dart' show EmailContent;
import 'inbox_data.dart';

/// Inbox: the lawyer's own mailbox, sorted by Lisa into new leads, mail for
/// matters, quarantine and everything else. Nothing is sent, opened as a
/// matter or imported without the lawyer.
class InboxScreen extends ConsumerStatefulWidget {
  const InboxScreen({super.key});

  @override
  ConsumerState<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends ConsumerState<InboxScreen> {
  Queue? _queue;
  var _showDone = false;

  Future<void> _refresh() async {
    ref.read(liveRefreshProvider.notifier).refreshAll();
    final me = ref.read(meProvider)?.id;
    if (me == null) return;
    try {
      await Future.wait([
        ref.read(liveListProvider(inboxItemsQuery(me)).future),
        Future<void>.delayed(const Duration(milliseconds: 600)),
      ]).timeout(const Duration(seconds: 6));
    } catch (_) {
      // Offline or slow: whatever arrives later still shows.
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = ref.watch(inboxDataProvider);
    final matterNames = ref.watch(shellMattersProvider.select((s) => {for (final m in s.all.values) m.id: m.name}));

    if (data.connectorsLoaded && data.mail == null && data.loaded) {
      return TabScreen(
        title: 'Inbox',
        child: _Scrollable(
          child: EmptyState(
            icon: Icons.mail_outline_rounded,
            title: 'Connect your mailbox',
            body: 'Lisa reads new mail, sorts it and suggests what to do. She drafts replies into your own mailbox and never sends anything.',
            action: FilledButton(onPressed: () => context.push(AppRoutes.settings), child: const Text('Connect your mailbox')),
          ),
        ),
      );
    }

    final counts = openCounts(data.items);
    final queue = defaultQueue(counts, _queue);
    final list = queueItems(data.items, queue, done: _showDone);

    Widget body;
    if (data.loading) {
      body = const SkeletonList(count: 5);
    } else if (data.error != null) {
      final err = data.error;
      body = err is ApiError && err.isForbidden
          ? const ErrorState.noAccess()
          : ErrorState(
              title: "Couldn't load your inbox",
              message: err is ApiError ? err.message : null,
              onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
            );
    } else if (list.isEmpty) {
      body = EmptyState(
        icon: Icons.inbox_outlined,
        title: _showDone ? 'Nothing done here yet' : (data.live ? 'Nothing waiting here' : 'Nothing here'),
      );
    } else {
      body = ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
        itemCount: list.length,
        itemBuilder: (_, i) => InboxRow(
          item: list[i],
          matterName: matterNames[list[i].matter] ?? '',
          onTap: () => context.push(AppRoutes.inboxItem(list[i].id)),
        ),
      );
    }

    final tabs = [
      for (final q in Queue.values)
        if (q == queue || (counts[q] ?? 0) > 0) TabSpec(id: q.wire, label: q.label, count: (counts[q] ?? 0) > 0 ? counts[q] : null),
    ];

    return TabScreen(
      title: 'Inbox',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          if (data.mail != null) _SyncNote(mail: data.mail!),
          Padding(
            padding: const EdgeInsets.fromLTRB(0, 4, 0, 4),
            child: Row(
              children: [
                Expanded(
                  child: SegmentedTabs(
                    tabs: tabs,
                    current: queue.wire,
                    onSelect: (id) => setState(() => _queue = Queue.fromWire(id)),
                  ),
                ),
                FilterPill(label: 'Done', selected: _showDone, onTap: () => setState(() => _showDone = !_showDone)),
                const SizedBox(width: 8),
              ],
            ),
          ),
          Expanded(
            child: RefreshIndicator.adaptive(
              onRefresh: withRefreshHaptic(_refresh),
              child: body is ListView ? body : _Scrollable(child: body),
            ),
          ),
        ],
      ),
    );
  }
}

/// Which mailbox, and when it was last checked (or what is wrong with it).
class _SyncNote extends StatelessWidget {
  const _SyncNote({required this.mail});

  final Connector mail;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    if (mail.status != ConnectorStatus.active) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
        child: InkWell(
          onTap: () => context.push(AppRoutes.settings),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Text(
              '${mail.status == ConnectorStatus.needsReconnect ? 'Your mailbox needs you to connect again.' : (mail.lastError.isNotEmpty ? mail.lastError : 'The mailbox connection has a problem.')} Open Settings.',
              style: text.meta.copyWith(color: status.blocked, fontSize: 13),
            ),
          ),
        ),
      );
    }
    final checked = mail.lastMailSync == null ? ', first check in a moment' : ', checked ${agoAt(mail.lastMailSync)}';
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
      child: Text('${mail.accountEmail}$checked', style: text.meta.copyWith(fontSize: 13), maxLines: 1, overflow: TextOverflow.ellipsis),
    );
  }
}

/// Lets pull to refresh work over a state that is not a list.
class _Scrollable extends StatelessWidget {
  const _Scrollable({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, box) => SingleChildScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      child: ConstrainedBox(constraints: BoxConstraints(minHeight: box.maxHeight), child: child),
    ),
  );
}

/// One triaged email: sender and time, subject, the opening line, then what
/// Lisa made of it (urgency, category, matter, reply expected, attachments).
class InboxRow extends StatelessWidget {
  const InboxRow({super.key, required this.item, required this.matterName, required this.onTap});

  final InboxItem item;
  final String matterName;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final unread = item.status == InboxStatus.fresh;
    final urg = urgencyLabel(item.urgency);
    final top = item.candidates.isEmpty ? null : item.candidates.first;
    // The opening of the email as one line, words only (an HTML body loses its markup).
    final firstLine = EmailContent.parse(item.snippet).preview;
    final when = item.receivedAt ?? item.created;
    final linked = item.matter.isNotEmpty ? matterName : '';
    final meta = <Widget>[
      if (urg != null) _Tag(label: urg.$1, tone: urg.$2),
      if (item.category != InboxCategory.unclassified && item.category != InboxCategory.unknown)
        Text(categoryLabel(item.category), style: text.meta.copyWith(fontSize: 12.5)),
      if (linked.isNotEmpty)
        Text(linked, style: text.meta.copyWith(fontSize: 12.5, color: text.body.color), maxLines: 1, overflow: TextOverflow.ellipsis)
      else if (top != null)
        Text('${scoreWord(top.score)} ${top.name.isEmpty ? 'a matter' : top.name}', style: text.meta.copyWith(fontSize: 12.5), maxLines: 1, overflow: TextOverflow.ellipsis),
      if (item.needsReply) const _IconText(icon: Icons.reply_rounded, label: 'Reply'),
      if (item.attachments.isNotEmpty) _IconText(icon: Icons.attach_file_rounded, label: '${item.attachments.length}'),
    ];
    return Semantics(
      button: true,
      label: '${unread ? 'New. ' : ''}${senderName(item)}. ${item.subject.isEmpty ? '(no subject)' : item.subject}',
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 72),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (unread) ...[
                    Container(width: 7, height: 7, decoration: BoxDecoration(color: scheme.primary, shape: BoxShape.circle)),
                    const SizedBox(width: 8),
                  ],
                  Expanded(
                    child: Text(senderName(item), style: text.body.copyWith(fontSize: 15).weight(unread ? 600 : 500), maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
                  const SizedBox(width: 8),
                  Text(agoAt(when), style: text.meta.copyWith(fontSize: 12.5)),
                ],
              ),
              const SizedBox(height: 2),
              Text(
                item.subject.isEmpty ? '(no subject)' : item.subject,
                style: text.body.copyWith(fontSize: 14.5, color: unread ? null : text.body.color?.withValues(alpha: 0.85)),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              if (firstLine.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(firstLine, style: text.meta.copyWith(fontSize: 13), maxLines: 1, overflow: TextOverflow.ellipsis),
              ],
              if (meta.isNotEmpty) ...[
                const SizedBox(height: 6),
                Wrap(spacing: 10, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: meta),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _Tag extends StatelessWidget {
  const _Tag({required this.label, required this.tone});

  final String label;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    final colors = ToneColors.of(context, tone);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(color: colors.background, borderRadius: BorderRadius.circular(4)),
      child: Text(label, style: AppText.of(context).meta.copyWith(fontSize: 12, color: colors.foreground).weight(500)),
    );
  }
}

class _IconText extends StatelessWidget {
  const _IconText({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 14, color: status.mutedFg),
        const SizedBox(width: 3),
        Text(label, style: text.meta.copyWith(fontSize: 12.5)),
      ],
    );
  }
}

/// Exposed for the detail screen: the urgency tag.
class UrgencyTag extends StatelessWidget {
  const UrgencyTag({super.key, required this.urgency});

  final int urgency;

  @override
  Widget build(BuildContext context) {
    final u = urgencyLabel(urgency);
    return u == null ? const SizedBox.shrink() : _Tag(label: u.$1, tone: u.$2);
  }
}
