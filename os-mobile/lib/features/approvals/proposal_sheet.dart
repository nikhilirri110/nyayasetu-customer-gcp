import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/decision_bar.dart';
import '../../ui/error_state.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matters/shell_matters.dart';
import 'approvals_data.dart';

/// A proposed update, opened from the queue: what Lisa suggests, from where and
/// why, with the quotes behind it. A lawyer may correct the title, date or
/// owner before approving (`POST /proposals/:id` with `edits`). Nothing changes
/// until they approve.
class ProposalSheet extends ConsumerWidget {
  const ProposalSheet({super.key, required this.id});

  final String id;

  /// Opens the sheet; once a decision is recorded it closes and says so here.
  static Future<void> show(BuildContext context, String id) async {
    final done = await AppSheet.show<String>(context, useRootNavigator: true, child: ProposalSheet(id: id));
    if (done != null && context.mounted) AppToast.show(context, done, tone: ToastTone.success);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(liveRecordProvider(LiveRecordQuery('proposals', id)));
    final record = v.value;
    if (record == null) {
      if (v.hasError) {
        final e = v.error;
        return e is ApiError && e.isForbidden
            ? const ErrorState.noAccess()
            : e is ApiError && e.isNotFound
            ? const ErrorState.removed()
            : ErrorState(title: "Couldn't open this update", message: e is ApiError ? e.message : null);
      }
      return const Padding(
        padding: EdgeInsets.all(16),
        child: Column(mainAxisSize: MainAxisSize.min, children: [Skeleton(height: 20), SizedBox(height: Space.stack), Skeleton(height: 60)]),
      );
    }
    final p = Proposal.fromRecord(record);
    return _ProposalBody(key: ValueKey(p.id), proposal: p);
  }
}

class _ProposalBody extends ConsumerStatefulWidget {
  const _ProposalBody({super.key, required this.proposal});

  final Proposal proposal;

  @override
  ConsumerState<_ProposalBody> createState() => _ProposalBodyState();
}

class _ProposalBodyState extends ConsumerState<_ProposalBody> {
  late final _title = TextEditingController(text: '${widget.proposal.payload['title'] ?? ''}');
  late DateTime? _due = proposalDue(widget.proposal)?.value;
  late String _assignee = '${widget.proposal.payload['assignee'] ?? ''}';
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  Proposal get p => widget.proposal;

