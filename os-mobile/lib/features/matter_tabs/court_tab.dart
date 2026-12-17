import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/status_dot.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../causelist/case_numbers.dart';
import '../matters/matter_controller.dart';
import '../matters/matter_ui.dart' show calendarToday, countOf;
import '../today/today_common.dart';
import '../today/today_data.dart' show Part, todayClockProvider;
import '../voice/dictation.dart';
import 'matter_tab_data.dart';
import 'tab_kit.dart';

/// Every date on the matter, open or not, earliest first.
LiveQuery matterAllDatesQuery(String id) => LiveQuery('deadlines', filter: matterFilter(id), sort: 'due', perPage: 200);

LiveQuery matterHearingNotesQuery(String id) => LiveQuery('hearing_notes', filter: matterFilter(id), sort: '-held_on', perPage: 50);

final _datesProvider = Provider.autoDispose.family<Part<List<Deadline>>, String>((ref, id) {
  final v = ref.watch(liveListProvider(matterAllDatesQuery(id)));
  if (v.value case final rows?) return Part([for (final r in rows) Deadline.fromRecord(r)]);
  return Part(const <Deadline>[], loading: !v.hasError, error: v.error);
});

/// A hearing note with the court's directions Lisa took from it.
typedef NoteView = ({HearingNote note, List<String> directions});

final _notesProvider = Provider.autoDispose.family<List<NoteView>, String>((ref, id) {
  final rows = ref.watch(liveListProvider(matterHearingNotesQuery(id))).value ?? const <RecordModel>[];
  return [
    for (final r in rows)
      (
        note: HearingNote.fromRecord(r),
        directions: [
          for (final d in (Fields.fromJson(r.data['extracted']).data['directions'] as List?) ?? const [])
            if (Fields.fromJson(d).str('text').isNotEmpty) Fields.fromJson(d).str('text'),
        ],
      ),
  ];
});

const _kindLabel = {
  DeadlineKind.hearing: 'Hearing',
  DeadlineKind.filing: 'Filing',
  DeadlineKind.signing: 'Signing',
  DeadlineKind.closing: 'Closing',
  DeadlineKind.internal: 'Internal',
  DeadlineKind.regulatory: 'Regulatory',
  DeadlineKind.contractual: 'Contractual',
  DeadlineKind.condition: 'Condition',
};

/// A date Lisa found that no lawyer has checked yet.
bool isUnconfirmed(Deadline d) => d.origin != DeadlineOrigin.manual && d.verifiedBy.isEmpty;

/// "Oct 21, 2026" for a day, "Oct 21, 2026 · 10:30 AM" with a time.
String whenLine(Deadline d) {
  final day = d.dueDay;
  if (day == null) return 'No date';
  final date = '${shortDay(day)}, ${day.year}';
  return d.allDay || d.due == null ? date : '$date · ${clockTime(d.due!)}';
}

/// Court: the matter's hearings and dates (confirm what Lisa found, have her
/// prepare a hearing bundle, mark a date done) and hearing notes that become
/// proposed updates. The web's Court tab, without the parts that live on their
/// own screens (tasks, proposals, calendar).
class CourtTab extends ConsumerStatefulWidget {
  const CourtTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<CourtTab> createState() => _CourtTabState();
}

class _CourtTabState extends ConsumerState<CourtTab> {
  var _showPast = false;
  final _working = <String>{};

  OsApi get _api => ref.read(osApiProvider);

  Future<void> _run(String id, Future<void> Function() action) async {
    if (_working.contains(id)) return;
    setState(() => _working.add(id));
    try {
      await action();
    } catch (e) {
      if (mounted) showFailure(context, e, 'Not changed. Try again.');
    } finally {
      if (mounted) setState(() => _working.remove(id));
    }
  }

  Future<void> _patch(Deadline d, String action, String done) => _run(d.id, () async {
    await _api.patch<Object?>('/deadlines/${Uri.encodeComponent(d.id)}', {'action': action});
    if (mounted) AppToast.show(context, done, tone: ToastTone.success);
  });

  Future<void> _prepare(Deadline d) => _run(d.id, () async {
    await _api.post<Object?>('/matters/${Uri.encodeComponent(widget.matterId)}/hearing-prep', {'hearing': d.id});
    if (mounted) AppToast.show(context, 'Lisa is preparing the bundle. It appears in Work when ready.', tone: ToastTone.success);
  });

