import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/status_dot.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../closing/closing_section.dart';
import '../matters/matter_controller.dart';
import '../today/today_common.dart';
import 'matter_tab_data.dart';
import 'matter_tab_scope.dart';
import 'tab_kit.dart';

// ---------------------------------------------------------------- data

/// One line of the closing checklist: automatic ones read the record, manual
/// ones are the lawyer's word (`lib/os/closure.ts`).
class ClosureCheck {
  const ClosureCheck({required this.key, required this.label, required this.auto, required this.ok, this.detail = ''});

  factory ClosureCheck.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return ClosureCheck(key: f.str('key'), label: f.str('label'), auto: f.boolean('auto'), ok: f.boolean('ok'), detail: f.str('detail'));
  }

  final String key;
  final String label;
  final bool auto;
  final bool ok;
  final String detail;
}

class ClosureData {
  const ClosureData({this.state, this.checks = const [], this.ready = false, this.canClose = false});

  final ClosureState? state;
  final List<ClosureCheck> checks;
  final bool ready;
  final bool canClose;
}

/// `GET /api/os/matters/:id/closure`, asked again whenever the matter changes
/// (a tick, a draft finishing, closing) or Lisa's closure draft moves.
final closureDataProvider = FutureProvider.autoDispose.family<ClosureData, String>((ref, id) async {
  ref.watch(matterProvider(id).select((m) => m.value?.updated));
  ref.watch(matterJobsProvider((id, 'closure_draft')).select((jobs) => jobs.firstOrNull?.status));
  final r = await ref.read(osApiProvider).get<Map<String, dynamic>>('/matters/${Uri.encodeComponent(id)}/closure');
  final checks = r['checks'];
  return ClosureData(
    state: r['state'] == null ? null : ClosureState.fromJson(r['state']),
    checks: [
      if (checks is List)
        for (final c in checks) ClosureCheck.fromJson(c),
    ],
    ready: r['ready'] == true,
    canClose: r['can_close'] == true,
  );
}, retry: (_, _) => null);

// ---------------------------------------------------------------- the tab

/// Closure: closing the matter with its checklist and Lisa's drafts (the
/// firm's closure workflow). Archive, export, legal hold and delete are matter
/// actions in the screen's bar (matter_actions.dart), as on the web.
class ClosureTab extends ConsumerStatefulWidget {
  const ClosureTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<ClosureTab> createState() => _ClosureTabState();
}

class _ClosureTabState extends ConsumerState<ClosureTab> {
  final _note = TextEditingController();
  var _waive = false;
  String _busy = '';

  @override
  void initState() {
    super.initState();
    // "Close matter" turns on once a waiver has its reason.
    _note.addListener(_onNote);
  }

  void _onNote() {
    if (_waive && mounted) setState(() {});
  }

  @override
  void dispose() {
    _note.removeListener(_onNote);
    _note.dispose();
    super.dispose();
  }

  OsApi get _api => ref.read(osApiProvider);
  String get _mid => Uri.encodeComponent(widget.matterId);

