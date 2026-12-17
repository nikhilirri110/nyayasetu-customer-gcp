import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matter_tabs/court_tab.dart' show matterAllDatesQuery;
import '../matter_tabs/tab_kit.dart';
import '../matters/matter_controller.dart' show matterFilter;
import '../matters/matter_ui.dart' show calendarToday;
import '../today/today_common.dart';
import '../today/today_data.dart' show todayClockProvider;
import 'journey_logic.dart';

/// Every event on a matter's journey (dismissed ones too; the view hides them).
LiveQuery matterEventsQuery(String id) => LiveQuery('matter_events', filter: matterFilter(id), sort: 'date', perPage: 500, all: true);

/// The journey's events, or an empty list where the site has none yet (an older
/// server without the collection answers 404: the tab stays quiet).
typedef JourneyData = ({List<MatterEvent> events, List<Deadline> dates, bool loading, Object? error});

final journeyDataProvider = Provider.autoDispose.family<JourneyData, String>((ref, id) {
  final ev = ref.watch(liveListProvider(matterEventsQuery(id)));
  final dl = ref.watch(liveListProvider(matterAllDatesQuery(id)));
  final err = ev.error;
  final quiet = err is ApiError && (err.isNotFound || err.status == 400);
  return (
    events: [for (final r in ev.value ?? const []) MatterEvent.fromRecord(r)],
    dates: [for (final r in dl.value ?? const []) Deadline.fromRecord(r)],
    loading: ev.value == null && !ev.hasError,
    error: quiet ? null : err,
  );
});

String _id(String id) => Uri.encodeComponent(id);

/// `POST /api/os/matters/:id/events`: a manual event.
Future<void> addMatterEvent(OsApi api, String matterId, Map<String, Object?> body) => api.post<Object?>('/matters/${_id(matterId)}/events', body);

/// `POST /api/os/matters/:id/events/:eid`: confirm, dismiss or edit.
Future<void> matterEventAction(OsApi api, String matterId, String eventId, String action, [Map<String, Object?> extra = const {}]) =>
    api.post<Object?>('/matters/${_id(matterId)}/events/${_id(eventId)}', {'action': action, ...extra});

/// Journey: the life of the case in order, the next date on top, Lisa's
/// guesses marked until the advocate confirms or dismisses them (spec section 5).
class JourneyTab extends ConsumerStatefulWidget {
  const JourneyTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<JourneyTab> createState() => _JourneyTabState();
}

class _JourneyTabState extends ConsumerState<JourneyTab> {
  final _busy = <String>{};

  Future<void> _act(MatterEvent e, String action, String done) async {
    if (_busy.contains(e.id)) return;
    setState(() => _busy.add(e.id));
    try {
      await matterEventAction(ref.read(osApiProvider), widget.matterId, e.id, action);
      if (mounted) AppToast.show(context, done, tone: ToastTone.success);
    } catch (err) {
      if (mounted) showFailure(context, err, 'Not changed. Try again.');
    } finally {
      if (mounted) setState(() => _busy.remove(e.id));
    }
  }

  Future<void> _edit({MatterEvent? event, MatterEventKind? kind}) => EventSheet.show(context, matterId: widget.matterId, event: event, kind: kind);

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final now = ref.watch(todayClockProvider)();
    final today = calendarToday(now);
    final data = ref.watch(journeyDataProvider(widget.matterId));
    final view = buildJourney(events: data.events, deadlines: data.dates, today: today);
    final toUpdate = [
      for (final d in data.dates)
        if (d.kind == DeadlineKind.hearing && d.status == DeadlineStatus.open && d.outcome.isEmpty && d.dueDay != null && d.dueDay!.compareTo(today) <= 0 && d.dueDay!.toLocal().isAfter(today.toLocal().subtract(const Duration(days: 15)))) d,
    ];

    Widget row(MatterEvent e, {required bool last}) => _EventRow(
      event: e,
      last: last,
      busy: _busy.contains(e.id),
      onConfirm: () => _act(e, 'confirm', 'Confirmed'),
      onDismiss: () => _act(e, 'dismiss', 'Dismissed'),
      onEdit: () => _edit(event: e),
    );

