import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/spacing.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import 'today_common.dart';
import 'today_data.dart';

/// How many of the person's own tasks, and of the ones they delegated, show.
const int kTasksShown = 8;
const int kDelegatedShown = 6;

String _failure(Object e) => e is ApiError ? e.message : 'Try again.';

/// The person's open tasks, with a checkbox on each, and the ones they gave to
/// others. Checking a task off removes it at once; if the server refuses, it
/// comes back with the reason.
class TasksSection extends ConsumerWidget {
  const TasksSection({super.key, required this.part, required this.today, required this.onRetry});

  final Part<TasksPart> part;
  final CalendarDay today;
  final VoidCallback onRetry;

  Future<void> _complete(BuildContext context, WidgetRef ref, Task t) async {
    HapticFeedback.selectionClick();
    try {
      final ran = await ref.read(checkedOffTasksProvider.notifier).complete(t.id, () async {
        await ref.read(osApiProvider).patch<Object?>('/tasks/${t.id}', {'status': 'done'});
      });
      // A second tap on the same box did nothing, so it says nothing.
      if (ran && context.mounted) AppToast.show(context, 'Task done', tone: ToastTone.success);
    } catch (e) {
      // The row is back; say why.
      if (context.mounted) AppToast.show(context, 'Not changed. ${_failure(e)}', tone: ToastTone.error);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final count = part.loading || part.failed ? null : part.data.mine.length;
    return TodaySection(
      title: 'Tasks',
      count: count,
      action: TextButton.icon(
        onPressed: () => AddTaskSheet.show(context),
        style: trailingTextButton(),
        icon: const Icon(Icons.add_rounded, size: 18),
        label: Text('Add task', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
      ),
      child: PartBody<TasksPart>(
        part: part,
        onRetry: onRetry,
        builder: (tasks) {
          if (tasks.mine.isEmpty && tasks.delegated.isEmpty) return const SizedBox.shrink();
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (tasks.mine.isNotEmpty)
                TodayCard(indent: 52, children: [for (final v in tasks.mine.take(kTasksShown)) TaskRow(view: v, today: today, own: true, onCheck: () => _complete(context, ref, v.task))]),
              if (tasks.delegated.isNotEmpty) ...[
                Padding(
                  padding: const EdgeInsets.only(top: 16, bottom: 6),
                  child: Semantics(header: true, child: Text('Delegated by you', style: text.meta.copyWith(fontSize: 13).weight(500))),
                ),
                TodayCard(children: [for (final v in tasks.delegated.take(kDelegatedShown)) TaskRow(view: v, today: today, own: false)]),
              ],
            ],
          );
        },
      ),
    );
  }
}

class TaskRow extends StatelessWidget {
  const TaskRow({super.key, required this.view, required this.today, required this.own, this.onCheck});

  final TaskView view;
  final CalendarDay today;
  final bool own;
  final VoidCallback? onCheck;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final t = view.task;
    final day = t.dueDay;
    final overdue = day != null && day.compareTo(today) < 0;
    final dueText = day == null ? null : (overdue ? 'Overdue' : (day == today ? 'Today' : '${monthAbbrev(day)} ${day.day}'));
    final under = [if (view.matterName.isNotEmpty) view.matterName].join(' · ');
    // At accessibility sizes the due date goes under the title, which keeps the row's width.
    final large = isLargeText(context);
    final due = dueText == null
        ? null
        : Text(dueText, style: text.meta.copyWith(fontSize: 12.5, color: overdue ? status.blocked : null).weight(overdue ? 600 : 400));
    final body = Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        if (own)
          Semantics(
            button: true,
            checked: false,
            label: 'Mark "${t.title}" done',
            excludeSemantics: true,
            child: InkResponse(
              onTap: onCheck,
              radius: 24,
              child: SizedBox(
                width: kMinTouchTarget,
                height: kMinTouchTarget,
                child: Center(
                  child: Container(
                    width: 22,
                    height: 22,
                    decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: status.mutedFg, width: 1.5)),
                  ),
                ),
              ),
            ),
          )
        else
          const Padding(padding: EdgeInsets.only(left: 6, right: 6), child: Icon(Icons.subdirectory_arrow_right_rounded, size: 20)),
        const SizedBox(width: 4),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(t.title, style: text.body, maxLines: large ? 5 : 3, overflow: TextOverflow.ellipsis),
                if (under.isNotEmpty) Text(under, style: text.meta.copyWith(fontSize: 12.5), maxLines: large ? 2 : 1, overflow: TextOverflow.ellipsis),
                if (!own && t.assignee.isNotEmpty) _Assignee(id: t.assignee),
                if (large && due != null) due,
              ],
            ),
          ),
        ),
        if (!large && due != null) ...[
          const SizedBox(width: 8),
          due,
          const SizedBox(width: 12),
        ] else
          const SizedBox(width: 12),
      ],
    );
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 56),
      child: Padding(padding: const EdgeInsets.only(left: 4), child: body),
    );
  }
}

