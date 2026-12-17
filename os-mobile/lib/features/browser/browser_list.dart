import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/section_title.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import 'browser_data.dart';
import 'task_panel.dart' show browserWhen;

/// What Lisa does on her own and where she stops, said once on each browser.
const browserStopsNote =
    'Lisa stops and waits before anything that submits, pays, files, sends or agrees, and whenever a site asks for a password, a code or a CAPTCHA. Take over, on the phone or a computer, to do those yourself.';

/// One browser's tasks: the one Lisa is on, a way to give her a job, and
/// earlier ones. Used for the lawyer's own browser (Browser page) and for a
/// matter's (its Browser tab).
class BrowserTaskList extends ConsumerWidget {
  const BrowserTaskList({super.key, this.matterId, this.header = const []});

  /// That matter's browser; null for the lawyer's own.
  final String? matterId;

  /// Shown above the list (the Browser page's "In your matters").
  final List<Widget> header;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final me = ref.watch(meProvider);
    final bottom = MediaQuery.paddingOf(context).bottom;
    if (me == null) return const SizedBox.shrink();
    final query = browserTasksQuery(matterId: matterId, userId: me.id);
    final async = ref.watch(liveListProvider(query));
    final tasks = [for (final r in async.value ?? const []) BrowserTask.fromRecord(r)];
    final live = tasks.where((t) => t.status.isLive).firstOrNull;
    final past = tasks.where((t) => !t.status.isLive).toList();

    Future<void> refresh() async {
      ref.read(liveRefreshProvider.notifier).refreshAll();
      try {
        await Future.wait([ref.read(liveListProvider(query).future), Future<void>.delayed(const Duration(milliseconds: 600))]).timeout(const Duration(seconds: 6));
      } catch (_) {
        // Offline or slow: whatever arrives later still shows.
      }
    }

    final List<Widget> body;
    if (async.value == null && !async.hasError) {
      body = const [SkeletonList(count: 3, padding: EdgeInsets.zero)];
    } else if (async.value == null) {
      final e = async.error;
      body = [
        if (e is ApiError && e.isForbidden)
          const ErrorState.noAccess()
        else
          ErrorState(
            title: "Couldn't load the browser tasks",
            message: e is ApiError ? e.message : null,
            onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
          ),
      ];
    } else {
      body = [
        if (live != null) ...[
          const SectionTitle('Lisa is on it'),
          _TaskCard(task: live, highlight: true),
          const SizedBox(height: 16),
        ],
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton.icon(
            onPressed: live != null ? null : () => NewBrowserTaskSheet.show(context, matterId: matterId),
            icon: const Icon(Icons.play_arrow_rounded, size: 20),
            label: const Text('Give Lisa a job'),
          ),
        ),
        if (live != null) ...[
          const SizedBox(height: 6),
          Text('Lisa is already working in this browser. Stop that task to start another.', style: text.meta),
        ],
        const SizedBox(height: Space.stack),
        Text(browserStopsNote, style: text.meta.copyWith(height: 1.45)),
        const SizedBox(height: 24),
        if (tasks.isEmpty)
          const EmptyState(
            icon: Icons.public,
            title: 'No browser tasks yet',
            body: 'Give Lisa a job on a court portal, an agency site or a form. You can watch her work and answer her here.',
          )
        else if (past.isNotEmpty) ...[
          const SectionTitle('Earlier'),
          Material(
            color: Theme.of(context).colorScheme.surfaceContainerLowest,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: status.border)),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                for (var i = 0; i < past.length; i++)
                  ListRow(
                    title: past[i].goal.isEmpty ? 'Browser task' : past[i].goal,
                    subtitle: [past[i].status.label, browserWhen(past[i].created)].where((s) => s.isNotEmpty).join(' · '),
                    divider: i < past.length - 1,
                    chevron: true,
                    onTap: () => context.push(AppRoutes.browserTask(past[i].id)),
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 24),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: live != null ? null : () => _forget(context, ref),
            icon: const Icon(Icons.logout_rounded, size: 18),
            label: const Text('Sign this browser out of every site'),
          ),
        ),
      ];
    }

    return RefreshIndicator.adaptive(
      onRefresh: withRefreshHaptic(refresh),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
        children: [...header, ...body],
      ),
    );
  }

  Future<void> _forget(BuildContext context, WidgetRef ref) async {
    final go = await showAdaptiveConfirm(
      context,
      title: 'Sign this browser out?',
      body: matterId != null ? "This closes the ${terms.matter}'s browser and erases its saved session. Every site it was signed in to will ask the team to sign in again." : 'This closes your browser and erases its saved session. Every site you were signed in to there will ask you to sign in again.',
      confirmLabel: 'Sign out of every site',
      destructive: true,
      fallback: () => showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: const Text('Sign this browser out?'),
          content: Text(
            matterId != null
                ? "This closes the ${terms.matter}'s browser and erases its saved session. Every site it was signed in to will ask the team to sign in again."
                : 'This closes your browser and erases its saved session. Every site you were signed in to there will ask you to sign in again.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.of(dialog).pop(true), child: const Text('Sign out of every site')),
          ],
        ),
      ),
    );
    if (go != true || !context.mounted) return;
    try {
      await ref.read(browserApiProvider).forget(matterId: matterId);
      if (context.mounted) {
        AppToast.show(
          context,
          matterId != null ? "This ${terms.matter}'s browser was cleared. It is signed out of every site." : 'Your browser was cleared. You are signed out of every site there.',
          tone: ToastTone.success,
        );
      }
    } on ApiError catch (e) {
      if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    }
  }
}