    return TabList(
      waitFor: matterEventsQuery(widget.matterId),
      children: [
        const SizedBox(height: 8),
        TabPanel(
          key: const Key('journey-next'),
          tone: view.next == null ? Tone.judgment : Tone.primary,
          child: Row(
            children: [
              Icon(Icons.event_outlined, color: view.next == null ? status.judgment : Theme.of(context).colorScheme.primary),
              const SizedBox(width: 12),
              Expanded(child: Text(nextLine(view.next), style: text.title.copyWith(fontSize: 17))),
              if (view.next == null)
                TextButton(key: const Key('journey-add-next'), onPressed: () => _edit(kind: MatterEventKind.nextDate), child: const Text('Add')),
            ],
          ),
        ),
        for (final h in toUpdate) ...[
          const SizedBox(height: Space.x3),
          TabPanel(
            tone: Tone.judgment,
            child: Row(
              children: [
                Expanded(child: Text('Hearing on ${dayMonth(h.dueDay!)}: what happened?', style: text.body.weight(500))),
                TextButton(
                  key: Key('journey-update-${h.id}'),
                  onPressed: () => context.push(AppRoutes.hearingUpdate(widget.matterId, hearing: h.id)),
                  child: const Text('Add update'),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: Space.stack),
        Row(
          children: [
            Expanded(
              child: Text(
                view.suggestions == 0 ? '' : (view.suggestions == 1 ? '1 suggestion to check' : '${view.suggestions} suggestions to check'),
                style: text.meta.copyWith(color: status.judgment),
              ),
            ),
            OutlinedButton.icon(key: const Key('journey-add'), style: compactButton(), onPressed: () => _edit(), icon: const Icon(Icons.add, size: 18), label: const Text('Add event')),
          ],
        ),
        if (data.error != null)
          FailedLine(error: data.error!, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll())
        else if (data.loading)
          const SectionSkeleton(rows: 3)
        else if (view.upcoming.isEmpty && view.past.isEmpty)
          const Padding(padding: EdgeInsets.only(top: 16), child: QuietLine('Nothing on the journey yet. Hearings, filings and notes appear here as they happen.'))
        else ...[
          if (view.upcoming.isNotEmpty)
            TodaySection(
              title: 'Coming up',
              topGap: 16,
              child: Column(children: [for (var i = 0; i < view.upcoming.length; i++) row(view.upcoming[i], last: i == view.upcoming.length - 1)]),
            ),
          if (view.past.isNotEmpty)
            TodaySection(
              title: 'So far',
              topGap: 16,
              child: Column(children: [for (var i = 0; i < view.past.length; i++) row(view.past[i], last: i == view.past.length - 1)]),
            ),
        ],
      ],
    );
  }
}

class _EventRow extends StatelessWidget {
  const _EventRow({required this.event, required this.last, required this.busy, required this.onConfirm, required this.onDismiss, required this.onEdit});

  final MatterEvent event;
  final bool last;
  final bool busy;
  final VoidCallback onConfirm;
  final VoidCallback onDismiss;
  final VoidCallback onEdit;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final e = event;
    final dot = e.suggested ? status.judgment : (e.kind == MatterEventKind.judgment || e.kind == MatterEventKind.closed ? status.ok : Theme.of(context).colorScheme.primary);
    final detail = eventDetailLine(e);
    final title = e.title.trim().isEmpty ? e.kind.label : dedash(e.title);
    return IntrinsicHeight(
      key: Key('journey-event-${e.id}'),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 56,
            child: Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(e.day == null ? '' : dayMonth(e.day!), style: text.body.weight(600).copyWith(fontSize: 14)),
                  Text(e.day == null ? '' : '${e.day!.year}', style: text.meta.copyWith(fontSize: 12)),
                ],
              ),
            ),
          ),
          SizedBox(
            width: 20,
            child: Column(
              children: [
                const SizedBox(height: 16),
                Container(width: 10, height: 10, decoration: BoxDecoration(shape: BoxShape.circle, color: e.suggested ? Colors.transparent : dot, border: Border.all(color: dot, width: 2))),
                if (!last) Expanded(child: Container(width: 2, color: status.border)),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: InkWell(
              onTap: e.suggested ? null : onEdit,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      children: [
                        Pill(label: e.kind.label, tone: e.kind == MatterEventKind.hearingOutcome || e.kind == MatterEventKind.hearingListed ? Tone.primary : Tone.muted),
                        if (e.suggested) const Pill(label: 'Suggestion', tone: Tone.judgment),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(title, style: text.body.weight(500)),
                    if (detail.isNotEmpty) Text(detail, maxLines: 3, overflow: TextOverflow.ellipsis, style: text.meta.copyWith(fontSize: 13)),
                    if (e.source != MatterEventSource.unknown) Text('From ${e.source == MatterEventSource.lawyer ? 'you or your team' : e.source.label}', style: text.meta.copyWith(fontSize: 12)),
                    if (e.suggested) ...[
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        children: [
                          FilledButton.tonal(
                            key: Key('journey-confirm-${e.id}'),
                            style: FilledButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                            onPressed: busy ? null : onConfirm,
                            child: const Text('Confirm'),
                          ),
                          TextButton(
                            key: Key('journey-dismiss-${e.id}'),
                            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                            onPressed: busy ? null : onDismiss,
                            child: const Text('Dismiss'),
                          ),
                        ],
                      ),
                    ],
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

/// Adds an event to the journey by hand, or edits one (history is kept on the server).
class EventSheet extends ConsumerStatefulWidget {
  const EventSheet({super.key, required this.matterId, this.event, this.kind});

  final String matterId;
  final MatterEvent? event;
  final MatterEventKind? kind;

  static Future<void> show(BuildContext context, {required String matterId, MatterEvent? event, MatterEventKind? kind}) =>
      AppSheet.show<void>(context, title: event == null ? 'Add to the journey' : 'Edit event', useRootNavigator: true, child: EventSheet(matterId: matterId, event: event, kind: kind));

  @override
  ConsumerState<EventSheet> createState() => _EventSheetState();
}

class _EventSheetState extends ConsumerState<EventSheet> {
  late MatterEventKind _kind = widget.event?.kind ?? widget.kind ?? MatterEventKind.hearingListed;
  late CalendarDay? _day = widget.event?.day;
  late final _title = TextEditingController(text: widget.event?.title ?? '');
  late final _detail = TextEditingController(text: widget.event?.detail ?? '');
  late final _hall = TextEditingController(text: widget.event?.courtHall ?? '');
  late final _item = TextEditingController(text: widget.event?.itemNo ?? '');
  var _busy = false;

  @override
  void dispose() {
    for (final c in [_title, _detail, _hall, _item]) {
      c.dispose();
    }
    super.dispose();
  }

  bool get _court => _kind == MatterEventKind.hearingListed || _kind == MatterEventKind.nextDate || _kind == MatterEventKind.hearingOutcome;

  Future<void> _pick() async {
    final now = ref.read(todayClockProvider)();
    final init = _day?.toLocal() ?? now;
    final d = await showAdaptiveDate(context, initialDate: init, firstDate: DateTime(1990), lastDate: DateTime(now.year + 5));
    if (d != null) setState(() => _day = CalendarDay(d.year, d.month, d.day));
  }

  Future<void> _save() async {
    final day = _day;
    if (day == null || _busy) return;
    setState(() => _busy = true);
    final body = <String, Object?>{
      'date': day.iso,
      'kind': _kind.wire,
      'title': _title.text.trim().isEmpty ? _kind.label : _title.text.trim(),
      'detail': _detail.text.trim(),
      'data': {
        if (_court && _hall.text.trim().isNotEmpty) 'court_hall': _hall.text.trim(),
        if (_court && _item.text.trim().isNotEmpty) 'item_no': _item.text.trim(),
      },
    };
    try {
      final api = ref.read(osApiProvider);
      final e = widget.event;
      if (e == null) {
        await addMatterEvent(api, widget.matterId, body);
      } else {
        // An edit changes the date, words and details; the server keeps the kind (its schema refuses one).
        await matterEventAction(api, widget.matterId, e.id, 'edit', {...body}..remove('kind'));
      }
      if (!mounted) return;
      Navigator.of(context).pop();
      AppToast.show(context, 'Saved to the journey', tone: ToastTone.success);
    } catch (err) {
      if (mounted) showFailure(context, err, 'Not saved. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final kinds = {...MatterEventKind.addable, _kind}.toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DropdownButtonFormField<MatterEventKind>(
          key: const Key('event-kind'),
          initialValue: _kind,
          decoration: const InputDecoration(labelText: 'What'),
          items: [for (final k in kinds) DropdownMenuItem(value: k, child: Text(k.label))],
          // The kind of a recorded event stays (as on the web): an edit changes its date and words.
          onChanged: widget.event != null ? null : (k) => setState(() => _kind = k ?? _kind),
        ),
        const SizedBox(height: Space.x3),
        OutlinedButton.icon(
          key: const Key('event-date'),
          style: compactButton(),
          onPressed: _pick,
          icon: const Icon(Icons.event_outlined, size: 18),
          label: Text(_day == null ? 'Pick the date' : dayMonthYear(_day!)),
        ),
        const SizedBox(height: Space.x3),
        TextField(key: const Key('event-title'), controller: _title, maxLength: 200, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(labelText: 'Title', counterText: '')),
        const SizedBox(height: 8),
        TextField(
          key: const Key('event-detail'),
          controller: _detail,
          maxLength: 2000,
          minLines: 1,
          maxLines: 4,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(labelText: 'One line of detail', counterText: ''),
        ),
        if (_court) ...[
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(child: TextField(key: const Key('event-hall'), controller: _hall, decoration: const InputDecoration(labelText: 'Court hall'))),
              const SizedBox(width: 10),
              Expanded(child: TextField(key: const Key('event-item'), controller: _item, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Item'))),
            ],
          ),
        ],
        if (widget.event != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Earlier versions are kept.', style: text.meta)),
        const SizedBox(height: 16),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(key: const Key('event-save'), onPressed: _day == null || _busy ? null : _save, child: const Text('Save')),
        ),
      ],
    );
  }
}
