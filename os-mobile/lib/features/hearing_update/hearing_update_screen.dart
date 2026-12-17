import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/pb/live.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/section_title.dart';
import '../../ui/toast.dart';
import '../causelist/causelist_data.dart' show istDayOf;
import '../journey/journey_logic.dart';
import '../matter_tabs/tab_kit.dart' show compactButton, failureText;
import '../matters/matter_controller.dart' show matterFilter, sendObjective;
import '../matters/shell_matters.dart';
import '../notes/note_editor.dart';
import '../today/today_common.dart' show SectionSkeleton;
import '../today/today_data.dart' show todayClockProvider;
import 'hearing_update_logic.dart';

/// Hearings over the last few days up to [today] (and the one a link names).
LiveQuery recentHearingsQuery({String? matterId, required CalendarDay today}) {
  final from = _shiftDay(today, -3);
  final range = 'kind = "hearing" && due >= "${from.iso} 00:00:00.000Z" && due <= "${today.iso} 23:59:59.999Z"';
  return LiveQuery('deadlines', filter: matterId == null ? '$range && status = "open"' : matterFilter(matterId, range), sort: 'due', perPage: 100);
}

CalendarDay _shiftDay(CalendarDay d, int days) {
  final t = DateTime.utc(d.year, d.month, d.day).add(Duration(days: days));
  return CalendarDay(t.year, t.month, t.day);
}

/// `POST /api/os/matters/:id/hearing-update`.
Future<Map<String, dynamic>> sendHearingUpdate(OsApi api, HearingUpdateDraft d) async {
  final p = d.payload();
  final r = await api.upload<Map<String, dynamic>?>('/matters/${Uri.encodeComponent(d.matterId)}/hearing-update', files: p.files, fields: p.fields, lists: p.lists);
  return r ?? const {};
}

/// What happened today (spec section 6), opened by the evening push: one
/// hearing at a time, swipe to the next. Outcome chips, the next date, what
/// happened (rich, with photos, files and dictation) and ideas for the case.
/// Without a matter: every hearing today still waiting for its update.
class HearingUpdateScreen extends ConsumerWidget {
  const HearingUpdateScreen({super.key, this.matterId, this.hearing});

  final String? matterId;
  final String? hearing;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final now = ref.watch(todayClockProvider)();
    final today = istDayOf(now);
    final q = recentHearingsQuery(matterId: matterId, today: today);
    final v = ref.watch(liveListProvider(q));
    final linked = (hearing ?? '').isEmpty ? null : ref.watch(liveRecordProvider(LiveRecordQuery('deadlines', hearing!))).value;
    final rows = [for (final r in v.value ?? const []) Deadline.fromRecord(r)];
    if (linked != null && !rows.any((d) => d.id == linked.id)) rows.add(Deadline.fromRecord(linked));
    // On the whole day: only today's. On one matter: the last few days too.
    final pool = matterId == null ? [for (final d in rows) if (d.dueDay == today || d.id == hearing) d] : rows;
    final list = hearingsToUpdate(pool, first: hearing);
    Widget body;
    if (v.value == null && !v.hasError) {
      body = const Padding(padding: EdgeInsets.all(16), child: SectionSkeleton(rows: 4));
    } else if (list.isEmpty && matterId == null) {
      body = const EmptyState(icon: Icons.task_alt_rounded, title: 'All hearings are updated', body: 'Nothing from today is waiting for an update.');
    } else {
      body = _Pages(
        matterId: matterId,
        hearings: list,
        today: today,
      );
    }
    return DetailScreen(
      title: 'What happened today',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [const ConnectivityBanner(), Expanded(child: body)]),
    );
  }
}

class _Pages extends StatefulWidget {
  const _Pages({required this.matterId, required this.hearings, required this.today});

  final String? matterId;
  final List<Deadline> hearings;
  final CalendarDay today;

  @override
  State<_Pages> createState() => _PagesState();
}

class _PagesState extends State<_Pages> {
  final _pager = PageController();
  var _page = 0;

  /// Hearings saved here: they stay until the screen closes, marked saved.
  final _saved = <String>{};