  Future<void> _call(String key, Future<void> Function() action, {String? done}) async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = key);
    try {
      await action();
      if (mounted && done != null) AppToast.show(context, done, tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e, 'Not changed. Try again.');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _closure(String action, {Map<String, Object?> extra = const {}, String? done}) => _call(action, () async {
    await _api.post<Object?>('/matters/$_mid/closure', {'action': action, ...extra});
    ref.invalidate(closureDataProvider(widget.matterId));
  }, done: done);

  Future<void> _close(Matter m, bool waive) async {
    final yes = await confirmSheet(
      context,
      title: 'Close ${m.name}?',
      body: waive
          ? 'The ${terms.matter} closes with the open items you are waiving, and your note is kept in the audit trail. Everything stays on the ${terms.matter} and it can be reopened.'
          : 'The ${terms.matter} closes. Everything stays on it, and it can be reopened with its full history.',
      confirmLabel: 'Close ${terms.matter}',
    );
    if (!yes) return;
    await _closure('close', extra: {'waive': waive, 'note': _note.text.trim()}, done: '${terms.Matter} closed');
  }

  Future<void> _reopen(Matter m) async {
    final yes = await confirmSheet(
      context,
      title: 'Reopen ${m.name}?',
      body: 'It goes back to the status it had, with its full history.',
      confirmLabel: 'Reopen',
    );
    if (yes) await _closure('reopen', done: '${terms.Matter} reopened');
  }

  @override
  Widget build(BuildContext context) {
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final me = ref.watch(meProvider);
    final manage = canManageMatter(me, matter);
    final archived = matter.status == MatterStatus.archived;
    final india = ref.watch(indiaSiteProvider);
    final workflow = ref.watch(firmProvider.select((f) => f?.features.closureWorkflow ?? false));
    return TabList(
      children: [
        if (india) ClosingSection(matterId: widget.matterId),
        if (!india || workflow)
        TodaySection(
          title: 'Closing the ${terms.matter}',
          topGap: india ? 28 : 8,
          icon: Icon(Icons.inventory_2_outlined, size: 15, color: StatusColors.of(context).mutedFg),
          child: archived
              ? QuietLine('Restore the ${terms.matter} from the archive before closing it.')
              : _ClosurePanel(
                  matter: matter,
                  manage: manage,
                  busy: _busy,
                  note: _note,
                  waive: _waive,
                  onWaive: (v) => setState(() => _waive = v),
                  onStart: () => _closure('start'),
                  onCheck: (key, v) => _closure(
                    'check',
                    extra: {
                      'checks': {key: v},
                    },
                  ),
                  onDraft: () => _closure('draft', extra: {'note': _note.text.trim()}, done: 'Lisa is drafting the closure report and lessons learned.'),
                  onClose: () => _close(matter, _waive),
                  onCancel: () => _closure('cancel'),
                  onReopen: () => _reopen(matter),
                ),
        ),
      ],
    );
  }
}

class _ClosurePanel extends ConsumerWidget {
  const _ClosurePanel({
    required this.matter,
    required this.manage,
    required this.busy,
    required this.note,
    required this.waive,
    required this.onWaive,
    required this.onStart,
    required this.onCheck,
    required this.onDraft,
    required this.onClose,
    required this.onCancel,
    required this.onReopen,
  });

  final Matter matter;
  final bool manage;
  final String busy;
  final TextEditingController note;
  final bool waive;
  final ValueChanged<bool> onWaive;
  final VoidCallback onStart;
  final void Function(String key, bool value) onCheck;
  final VoidCallback onDraft;
  final VoidCallback onClose;
  final VoidCallback onCancel;
  final VoidCallback onReopen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final data = ref.watch(closureDataProvider(matter.id));
    final job = ref.watch(matterJobsProvider((matter.id, 'closure_draft'))).firstOrNull;
    final d = data.value;
    if (d == null) {
      if (data.hasError) return FailedLine(error: data.error!, onRetry: () => ref.invalidate(closureDataProvider(matter.id)));
      return const SectionSkeleton(rows: 2);
    }
    final st = d.state;
    final closed = matter.status == MatterStatus.closed;
    final can = d.canClose || manage;
    final any = busy.isNotEmpty;
    Widget reportLink(String label) => TextButton(
      style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
      onPressed: () => MatterTabScope.go(context, 'work'),
      child: Text(label),
    );

