import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/pb/live.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../acks/ack_sheet.dart';
import '../../app/theme/spacing.dart';
import '../journey/journey_logic.dart' show dayMonthYear;
import '../matter_tabs/court_tab.dart' show matterAllDatesQuery;
import '../matter_tabs/tab_kit.dart';
import '../matters/matter_controller.dart' show matterRecordQuery, sendObjective;
import '../today/today_common.dart';
import '../today/today_data.dart' show todayClockProvider;
import 'closing_logic.dart';

String _id(String id) => Uri.encodeComponent(id);

/// What the server works out from the recorded result (`GET
/// /matters/:id/outcome`): each remedy with its safe and outer dates and the
/// deadline that tracks it, and the follow-ups that fit. [stamp] changes when
/// the result or the copy dates change, so it is read again. Quiet (empty) on
/// a site without it yet.
typedef ClosingServer = ({List<Remedy> remedies, List<FollowupKind> followups});
typedef ClosingKey = ({String matter, String stamp});

final closingServerProvider = FutureProvider.autoDispose.family<ClosingServer, ClosingKey>((ref, k) async {
  try {
    final r = await ref.read(osApiProvider).get<Map<String, dynamic>?>('/matters/${_id(k.matter)}/outcome');
    return (
      remedies: [for (final x in (r?['remedies'] as List?) ?? const []) Remedy.fromJson(x)],
      followups: [
        for (final f in (r?['followups'] as List?) ?? const [])
          if (FollowupKind.fromWire(f is Map ? f['kind'] : f) case final k when k != FollowupKind.unknown) k,
      ],
    );
  } on ApiError {
    return (remedies: const <Remedy>[], followups: const <FollowupKind>[]);
  }
});