  @override
  void dispose() {
    _pager.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final entries = widget.hearings.isEmpty ? [null] : widget.hearings;
    final total = entries.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (total > 1)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: Row(
              children: [
                Text('Hearing ${_page + 1} of $total', key: const Key('hearing-count'), style: text.meta),
                const Spacer(),
                Text('Swipe for the next', style: text.meta.copyWith(fontSize: 12.5)),
              ],
            ),
          ),
        Expanded(
          child: PageView.builder(
            controller: _pager,
            itemCount: total,
            onPageChanged: (i) => setState(() => _page = i),
            itemBuilder: (context, i) {
              final h = entries[i];
              final matterId = h?.matter.isNotEmpty == true ? h!.matter : (widget.matterId ?? '');
              return HearingUpdateForm(
                key: ValueKey(h?.id ?? 'free'),
                matterId: matterId,
                hearing: h,
                today: widget.today,
                saved: h != null && _saved.contains(h.id),
                onSaved: (disposed) {
                  if (h != null) setState(() => _saved.add(h.id));
                  if (disposed) {
                    context.push(AppRoutes.matter(matterId, tab: 'closing'));
                  } else if (i + 1 < total) {
                    unawaited(_pager.nextPage(duration: const Duration(milliseconds: 280), curve: Curves.easeOut));
                  } else {
                    Navigator.of(context).maybePop();
                  }
                },
              );
            },
          ),
        ),
      ],
    );
  }
}

/// One hearing's update.
class HearingUpdateForm extends ConsumerStatefulWidget {
  const HearingUpdateForm({super.key, required this.matterId, required this.hearing, required this.today, required this.onSaved, this.saved = false});

  final String matterId;
  final Deadline? hearing;
  final CalendarDay today;
  final bool saved;

  /// Called after a save, with whether the case was disposed of.
  final void Function(bool disposed) onSaved;

  @override
  ConsumerState<HearingUpdateForm> createState() => _HearingUpdateFormState();
}