  Future<void> _pickDue() async {
    final dateOnly = proposalDue(p)?.dateOnly ?? proposalDateOnly(p);
    final start = _due ?? DateTime.now();
    final first = DateTime(start.year - 5);
    final last = DateTime(start.year + 10);
    if (dateOnly) {
      final day = await showAdaptiveDate(context, initialDate: start, firstDate: first, lastDate: last);
      if (day == null || !mounted) return;
      setState(() => _due = DateTime(day.year, day.month, day.day));
      return;
    }
    // iOS: one native picker for the day and the time; elsewhere the day,
    // then the time (keeping the old time if that second step is dismissed).
    final due = await showAdaptiveDateTime(
      context,
      initial: start,
      firstDate: first,
      lastDate: last,
      fallback: () async {
        final day = await showDatePicker(context: context, initialDate: start, firstDate: first, lastDate: last);
        if (day == null || !mounted) return null;
        final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(start));
        final t = time ?? TimeOfDay.fromDateTime(start);
        return DateTime(day.year, day.month, day.day, t.hour, t.minute);
      },
    );
    if (due == null || !mounted) return;
    setState(() => _due = due);
  }

  Future<void> _decide(bool approve) async {
    setState(() => _error = null);
    final edits = approve ? proposalEdits(p, title: _title.text, due: _due, assignee: _assignee) : const <String, String>{};
    await decideProposal(ref.read(osApiProvider), p.id, approve: approve, edits: edits);
    if (!mounted) return;
    Navigator.of(context).pop(approve ? 'Approved. Applied and recorded in the audit trail.' : 'Declined');
  }

  void _failed(Object e) {
    if (!mounted) return;
    setState(() => _error = e is ApiError ? e.message : 'Could not save. Try again.');
    // Someone else may have decided it: show what is true now.
    ref.invalidate(liveRecordProvider(LiveRecordQuery('proposals', p.id)));
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final shell = ref.watch(shellMattersProvider);
    final role = ref.watch(meProvider)?.role;
    final pending = p.status == ProposalStatus.pending;
    final isDate = proposalIsDate(p);
    final isTask = proposalIsTask(p);
    final editable = pending && (isDate || isTask);
    final blocked = pending ? proposalBlockedReason(p, role) : null;
    final needsDate = isDate && _due == null;
    final meta = proposalStatusMeta(p.status);
    final matter = p.matter.isEmpty ? null : shell.all[p.matter];
    final kicker = [proposalSourceLabel(p.sourceKind), if (matter != null) matter.name, agoAt(p.created)].join(' · ');
    final judgment = ToneColors.of(context, Tone.judgment).foreground;

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(kicker, style: text.meta.copyWith(fontSize: 12.5)),
        if (!pending || (p.confidence > 0 && p.confidence < 0.6)) ...[
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            children: [
              if (!pending) Pill(label: meta.label, tone: meta.tone),
              if (pending && p.confidence > 0 && p.confidence < 0.6) const Pill(label: 'Check carefully', tone: Tone.judgment),
            ],
          ),
        ],
        const SizedBox(height: 8),
        Text(dedash(p.title), style: text.title),
        if (p.rationale.isNotEmpty) ...[const SizedBox(height: 6), Text(dedash(p.rationale), style: text.meta.copyWith(fontSize: 14))],
        for (final e in p.evidence.where((e) => e.quote.isNotEmpty)) ...[
          const SizedBox(height: Space.x3),
          Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            decoration: BoxDecoration(color: status.muted, borderRadius: BorderRadius.circular(8)),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ExcludeSemantics(child: Icon(Icons.format_quote_rounded, size: 16, color: status.mutedFg)),
                const SizedBox(width: 8),
                Expanded(child: SelectableText(e.quote, style: text.body.copyWith(fontSize: 14, height: 1.5))),
              ],
            ),
          ),
        ],
        if (editable) ...[
          const SizedBox(height: 16),
          TextField(
            controller: _title,
            decoration: const InputDecoration(labelText: 'Title'),
            inputFormatters: [LengthLimitingTextInputFormatter(500)],
            textCapitalization: TextCapitalization.sentences,
          ),
          const SizedBox(height: 8),
          _DueField(label: isTask ? 'Due' : 'Date', due: _due, dateOnly: proposalDue(p)?.dateOnly ?? proposalDateOnly(p), onTap: _pickDue),
          if (isTask) ...[
            const SizedBox(height: 8),
            _OwnerField(matterId: p.matter, value: _assignee, onChanged: (v) => setState(() => _assignee = v)),
          ],
        ],
        if (p.status == ProposalStatus.failed && p.error.isNotEmpty) ...[
          const SizedBox(height: Space.x3),
          Text(dedash(p.error), style: text.meta.copyWith(color: status.blocked)),
        ],
        if (!pending && p.decidedAt != null) ...[const SizedBox(height: Space.x3), Text('${meta.label} ${agoAt(p.decidedAt)}', style: text.meta)],
        if (_error != null) ...[
          const SizedBox(height: Space.stack),
          Semantics(
            liveRegion: true,
            child: Text(_error!, style: text.body.copyWith(color: status.blocked)),
          ),
        ],
        if (pending) ...[
          const SizedBox(height: Space.stack),
          // Inside the sheet the bar's own safe-area padding is already applied.
          DecisionBar(
            message: blocked != null
                ? Text(blocked, style: text.meta.copyWith(color: judgment))
                : needsDate
                ? Text('Set the date to approve.', style: text.meta)
                : null,
            actions: [
              DecisionAction(
                label: 'Approve',
                kind: DecisionKind.primary,
                enabled: blocked == null && !needsDate,
                onPressed: () => _decide(true),
                onError: _failed,
              ),
              DecisionAction(
                label: 'Decline',
                kind: DecisionKind.secondary,
                enabled: blocked == null,
                onPressed: () => _decide(false),
                onError: _failed,
              ),
            ],
          ),
        ],
      ],
    );
  }
}

class _DueField extends StatelessWidget {
  const _DueField({required this.label, required this.due, required this.dateOnly, required this.onTap});

  final String label;
  final DateTime? due;
  final bool dateOnly;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final d = due;
    final value = d == null
        ? 'Not set'
        : dateOnly
        ? calendarDayLabel(CalendarDay(d.year, d.month, d.day))
        : '${calendarDayLabel(CalendarDay(d.year, d.month, d.day))}, ${clockTime(d)}';
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: InputDecorator(
        decoration: InputDecoration(labelText: label, suffixIcon: const Icon(Icons.calendar_today_outlined, size: 18)),
        child: Text(value, style: AppText.of(context).body),
      ),
    );
  }
}

/// The task's owner, picked from the matter's team (walled people left out).
class _OwnerField extends ConsumerWidget {
  const _OwnerField({required this.matterId, required this.value, required this.onChanged});

  final String matterId;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final people = ref.watch(approvalsPeopleProvider);
    final record = matterId.isEmpty
        ? null
        : ref.watch(liveRecordProvider(LiveRecordQuery('matters', matterId, fields: 'id,team,walled_users'))).value;
    final team = record == null ? const <String>[] : record.getListValue<String>('team');
    final walled = record == null ? const <String>{} : record.getListValue<String>('walled_users').toSet();
    final options = [
      for (final id in team)
        if (!walled.contains(id) && people[id] != null) people[id]!,
    ];
    final known = value.isEmpty || options.any((u) => u.id == value);
    return DropdownButtonFormField<String>(
      initialValue: known ? value : '',
      decoration: const InputDecoration(labelText: 'Owner'),
      isExpanded: true,
      items: [
        const DropdownMenuItem(value: '', child: Text('No owner yet')),
        for (final u in options)
          DropdownMenuItem(
            value: u.id,
            child: Text(u.name, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: (v) => onChanged(v ?? ''),
    );
  }
}