/// The structured result and what follows it (spec section 8): record the
/// result, track the certified copy, remedies with their safe and outer dates
/// (each confirmed by the advocate), the client's instruction (no appeal needs
/// an acknowledgement), and follow-ups after a win.
class ClosingSection extends ConsumerStatefulWidget {
  const ClosingSection({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<ClosingSection> createState() => _ClosingSectionState();
}

class _ClosingSectionState extends ConsumerState<ClosingSection> {
  String _busy = '';
  ClientDecision? _decision;
  final _instructionNote = TextEditingController();

  @override
  void dispose() {
    _instructionNote.dispose();
    super.dispose();
  }

  OsApi get _api => ref.read(osApiProvider);

  Future<void> _run(String key, Future<void> Function() action, {String? done}) async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = key);
    try {
      await action();
      if (mounted && done != null) AppToast.show(context, done, tone: ToastTone.success);
    } on ApiError catch (e) {
      if (mounted) AppToast.show(context, e.isNotFound ? 'This is not on your site yet. Try again later.' : failureText(e), tone: ToastTone.error);
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _record(MatterOutcome current) async {
    final body = await AppSheet.show<Map<String, Object?>>(context, title: 'Record the result', useRootNavigator: true, child: _OutcomeForm(current: current, today: ref.read(todayClockProvider)()));
    if (body == null) return;
    await _run('outcome', () async {
      await _api.post<Object?>('/matters/${_id(widget.matterId)}/outcome', body);
    }, done: 'Result recorded');
  }

  Future<void> _copyDate(String field, CertifiedCopy copy) async {
    final now = ref.read(todayClockProvider)();
    final picked = await showAdaptiveDate(context, initialDate: now, firstDate: DateTime(now.year - 3), lastDate: DateTime(now.year + 1));
    if (picked == null) return;
    final day = CalendarDay(picked.year, picked.month, picked.day);
    await _run('copy', () async {
      await _api.post<Object?>('/matters/${_id(widget.matterId)}/certified-copy', {
        if (copy.appliedOn != null) 'applied_on': copy.appliedOn!.iso,
        if (copy.readyOn != null) 'ready_on': copy.readyOn!.iso,
        if (copy.receivedOn != null) 'received_on': copy.receivedOn!.iso,
        field: day.iso,
      });
    }, done: 'Saved. Lisa works out the outer dates again.');
  }

  Future<void> _confirm(Remedy r) => _run('confirm-${r.deadline}', () async {
    await _api.post<Object?>('/matters/${_id(widget.matterId)}/deadlines/${_id(r.deadline)}', {'action': 'confirm'});
  }, done: 'Date confirmed');

  /// `POST /client-instruction`. "Do not appeal" first answers 428 with the
  /// acknowledgement to show (the server's payload: the remedies as they are
  /// now); the advocate gives it, then the call is made again with its id.
  Future<void> _instruct() async {
    final decision = _decision;
    if (decision == null) return;
    final path = '/matters/${_id(widget.matterId)}/client-instruction';
    final body = {'decision': decision.wire, 'note': _instructionNote.text.trim()};
    Map<String, dynamic>? asked;
    var saved = false;
    await _run('instruction', () async {
      try {
        await _api.post<Object?>(path, body);
        saved = true;
      } on ApiError catch (e) {
        asked = ackAsked(e);
        if (asked == null) rethrow;
      }
    });
    if (saved && mounted) AppToast.show(context, 'Client instruction recorded', tone: ToastTone.success);
    final payload = asked;
    if (payload == null || !mounted) return;
    final ack = await requestAck(context, ref, kind: AckKind.noAppeal, matter: widget.matterId, payload: payload);
    if (ack == null) return;
    await _run('instruction', () async {
      await _api.post<Object?>(path, {...body, 'ack': ack});
    }, done: 'Recorded. The appeal reminders stop.');
  }

  Future<void> _followup(FollowupKind kind, String action) => _run('fu-${kind.wire}', () async {
    await _api.post<Object?>('/matters/${_id(widget.matterId)}/followups', {'kind': kind.wire, 'action': action});
  }, done: action == 'open' ? 'Set up. Lisa reminds you.' : 'Updated');

  Future<void> _draftAdvice(String matterName) => _run('advice', () async {
    await sendObjective(ref, widget.matterId, 'Draft a short note to the client on the options after the decision in $matterName: the remedies, their deadlines and what each would involve. Do not send it; I will review it first.');
  }, done: 'Lisa will draft the note for your approval.');

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final record = ref.watch(liveRecordProvider(matterRecordQuery(widget.matterId))).value;
    if (record == null) return const SizedBox.shrink();
    final closing = MatterClosing.fromRecord(record);
    final o = closing.outcome;
    final dates = ref.watch(liveListProvider(matterAllDatesQuery(widget.matterId))).value ?? const <RecordModel>[];
    final stamp = '${record.data['outcome']}|${record.data['certified_copy']}';
    final server = ref.watch(closingServerProvider((matter: widget.matterId, stamp: stamp))).value;
    final remedies = mergeRemedies(server?.remedies ?? const [], remediesFromDates(dates));
    final matterName = record.getStringValue('name');
    final any = _busy.isNotEmpty;

    return TodaySection(
      title: 'Result and what follows',
      icon: Icon(Icons.gavel_rounded, size: 15, color: status.mutedFg),
      topGap: 8,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TabPanel(
            key: const Key('closing-result'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (!o.recorded) ...[
                  Text('When the court decides the case, record the result here. Lisa then lists what can be done next.', style: text.body.copyWith(height: 1.45)),
                ] else ...[
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      if (o.result != CaseResult.unknown) Pill(label: o.result.label, tone: o.result == CaseResult.won ? Tone.ok : (o.result == CaseResult.lost ? Tone.blocked : Tone.judgment)),
                      if (o.disposal != Disposal.unknown) Pill(label: o.disposal.label),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    [if (o.decidedOn != null) 'Decided ${dayMonthYear(o.decidedOn!)}', if (o.court.isNotEmpty) o.court, if (o.bench.isNotEmpty) o.bench, if (o.ourSide != OurSide.unknown) 'for the ${o.ourSide.label.toLowerCase()}'].join(', '),
                    style: text.meta,
                  ),
                  if (o.summary.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(o.summary, style: text.body)),
                ],
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  key: const Key('closing-record'),
                  style: compactButton(),
                  onPressed: any ? null : () => _record(o),
                  icon: const Icon(Icons.edit_outlined, size: 18),
                  label: Text(o.recorded ? 'Change the result' : 'Record the result'),
                ),
              ],
            ),
          ),
          if (o.recorded) ...[
            const SizedBox(height: Space.stack),
            TabPanel(
              key: const Key('closing-copy'),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  CapsLabel('Certified copy', color: status.mutedFg),
                  const SizedBox(height: 6),
                  for (final (field, label, value) in [
                    ('applied_on', 'Applied on', closing.copy.appliedOn),
                    ('ready_on', 'Ready on', closing.copy.readyOn),
                    ('received_on', 'Received on', closing.copy.receivedOn),
                  ])
                    Row(
                      children: [
                        Expanded(child: Text('$label: ${value == null ? 'not yet' : dayMonthYear(value)}', style: text.body)),
                        TextButton(key: Key('closing-$field'), onPressed: any ? null : () => _copyDate(field, closing.copy), child: Text(value == null ? 'Add' : 'Change')),
                      ],
                    ),
                  Text('The time the copy takes is excluded when Lisa works out the outer dates.', style: text.meta.copyWith(fontSize: 12.5)),
                ],
              ),
            ),
          ],
          if (o.result.offersRemedies || remedies.isNotEmpty) ...[
            const SizedBox(height: Space.stack),
            CapsLabel('Remedies and their dates', color: status.mutedFg),
            const SizedBox(height: 6),
            if (remedies.isEmpty) const QuietLine('Lisa lists the remedies once the result is recorded.'),
            for (final r in remedies) ...[
              _RemedyCard(remedy: r, busy: _busy == 'confirm-${r.deadline}', onConfirm: r.deadline.isEmpty || any ? null : () => _confirm(r)),
              const SizedBox(height: 8),
            ],
            if (o.result.offersRemedies) ...[
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  key: const Key('closing-advice'),
                  style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                  onPressed: any ? null : () => _draftAdvice(matterName),
                  icon: const Icon(Icons.mail_outline_rounded, size: 18),
                  label: const Text('Ask Lisa to draft the client advice'),
                ),
              ),
              const SizedBox(height: 4),
              TabPanel(
                key: const Key('closing-instruction'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    CapsLabel("The client's instruction", color: status.mutedFg),
                    if (closing.instruction.decision != ClientDecision.unknown)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(
                          '${closing.instruction.decision.label}${closing.instruction.on == null ? '' : ', ${dayMonthYear(closing.instruction.on!)}'}${closing.instruction.note.isEmpty ? '' : '. ${closing.instruction.note}'}',
                          style: text.body.weight(500),
                        ),
                      ),
                    const SizedBox(height: 8),
                    SegmentedButton<ClientDecision>(
                      key: const Key('closing-decision'),
                      emptySelectionAllowed: true,
                      segments: [for (final d in ClientDecision.choices) ButtonSegment(value: d, label: Text(d.label))],
                      selected: {?_decision},
                      onSelectionChanged: (s) => setState(() => _decision = s.firstOrNull),
                    ),
                    const SizedBox(height: 8),
                    TextField(controller: _instructionNote, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(labelText: 'What the client said (optional)')),
                    if (_decision == ClientDecision.noAppeal)
                      Padding(padding: const EdgeInsets.only(top: 6), child: Text('You will be asked to acknowledge this before the appeal reminders stop.', style: text.meta)),
                    const SizedBox(height: Space.x3),
                    SizedBox(
                      height: kDecisionButtonHeight,
                      child: FilledButton(key: const Key('closing-instruction-save'), onPressed: _decision == null || any ? null : _instruct, child: const Text('Record the instruction')),
                    ),
                  ],
                ),
              ),
            ],
          ],
          if (o.recorded) ..._followups(context, o, closing.followups, server?.followups, any),
        ],
      ),
    );
  }

  List<Widget> _followups(BuildContext context, MatterOutcome o, List<Followup> existing, List<FollowupKind>? fromServer, bool any) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final offered = fromServer ?? offeredFollowups(o);
    final byKind = {for (final f in existing) f.kind: f};
    final kinds = [...offered, for (final f in existing) if (!offered.contains(f.kind)) f.kind];
    if (kinds.isEmpty) return const [];
    return [
      const SizedBox(height: Space.stack),
      CapsLabel('Follow-ups', color: status.mutedFg),
      const SizedBox(height: 6),
      TodayCard(
        children: [
          for (final k in kinds)
            Padding(
              key: Key('followup-${k.wire}'),
              padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(k.label, style: text.body.weight(500)),
                        Text(k.detail, style: text.meta.copyWith(fontSize: 13)),
                        if (byKind[k] case final f?)
                          Text(
                            [
                              switch (f.status) { FollowupStatus.open => 'Set up', FollowupStatus.done => 'Done', FollowupStatus.dropped => 'Not needed', _ => '' },
                              if (f.status == FollowupStatus.open && f.due != null) 'due ${dayMonthYear(f.due!)}',
                            ].where((x) => x.isNotEmpty).join(', '),
                            style: text.meta.copyWith(color: f.status == FollowupStatus.open ? status.run : status.ok),
                          ),
                      ],
                    ),
                  ),
                  if (byKind[k]?.status == FollowupStatus.open) ...[
                    TextButton(onPressed: any ? null : () => _followup(k, 'done'), child: const Text('Done')),
                  ] else if (byKind[k] == null)
                    TextButton(key: Key('followup-open-${k.wire}'), onPressed: any ? null : () => _followup(k, 'open'), child: const Text('Set up')),
                ],
              ),
            ),
        ],
      ),
    ];
  }
}