/// A task as a card: its status, the job, and (when Lisa is waiting) what for.
class _TaskCard extends StatelessWidget {
  const _TaskCard({required this.task, this.highlight = false, this.matterName});

  final BrowserTask task;
  final bool highlight;
  final String? matterName;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final waiting = task.status == BrowserTaskStatus.waiting;
    return Material(
      color: waiting ? status.judgmentSoft : Theme.of(context).colorScheme.surfaceContainerLowest,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: waiting ? status.judgment.withValues(alpha: 0.4) : status.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.push(AppRoutes.browserTask(task.id)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Pill(label: task.status.label, tone: browserStatusTone(task.status), icon: browserStatusIcon(task.status)),
                      const SizedBox(height: 8),
                      if (matterName != null) Text(matterName!, style: text.meta.weight(500), maxLines: 1, overflow: TextOverflow.ellipsis),
                      Text(task.goal, style: text.body, maxLines: 3, overflow: TextOverflow.ellipsis),
                      if (waiting && task.ask != null && task.ask!.message.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text(task.ask!.message, style: text.meta.copyWith(color: status.judgment), maxLines: 3, overflow: TextOverflow.ellipsis),
                      ],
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
    );
  }
}

/// Tasks Lisa is on in the lawyer's matters (the Browser page only).
class MatterBrowsersAtWork extends ConsumerWidget {
  const MatterBrowsersAtWork({super.key, required this.matterNames});

  final Map<String, String> matterNames;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final records = ref.watch(liveListProvider(matterBrowsersAtWorkQuery)).value ?? const [];
    final tasks = [for (final r in records) BrowserTask.fromRecord(r)].where((t) => t.status.isLive).toList();
    if (tasks.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SectionTitle('In your ${terms.matters}'),
          for (final t in tasks)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _TaskCard(task: t, matterName: matterNames[t.matter] ?? terms.Matter),
            ),
        ],
      ),
    );
  }
}

/// "Give Lisa a job": what to do and, optionally, where to start.
class NewBrowserTaskSheet extends ConsumerStatefulWidget {
  const NewBrowserTaskSheet({super.key, this.matterId});

  final String? matterId;

  static Future<void> show(BuildContext context, {String? matterId}) async {
    final id = await AppSheet.show<String>(context, title: 'Give Lisa a job', useRootNavigator: true, child: NewBrowserTaskSheet(matterId: matterId));
    if (id != null && id.isNotEmpty && context.mounted) unawaited(context.push(AppRoutes.browserTask(id)));
  }

  @override
  ConsumerState<NewBrowserTaskSheet> createState() => _NewBrowserTaskSheetState();
}

class _NewBrowserTaskSheetState extends ConsumerState<NewBrowserTaskSheet> {
  final _goal = TextEditingController();
  final _url = TextEditingController();
  var _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _goal.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _goal.dispose();
    _url.dispose();
    super.dispose();
  }

  bool get _ready => _goal.text.trim().length >= 8 && !_busy;

  Future<void> _start() async {
    if (!_ready) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final id = await ref.read(browserApiProvider).start(goal: _goal.text, url: _url.text, matterId: widget.matterId);
      if (mounted) Navigator.of(context).pop(id);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Lisa could not start. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        TextField(
          controller: _goal,
          minLines: 3,
          maxLines: 6,
          maxLength: 4000,
          autofocus: true,
          enabled: !_busy,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(
            labelText: 'What should Lisa do?',
            alignLabelWithHint: true,
            hintText: widget.matterId != null
                ? 'Look up the hearing date for this ticket on the county court portal and note what to bring.'
                : 'Compare the filing fees on these two court sites.',
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _url,
          enabled: !_busy,
          keyboardType: TextInputType.url,
          autocorrect: false,
          textInputAction: TextInputAction.done,
          onSubmitted: (_) => _start(),
          decoration: const InputDecoration(labelText: 'Start at (optional)', hintText: 'iapps.courts.state.ny.us'),
        ),
        if (_error != null) ...[
          const SizedBox(height: Space.x3),
          Semantics(liveRegion: true, child: Text(_error!, style: text.body.copyWith(color: status.blocked))),
        ],
        const SizedBox(height: 16),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton.icon(
            onPressed: _ready ? _start : null,
            icon: _busy
                ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.play_arrow_rounded, size: 20),
            label: const Text('Start'),
          ),
        ),
        if (_goal.text.trim().isNotEmpty && _goal.text.trim().length < 8) ...[
          const SizedBox(height: 6),
          Text('Say a little more about the job.', style: text.meta),
        ],
      ],
    );
  }
}