class _HearingUpdateFormState extends ConsumerState<HearingUpdateForm> with AutomaticKeepAliveClientMixin {
  late final HearingUpdateDraft _d = HearingUpdateDraft(
    matterId: widget.matterId,
    hearingId: widget.hearing?.id ?? '',
    heldOn: widget.hearing?.dueDay ?? widget.today,
  );
  final _noteDraft = NoteDraft();
  final _ideaDraft = NoteDraft();
  final _hall = TextEditingController();
  final _item = TextEditingController();
  var _busy = false;
  var _tried = false;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _hall.text = widget.hearing?.courtHall ?? '';
    _item.text = '';
  }

  @override
  void dispose() {
    _noteDraft.dispose();
    _ideaDraft.dispose();
    _hall.dispose();
    _item.dispose();
    super.dispose();
  }

  void _collect() {
    _d.note = _noteDraft.markdown;
    _d.idea = _ideaDraft.markdown;
    _d.courtHall = _hall.text;
    _d.itemNo = _item.text;
    _d.noteFiles
      ..clear()
      ..addAll(_noteDraft.newFiles);
    _d.ideaFiles
      ..clear()
      ..addAll(_ideaDraft.newFiles);
    _d.audio
      ..clear()
      ..addAll(_noteDraft.audio)
      ..addAll(_ideaDraft.audio);
  }

  Future<void> _pickNext() async {
    final now = ref.read(todayClockProvider)();
    final first = DateTime(_d.heldOn.year, _d.heldOn.month, _d.heldOn.day).add(const Duration(days: 1));
    final init = _d.nextDate?.toLocal() ?? first;
    final picked = await showAdaptiveDate(context, initialDate: init.isBefore(first) ? first : init, firstDate: first, lastDate: DateTime(now.year + 3));
    if (picked != null) {
      setState(() {
        _d.nextDate = CalendarDay(picked.year, picked.month, picked.day);
        _d.nextNotGiven = false;
      });
    }
  }

  Future<void> _pickHeld() async {
    final now = ref.read(todayClockProvider)();
    final picked = await showAdaptiveDate(context, initialDate: _d.heldOn.toLocal(), firstDate: DateTime(now.year - 1), lastDate: now);
    if (picked != null) setState(() => _d.heldOn = CalendarDay(picked.year, picked.month, picked.day));
  }

  Future<void> _save() async {
    _collect();
    setState(() => _tried = true);
    if (!_d.valid || _busy || widget.matterId.isEmpty) return;
    setState(() => _busy = true);
    try {
      await sendHearingUpdate(ref.read(osApiProvider), _d);
      if (!mounted) return;
      AppToast.show(
        context,
        _d.disposed ? 'Saved. Now record the result.' : 'Saved to the journey. Lisa reads your notes and proposes next steps for approval.',
        tone: ToastTone.success,
      );
      widget.onSaved(_d.disposed);
    } on ApiError catch (e) {
      if (mounted) AppToast.show(context, e.isNotFound ? 'The hearing update is not on your site yet. Try again later.' : failureText(e), tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _research() async {
    final idea = _ideaDraft.markdown.trim();
    if (idea.isEmpty) {
      AppToast.show(context, 'Write your ideas first.', tone: ToastTone.error);
      return;
    }
    try {
      await sendObjective(ref, widget.matterId, 'Research these ideas for the case from my hearing notes:\n\n$idea');
      if (mounted) AppToast.show(context, 'Lisa will plan the research. Approve her plan to start.', tone: ToastTone.success);
    } catch (e) {
      if (mounted) AppToast.show(context, failureText(e), tone: ToastTone.error);
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final h = widget.hearing;
    final matter = ref.watch(shellMattersProvider).all[widget.matterId];
    final bottom = MediaQuery.paddingOf(context).bottom;
    final problem = _tried ? _d.problem : null;
    final where = [
      if (h != null && h.court.isNotEmpty) h.court,
      if (h != null && h.courtHall.isNotEmpty) RegExp(r'^\d+$').hasMatch(h.courtHall) ? 'Court Hall ${h.courtHall}' : h.courtHall,
      if (h != null && h.itemNo.isNotEmpty) 'item ${h.itemNo}',
    ].join(', ');
    return ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
      children: [
        Text(matter?.name ?? (h == null ? 'Hearing' : dedash(h.title)), style: text.title.copyWith(fontSize: 20)),
        if (h != null && matter != null) Text(dedash(h.title), style: text.meta),
        if (where.isNotEmpty) Text(where, style: text.meta),
        if (widget.saved || (h?.outcome.isNotEmpty ?? false))
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(widget.saved ? 'Saved. You can add more and save again.' : 'Already recorded: ${outcomeLabels(h!.outcome)}', style: text.meta.copyWith(color: status.ok)),
          ),
        const SizedBox(height: 8),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            key: const Key('hu-held'),
            style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
            onPressed: _pickHeld,
            icon: const Icon(Icons.event_outlined, size: 18),
            label: Text('Heard on ${dayMonthYear(_d.heldOn)}'),
          ),
        ),
        const SizedBox(height: 8),
        const SectionTitle('What happened'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final o in HearingOutcome.values)
              FilterChip(
                key: Key('hu-outcome-${o.wire}'),
                label: Text(o.label),
                selected: _d.outcomes.contains(o),
                onSelected: (on) => setState(() => on ? _d.outcomes.add(o) : _d.outcomes.remove(o)),
              ),
          ],
        ),
        if (!_d.disposed) ...[
          const SizedBox(height: 20),
          const SectionTitle('Next date'),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              key: const Key('hu-next'),
              style: compactButton(),
              onPressed: _pickNext,
              icon: const Icon(Icons.event_available_outlined, size: 18),
              label: Text(_d.nextDate == null ? 'Pick the next date' : dayMonthYear(_d.nextDate!)),
            ),
          ),
          CheckboxListTile(
            key: const Key('hu-not-given'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _d.nextNotGiven,
            title: const Text('Not given yet'),
            onChanged: (v) => setState(() {
              _d.nextNotGiven = v ?? false;
              if (_d.nextNotGiven) _d.nextDate = null;
            }),
          ),
          if (_d.nextDate != null)
            Row(
              children: [
                Expanded(child: TextField(key: const Key('hu-hall'), controller: _hall, decoration: const InputDecoration(labelText: 'Court hall, if known'))),
                const SizedBox(width: 10),
                Expanded(child: TextField(key: const Key('hu-item'), controller: _item, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Item, if known'))),
              ],
            ),
        ] else
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text('Disposed of: after saving you record the result, the remedies and the follow-ups.', style: text.meta),
          ),
        const SizedBox(height: 20),
        const SectionTitle('Notes'),
        NoteEditor(draft: _noteDraft, hint: 'What happened: the bench, what was argued, directions, who does what. Dictate in Telugu, Hindi or English.', keepAudio: true),
        const SizedBox(height: 20),
        const SectionTitle('Ideas for the case'),
        NoteEditor(draft: _ideaDraft, hint: 'Law to use, evidence to collect, arguments', keepAudio: true, minHeight: 90),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            key: const Key('hu-research'),
            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
            onPressed: _research,
            icon: const Icon(Icons.travel_explore_outlined, size: 18),
            label: const Text('Ask Lisa to research this'),
          ),
        ),
        if (problem != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(problem, key: const Key('hu-problem'), style: text.body.copyWith(color: status.blocked))),
        const SizedBox(height: 16),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            key: const Key('hu-save'),
            onPressed: _busy ? null : _save,
            child: _busy ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Save'),
          ),
        ),
      ],
    );
  }
}