class _RemedyCard extends StatelessWidget {
  const _RemedyCard({required this.remedy, required this.busy, required this.onConfirm});

  final Remedy remedy;
  final bool busy;
  final VoidCallback? onConfirm;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final l = remedyLines(remedy);
    return TabPanel(
      key: Key('remedy-${remedy.deadline.isEmpty ? remedy.name : remedy.deadline}'),
      tone: l.needsConfirm ? Tone.judgment : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.title, style: text.body.weight(600)),
          if (l.period.isNotEmpty) Text(l.period, style: text.meta),
          const SizedBox(height: 6),
          Text(l.safe, style: text.body),
          Text(l.outer, style: text.body),
          const SizedBox(height: 6),
          Row(
            children: [
              Icon(l.needsConfirm ? Icons.info_outline_rounded : Icons.verified_outlined, size: 16, color: l.needsConfirm ? status.judgment : status.ok),
              const SizedBox(width: 6),
              Expanded(child: Text(l.status, style: text.meta.copyWith(color: l.needsConfirm ? status.judgment : status.ok))),
            ],
          ),
          if (remedy.source.isNotEmpty) Text('Rule: ${remedy.source}${remedy.basis == RuleBasis.unknown ? '' : ' (${remedy.basis.label.toLowerCase()})'}', style: text.meta.copyWith(fontSize: 12.5)),
          if (l.needsConfirm && onConfirm != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: FilledButton.tonal(
                key: Key('remedy-confirm-${remedy.deadline}'),
                style: FilledButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                onPressed: busy ? null : onConfirm,
                child: const Text('Confirm'),
              ),
            ),
        ],
      ),
    );
  }
}