  Future<void> _more(Deadline d) async {
    final pick = await showAdaptiveMenu(
      context,
      title: dedash(d.title),
      actions: [
        if (isUnconfirmed(d)) const SheetAction('confirm', Icons.check_circle_outline, 'Confirm the date', symbol: 'checkmark.circle'),
        const SheetAction('met', Icons.done_all_rounded, 'Mark done', symbol: 'checkmark.circle.badge.checkmark'),
      ],
    );
    if (!mounted) return;
    switch (pick) {
      case 'confirm':
        await _patch(d, 'confirm', 'Date confirmed');
      case 'met':
        await _patch(d, 'met', 'Marked done');
    }
  }

  @override
  Widget build(BuildContext context) {
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final dates = ref.watch(_datesProvider(widget.matterId));
    final jobs = ref.watch(matterJobsProvider((widget.matterId, 'hearing_prep')));
    final features = ref.watch(firmProvider.select((f) => f?.features));
    final now = ref.watch(todayClockProvider)();
    final dayBefore = now.subtract(const Duration(days: 1));
    final today = calendarToday(now);
    final upcoming = [
      for (final d in dates.data)
        if (d.status == DeadlineStatus.open && ((d.due ?? now).isAfter(dayBefore) || (d.dueDay != null && d.dueDay!.compareTo(today) >= 0))) d,
    ];
    final past = [
      for (final d in dates.data)
        if (!upcoming.contains(d)) d,
    ].reversed.toList();
    final hearings = [
      for (final d in dates.data)
        if (d.kind == DeadlineKind.hearing) d,
    ].reversed.toList();

    Widget row(Deadline d) => _DateRow(
      deadline: d,
      job: jobs.where((j) => j.ref == d.id).firstOrNull,
      busy: _working.contains(d.id),
      onPrepare: () => _prepare(d),
      onMore: () => _more(d),
    );

    final india = ref.watch(indiaSiteProvider);
    return TabList(
      waitFor: matterAllDatesQuery(widget.matterId),
      children: [
        if (india) CourtListingSection(matter: matter),
        TodaySection(
          title: 'Hearings and dates',
          icon: Icon(Icons.gavel_outlined, size: 15, color: StatusColors.of(context).mutedFg),
          topGap: india ? 28 : 8,
          child: PartBody<List<Deadline>>(
            part: Part(upcoming, loading: dates.loading, error: dates.error),
            onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
            builder: (list) => list.isEmpty ? const QuietLine('No upcoming hearings or dates.') : TodayCard(children: [for (final d in list) row(d)]),
          ),
        ),
        if (past.isNotEmpty) ...[
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
              onPressed: () => setState(() => _showPast = !_showPast),
              child: Text('${_showPast ? 'Hide' : 'Show'} past and closed (${past.length})'),
            ),
          ),
          if (_showPast) Opacity(opacity: 0.85, child: TodayCard(children: [for (final d in past) row(d)])),
        ],
        if (features?.hearingCapture ?? false)
          TodaySection(
            title: 'Hearing notes',
            icon: Icon(Icons.edit_note_outlined, size: 16, color: StatusColors.of(context).mutedFg),
            child: _HearingNotes(matter: matter, hearings: hearings, now: now),
          ),
      ],
    );
  }
}

class _DateRow extends StatelessWidget {
  const _DateRow({required this.deadline, required this.job, required this.busy, required this.onPrepare, required this.onMore});