/// Who a delegated task was given to, when the firm directory has them.
class _Assignee extends ConsumerWidget {
  const _Assignee({required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = ref.watch(todayPeopleProvider.select((m) => m[id]));
    if (name == null) return const SizedBox.shrink();
    return Text('For $name', style: AppText.of(context).meta.copyWith(fontSize: 12.5));
  }
}

/// The sheet that adds a task for the person themselves: what, and optionally
/// the day. (The server assigns it to them.)
class AddTaskSheet extends ConsumerStatefulWidget {
  const AddTaskSheet({super.key});

  static Future<void> show(BuildContext context) =>
      AppSheet.show<void>(context, title: 'Add a task', useRootNavigator: true, child: const AddTaskSheet());

  @override
  ConsumerState<AddTaskSheet> createState() => _AddTaskSheetState();
}

class _AddTaskSheetState extends ConsumerState<AddTaskSheet> {
  final _title = TextEditingController();
  CalendarDay? _due;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  bool get _valid => _title.text.trim().length >= 2;

  Future<void> _pickDay() async {
    final now = ref.read(todayClockProvider)();
    final first = DateTime(now.year, now.month, now.day);
    final picked = await showAdaptiveDate(
      context,
      initialDate: _due?.toLocal() ?? first,
      firstDate: first.subtract(const Duration(days: 365)),
      lastDate: first.add(const Duration(days: 365 * 5)),
      useRootNavigator: true,
    );
    if (picked != null && mounted) setState(() => _due = CalendarDay(picked.year, picked.month, picked.day));
  }

  Future<void> _add() async {
    if (!_valid || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(osApiProvider).post<Object?>('/tasks', {'title': _title.text.trim(), 'due': _due?.iso ?? ''});
      if (!mounted) return;
      Navigator.of(context).pop();
      AppToast.show(context, 'Task added', tone: ToastTone.success);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = _failure(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _title,
          autofocus: true,
          textCapitalization: TextCapitalization.sentences,
          textInputAction: TextInputAction.done,
          maxLength: 500,
          maxLengthEnforcement: MaxLengthEnforcement.enforced,
          buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
          onChanged: (_) => setState(() => _error = null),
          onSubmitted: (_) => _add(),
          decoration: const InputDecoration(labelText: 'What needs doing'),
        ),
        const SizedBox(height: Space.stack),
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: _busy ? null : _pickDay,
                style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(kMinTouchTarget), alignment: Alignment.centerLeft),
                icon: const Icon(Icons.event_outlined, size: 18),
                label: Text(_due == null ? 'No due date' : 'Due ${shortDay(_due!)}'),
              ),
            ),
            if (_due != null) ...[
              const SizedBox(width: Space.x2),
              IconButton(
                style: trailingIconButton(),
                tooltip: 'Clear the date',
                onPressed: _busy ? null : () => setState(() => _due = null),
                icon: const Icon(Icons.close_rounded),
              ),
            ],
          ],
        ),
        if (_error != null) ...[
          const SizedBox(height: Space.x3),
          Semantics(liveRegion: true, child: Text(_error!, style: text.meta.copyWith(color: status.blocked, fontSize: 14))),
        ],
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _valid && !_busy ? _add : null,
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(kDecisionButtonHeight)),
          child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Add task'),
        ),
      ],
    );
  }
}