    if (closed) {
      return TabPanel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Pill(label: 'Closed', tone: Tone.ok),
                const SizedBox(width: 8),
                if (matter.closedAt != null) Text(shortDateAt(matter.closedAt), style: text.meta),
              ],
            ),
            if (st?.reportWorkProduct.isNotEmpty ?? false) reportLink('Closure report and lessons learned'),
            if (can) ...[
              const SizedBox(height: 8),
              OutlinedButton.icon(
                style: compactButton(),
                onPressed: any ? null : onReopen,
                icon: const Icon(Icons.restore_rounded, size: 18),
                label: const Text('Reopen'),
              ),
            ],
          ],
        ),
      );
    }
    if (st == null || st.status == ClosureStatus.reopened) {
      return TabPanel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'When the work is done, close the ${terms.matter} with a checklist. Lisa drafts the closure report and lessons learned for you to review.',
              style: text.body.copyWith(fontSize: 14.5, height: 1.45),
            ),
            const SizedBox(height: Space.stack),
            if (can)
              OutlinedButton(style: compactButton(), onPressed: any ? null : onStart, child: Text(busy == 'start' ? 'Starting…' : 'Start closing'))
            else
              Text('A partner or admin on the ${terms.matter} can close it.', style: text.meta.copyWith(fontSize: 13.5)),
          ],
        ),
      );
    }

    final drafting = st.status == ClosureStatus.drafting || (job?.working ?? false);
    final autoOpen = d.checks.any((c) => c.auto && !c.ok);
    final manualDone = d.checks.where((c) => !c.auto).every((c) => c.ok);
    final canSubmit = d.ready || (waive && note.text.trim().isNotEmpty && manualDone);
    return TabPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final c in d.checks)
            c.auto
                ? Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                          child: Icon(c.ok ? Icons.check_rounded : Icons.radio_button_unchecked, size: 20, color: c.ok ? status.ok : status.judgment),
                        ),
                        Expanded(child: _CheckText(check: c)),
                      ],
                    ),
                  )
                : CheckboxListTile(
                    value: c.ok,
                    controlAffinity: ListTileControlAffinity.leading,
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    onChanged: !can || any ? null : (v) => onCheck(c.key, v ?? false),
                    title: _CheckText(check: c),
                  ),
          const Divider(height: 24),
          Text('Lisa’s drafts', style: text.body.weight(600)),
          const SizedBox(height: 6),
          if (drafting)
            Row(
              children: [
                const StatusDot(tone: Tone.run, pulse: true, size: 7),
                const SizedBox(width: 6),
                Expanded(
                  child: Text('Drafting the closure report and lessons learned', style: text.meta.copyWith(color: status.run)),
                ),
              ],
            )
          else if (st.reportWorkProduct.isNotEmpty)
            reportLink('Review the closure report and lessons learned')
          else if (can) ...[
            TextField(
              controller: note,
              minLines: 2,
              maxLines: 5,
              maxLength: 2000,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(
                hintText: 'Anything Lisa should know: the outcome in your words, what went well (optional)',
                hintMaxLines: 2,
                counterText: '',
              ),
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                style: compactButton(),
                onPressed: any ? null : onDraft,
                icon: const Icon(Icons.auto_awesome_outlined, size: 18),
                label: const Text('Draft with Lisa'),
              ),
            ),
          ],
          if (st.error.isNotEmpty) ...[const SizedBox(height: 6), Text(dedash(st.error), style: text.meta.copyWith(color: status.blocked, fontSize: 13))],
          if (can) ...[
            const Divider(height: 24),
            if (autoOpen && manualDone)
              CheckboxListTile(
                value: waive,
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
                dense: true,
                title: Text('Close with open items (say why below)', style: text.body.copyWith(fontSize: 14)),
                onChanged: (v) => onWaive(v ?? false),
              ),
            if (waive) ...[
              TextField(
                controller: note,
                minLines: 2,
                maxLines: 4,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(hintText: 'Why these items can stay open'),
              ),
              const SizedBox(height: 8),
            ],
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                FilledButton.icon(
                  onPressed: any || !canSubmit ? null : onClose,
                  icon: const Icon(Icons.inventory_2_outlined, size: 18),
                  label: Text('Close ${terms.matter}'),
                ),
                TextButton(
                  style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                  onPressed: any ? null : onCancel,
                  child: const Text('Not now'),
                ),
              ],
            ),
            if (!canSubmit && !(autoOpen && manualDone)) Text('Tick every item on the list to close the ${terms.matter}.', style: text.meta.copyWith(fontSize: 12.5)),
          ],
        ],
      ),
    );
  }
}

class _CheckText extends StatelessWidget {
  const _CheckText({required this.check});

  final ClosureCheck check;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(check.label, style: text.body.copyWith(fontSize: 14.5, color: check.ok ? status.mutedFg : null)),
        if (check.detail.isNotEmpty) Text(check.detail, style: text.meta.copyWith(fontSize: 12.5, color: status.judgment)),
      ],
    );
  }
}