class _OutcomeForm extends StatefulWidget {
  const _OutcomeForm({required this.current, required this.today});

  final MatterOutcome current;
  final DateTime today;

  @override
  State<_OutcomeForm> createState() => _OutcomeFormState();
}

class _OutcomeFormState extends State<_OutcomeForm> {
  late Disposal? _disposal = widget.current.disposal == Disposal.unknown ? null : widget.current.disposal;
  late CaseResult? _result = widget.current.result == CaseResult.unknown ? null : widget.current.result;
  late OurSide _side = widget.current.ourSide;
  late CalendarDay _decided = widget.current.decidedOn ?? CalendarDay(widget.today.year, widget.today.month, widget.today.day);
  late final _court = TextEditingController(text: widget.current.court);
  late final _bench = TextEditingController(text: widget.current.bench);
  late final _summary = TextEditingController(text: widget.current.summary);

  @override
  void dispose() {
    for (final c in [_court, _bench, _summary]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ok = _disposal != null && _result != null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DropdownButtonFormField<Disposal>(
          key: const Key('outcome-disposal'),
          initialValue: _disposal,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'How it was disposed of'),
          items: [for (final d in Disposal.choices) DropdownMenuItem(value: d, child: Text(d.label))],
          onChanged: (d) => setState(() => _disposal = d),
        ),
        const SizedBox(height: Space.stack),
        Text('For the client', style: AppText.of(context).body.weight(500)),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          children: [
            for (final r in CaseResult.choices) ChoiceChip(key: Key('outcome-result-${r.wire}'), label: Text(r.label), selected: _result == r, onSelected: (_) => setState(() => _result = r)),
          ],
        ),
        const SizedBox(height: Space.stack),
        OutlinedButton.icon(
          style: compactButton(),
          onPressed: () async {
            final d = await showAdaptiveDate(context, initialDate: _decided.toLocal(), firstDate: DateTime(widget.today.year - 5), lastDate: widget.today);
            if (d != null) setState(() => _decided = CalendarDay(d.year, d.month, d.day));
          },
          icon: const Icon(Icons.event_outlined, size: 18),
          label: Text('Decided on ${dayMonthYear(_decided)}'),
        ),
        const SizedBox(height: 8),
        DropdownButtonFormField<OurSide>(
          initialValue: _side == OurSide.unknown ? null : _side,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Our side'),
          items: [for (final s in OurSide.choices) DropdownMenuItem(value: s, child: Text(s.label))],
          onChanged: (s) => setState(() => _side = s ?? OurSide.unknown),
        ),
        const SizedBox(height: 8),
        TextField(controller: _court, decoration: const InputDecoration(labelText: 'Court')),
        TextField(controller: _bench, decoration: const InputDecoration(labelText: 'Judge or bench')),
        TextField(controller: _summary, maxLines: 3, minLines: 1, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(labelText: 'Key reasons, in two lines')),
        const SizedBox(height: 16),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            key: const Key('outcome-save'),
            onPressed: ok
                ? () => Navigator.of(context).pop(outcomeBody(disposal: _disposal!, result: _result!, decidedOn: _decided, court: _court.text, bench: _bench.text, ourSide: _side, summary: _summary.text))
                : null,
            child: const Text('Save the result'),
          ),
        ),
      ],
    );
  }
}