  final Deadline deadline;
  final LisaJob? job;
  final bool busy;
  final VoidCallback onPrepare;
  final VoidCallback onMore;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final d = deadline;
    final unconfirmed = isUnconfirmed(d);
    final open = d.status == DeadlineStatus.open;
    final hearing = d.kind == DeadlineKind.hearing;
    final j = job;
    final when = [
      whenLine(d),
      if (d.court.isNotEmpty) d.court,
      if (d.courtHall.isNotEmpty) RegExp(r'^\d+$').hasMatch(d.courtHall) ? 'Court hall ${d.courtHall}' : d.courtHall,
      if (d.itemNo.isNotEmpty) 'Item ${d.itemNo}',
      if (unconfirmed && d.dueText.isNotEmpty) '“${d.dueText}”',
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 4, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    Pill(label: _kindLabel[d.kind] ?? 'Date', tone: hearing ? Tone.primary : (d.kind == DeadlineKind.filing ? Tone.judgment : Tone.muted)),
                    if (unconfirmed) const Pill(label: 'Unconfirmed', tone: Tone.judgment),
                    if (d.origin == DeadlineOrigin.causelist) const Pill(label: 'Cause list', tone: Tone.ok),
                    if (!open)
                      Pill(
                        label: d.status.wire.isEmpty ? 'Closed' : '${d.status.wire[0].toUpperCase()}${d.status.wire.substring(1)}',
                        tone: d.status == DeadlineStatus.met ? Tone.ok : Tone.muted,
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(dedash(d.title), style: text.body.weight(500)),
                const SizedBox(height: 2),
                Text(when, style: text.meta.copyWith(fontSize: 13)),
                if (d.bench.isNotEmpty) Text('Before ${d.bench.join(', ')}', style: text.meta.copyWith(fontSize: 13)),
                if (j != null && j.working) ...[
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      const StatusDot(tone: Tone.run, pulse: true, size: 7),
                      const SizedBox(width: 6),
                      Text('Lisa is preparing the bundle', style: text.meta.copyWith(fontSize: 13, color: status.run)),
                    ],
                  ),
                ],
                if (j != null && j.status == 'done' && j.workProduct.isEmpty) ...[
                  const SizedBox(height: 4),
                  Text('Lisa finished, but no bundle came of it. Prepare it again.', style: text.meta.copyWith(fontSize: 13)),
                ],
                if (j != null && j.status == 'done' && j.workProduct.isNotEmpty)
                  TextButton.icon(
                    style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
                    onPressed: () => context.push(AppRoutes.workProduct(j.workProduct)),
                    icon: const Icon(Icons.inventory_2_outlined, size: 16),
                    label: const Text('Bundle ready'),
                  ),
                if (j != null && j.status == 'failed') ...[
                  const SizedBox(height: 4),
                  Text(j.error.isEmpty ? 'The bundle could not be prepared.' : dedash(j.error), style: text.meta.copyWith(fontSize: 13, color: status.blocked)),
                ],
                // As the web: only a bundle being prepared holds the button back.
                if (open && hearing && !(j?.working ?? false)) ...[
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    style: compactButton(),
                    onPressed: busy ? null : onPrepare,
                    icon: const Icon(Icons.inventory_2_outlined, size: 18),
                    label: Text(switch (j?.status) {
                      'failed' => 'Try the bundle again',
                      'done' => 'Prepare the bundle again',
                      _ => 'Prepare hearing bundle',
                    }),
                  ),
                ],
              ],
            ),
          ),
          if (open)
            IconButton(
              tooltip: 'More for ${dedash(d.title)}',
              onPressed: busy ? null : onMore,
              icon: busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.more_horiz),
            ),
        ],
      ),
    );
  }
}

/// The note composer and the notes so far. Lisa reads each note and proposes
/// the dates and tasks she finds; nothing changes until someone approves.
class _HearingNotes extends ConsumerStatefulWidget {
  const _HearingNotes({required this.matter, required this.hearings, required this.now});

  final Matter matter;
  final List<Deadline> hearings;
  final DateTime now;

  @override
  ConsumerState<_HearingNotes> createState() => _HearingNotesState();
}

class _HearingNotesState extends ConsumerState<_HearingNotes> {
  final _text = TextEditingController();
  final _focus = FocusNode();
  late CalendarDay _held = calendarToday(widget.now);
  String _hearing = '';
  var _busy = false;

  /// `dictated` once any of the note came from dictation (the web's Court tab sends the same).
  String _origin = 'typed';

  @override
  void dispose() {
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _pickDay() async {
    final picked = await showAdaptiveDate(
      context,
      initialDate: DateTime(_held.year, _held.month, _held.day),
      firstDate: DateTime(2000),
      lastDate: DateTime(widget.now.year + 2),
    );
    if (picked != null) setState(() => _held = CalendarDay(picked.year, picked.month, picked.day));
  }

  Future<void> _save() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await ref.read(osApiProvider).post<Object?>('/matters/${Uri.encodeComponent(widget.matter.id)}/hearing-notes', {
        'text': _text.text.trim(),
        'held_on': _held.iso,
        'hearing': _hearing,
        'origin': _origin,
      });
      if (!mounted) return;
      _text.clear();
      setState(() {
        _hearing = '';
        _origin = 'typed';
      });
      AppToast.show(context, 'Saved. Lisa is reading your notes. Dates and tasks she finds appear as proposed updates.', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e, 'Not saved. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final notes = ref.watch(_notesProvider(widget.matter.id));
    final archived = widget.matter.status == MatterStatus.archived;
    final ok = _text.text.trim().length >= 10 && !_busy;
    final hearingIds = {for (final h in widget.hearings) h.id};
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (archived)
          QuietLine('This ${terms.matter} is archived. Restore it to add hearing notes.')
        else
          TabPanel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: _text,
                  focusNode: _focus,
                  minLines: 4,
                  maxLines: 10,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: const InputDecoration(
                    hintText: 'What happened: the outcome, the next date, the court’s directions, who does what.',
                    hintMaxLines: 3,
                  ),
                  onChanged: (_) => setState(() {}),
                ),
                const SizedBox(height: 2),
                Row(
                  children: [
                    DictateButton(
                      controller: _text,
                      enabled: !_busy,
                      onText: (_) => setState(() => _origin = 'dictated'),
                    ),
                    Expanded(child: Text('Dictate the note, or type it.', style: text.meta.copyWith(fontSize: 12.5))),
                  ],
                ),
                DictationNotice(controller: _text),
                const SizedBox(height: Space.x3),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    OutlinedButton.icon(
                      style: compactButton(),
                      onPressed: _pickDay,
                      icon: const Icon(Icons.event_outlined, size: 18),
                      label: Text('Held ${shortDay(_held)}'),
                    ),
                  ],
                ),
                if (widget.hearings.isNotEmpty)
                  DropdownButton<String>(
                    value: hearingIds.contains(_hearing) ? _hearing : '',
                    isExpanded: true,
                    itemHeight: null,
                    underline: const SizedBox.shrink(),
                    items: [
                      const DropdownMenuItem(
                        value: '',
                        child: Text('Not linked to a listed hearing', overflow: TextOverflow.ellipsis),
                      ),
                      for (final h in widget.hearings)
                        DropdownMenuItem(
                          value: h.id,
                          child: Text('${h.dueDay == null ? '' : '${shortDay(h.dueDay!)}: '}${dedash(h.title)}', overflow: TextOverflow.ellipsis),
                        ),
                    ],
                    onChanged: (v) => setState(() => _hearing = v ?? ''),
                  ),
                const SizedBox(height: Space.stack),
                SizedBox(
                  height: kDecisionButtonHeight,
                  child: FilledButton(
                    onPressed: ok ? _save : null,
                    child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Save and extract'),
                  ),
                ),
              ],
            ),
          ),
        for (final v in notes) ...[
          const SizedBox(height: Space.x3),
          TabPanel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(
                      v.note.heldDay == null ? shortDateAt(v.note.created) : '${shortDay(v.note.heldDay!)}, ${v.note.heldDay!.year}',
                      style: text.meta.copyWith(fontSize: 12.5),
                    ),
                    switch (v.note.status) {
                      HearingNoteStatus.extracting => Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const StatusDot(tone: Tone.run, pulse: true, size: 7),
                          const SizedBox(width: 4),
                          Text('Lisa is reading', style: text.meta.copyWith(fontSize: 12.5, color: status.run)),
                        ],
                      ),
                      HearingNoteStatus.extracted => Text(
                        countOf(v.note.extracted?.proposals ?? 0, 'proposed update'),
                        style: text.meta.copyWith(fontSize: 12.5),
                      ),
                      HearingNoteStatus.failed => Text(
                        v.note.error.isEmpty ? 'Could not read' : dedash(v.note.error),
                        style: text.meta.copyWith(fontSize: 12.5, color: status.blocked),
                      ),
                      _ => const SizedBox.shrink(),
                    },
                  ],
                ),
                if ((v.note.extracted?.outcome ?? '').isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(dedash(v.note.extracted!.outcome), style: text.body.copyWith(height: 1.45)),
                ],
                for (final d in v.directions)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('·  ', style: text.meta),
                        Expanded(child: Text(dedash(d), style: text.meta.copyWith(fontSize: 13.5))),
                      ],
                    ),
                  ),
                Theme(
                  data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                  child: ExpansionTile(
                    tilePadding: EdgeInsets.zero,
                    childrenPadding: const EdgeInsets.only(bottom: 8),
                    expandedCrossAxisAlignment: CrossAxisAlignment.start,
                    title: Text('Your notes', style: text.meta.copyWith(fontSize: 13)),
                    children: [Text(v.note.text, style: text.body.copyWith(fontSize: 14, height: 1.45))],
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}
