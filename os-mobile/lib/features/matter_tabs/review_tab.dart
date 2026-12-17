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
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/native_ui.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/list_row.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/status_dot.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../evidence/evidence_sheet.dart';
import '../today/today_common.dart';
import '../work/work_export.dart';
import 'matter_tab_data.dart';
import 'tab_kit.dart';

// ---------------------------------------------------------------- templates

/// A ready-made set of questions for a review grid (the web's `TEMPLATES`).
class GridTemplate {
  const GridTemplate(this.name, this.blurb, this.title, this.columns);

  final String name;
  final String blurb;
  final String title;
  final List<(String, ColumnType)> columns;
}

const gridTemplates = [
  GridTemplate('M&A change-of-control sweep', 'Triggers, consents, termination rights, notice, law', 'Change-of-control sweep', [
    ('Change of control triggers?', ColumnType.yesNo),
    ('Consent required from counterparty?', ColumnType.yesNo),
    ('Termination right on change of control?', ColumnType.yesNo),
    ('Notice period', ColumnType.text),
    ('Governing law', ColumnType.text),
  ]),
  GridTemplate('Commercial terms', 'Term, termination, liability cap, exclusivity, assignment', 'Commercial terms', [
    ('Term & renewal', ColumnType.text),
    ('Termination for convenience?', ColumnType.yesNo),
    ('Cap on liability', ColumnType.amount),
    ('Exclusivity?', ColumnType.yesNo),
    ('Assignment restrictions', ColumnType.text),
  ]),
  GridTemplate('Employment CoC', 'Triggers, severance, 280G, retention', 'Employment change-of-control', [
    ('Single or double trigger', ColumnType.text),
    ('Severance multiple', ColumnType.text),
    ('280G gross-up?', ColumnType.yesNo),
    ('Retention payments amount', ColumnType.amount),
  ]),
];

/// Stable, unique a-z0-9_ keys (at most 40 characters) from question text (the web's `keysFor`).
List<String> gridKeys(List<String> questions) {
  final seen = <String>{};
  return [
    for (var i = 0; i < questions.length; i++)
      () {
        var base = questions[i].toLowerCase().replaceAll('&', 'and').replaceAll(RegExp(r'[^a-z0-9]+'), '_').replaceAll(RegExp(r'^_+|_+$'), '');
        if (base.length > 34) base = base.substring(0, 34);
        if (base.isEmpty) base = 'q${i + 1}';
        if (RegExp(r'^[0-9]').hasMatch(base)) base = 'q_$base'.substring(0, 'q_$base'.length.clamp(0, 34));
        var k = base;
        var n = 2;
        while (seen.contains(k)) {
          k = '${base}_${n++}';
        }
        seen.add(k);
        return k;
      }(),
  ];
}

/// `POST /api/os/matters/:id/tabular`. Returns the new plan's id.
Future<String> startGrid(OsApi api, String matterId, String title, List<(String, ColumnType)> columns) async {
  final keys = gridKeys([for (final c in columns) c.$1]);
  final res = await api.post<Object?>('/matters/${Uri.encodeComponent(matterId)}/tabular', {
    'title': title,
    'columns': [
      for (var i = 0; i < columns.length; i++) {'key': keys[i], 'question': columns[i].$1, 'type': columns[i].$2.wire},
    ],
  });
  return res is Map && res['plan'] is String ? res['plan'] as String : '';
}

// ---------------------------------------------------------------- entries

enum GridStatus { starting, running, complete, failed }

/// One review grid: its work product once it exists, and the step filling it.
class GridEntry {
  const GridEntry({required this.key, required this.title, required this.status, required this.progress, this.work, this.step, this.created});

  final String key;
  final WorkProduct? work;
  final StepView? step;
  final String title;
  final GridStatus status;
  final double progress;
  final DateTime? created;

  bool get live => status == GridStatus.running || status == GridStatus.starting;

  /// The questions: the grid's own, or what the step was started with.
  List<TabularColumn> get columns {
    final own = work?.tabular?.columns ?? const [];
    if (own.isNotEmpty) return own;
    final raw = step?.params['columns'];
    if (raw is! List) return const [];
    return [for (final c in raw) TabularColumn.fromFields(Fields.fromJson(c))];
  }
}

GridStatus _statusOf(PlanStep? step, WorkProduct? wp) {
  if (step == null) return wp != null ? GridStatus.complete : GridStatus.starting;
  if (step.status == StepStatus.completed) return GridStatus.complete;
  if (const {StepStatus.failed, StepStatus.cancelled, StepStatus.skipped}.contains(step.status)) return GridStatus.failed;
  return wp != null ? GridStatus.running : GridStatus.starting;
}

List<GridEntry> gridEntries(List<WorkProduct> grids, List<StepView> steps) {
  final gridSteps = [for (final s in steps) if (s.step.capability == 'tabular.review') s];
  final out = <GridEntry>[];
  for (final wp in grids) {
    final step = gridSteps.where((s) => s.step.id == wp.step).firstOrNull ?? gridSteps.where((s) => s.step.plan == wp.plan).firstOrNull;
    final st = _statusOf(step?.step, wp);
    out.add(GridEntry(key: wp.id, work: wp, step: step, title: wp.title, status: st, progress: st == GridStatus.complete ? 100 : (step?.step.progress ?? 0), created: wp.created));
  }
  for (final s in gridSteps) {
    if (grids.any((w) => w.step == s.step.id || w.plan == s.step.plan)) continue;
    final title = s.params['title'] is String ? s.params['title'] as String : s.step.title.replaceFirst(RegExp(r'^Fill the grid:\s*'), '');
    out.add(GridEntry(key: 'plan:${s.step.plan}', step: s, title: title, status: _statusOf(s.step, null), progress: s.step.progress, created: s.step.created));
  }
  out.sort((a, b) => (b.created ?? DateTime(0)).compareTo(a.created ?? DateTime(0)));
  return out;
}

// ---------------------------------------------------------------- the tab

/// Review: the same lawyer questions asked of every document, each answer tied
/// to a verified quote. On the phone the grid reads as one card per document;
/// the answers open their evidence and cannot be edited here. A new review can
/// be started from a template or the lawyer's own questions.
class ReviewTab extends ConsumerStatefulWidget {
  const ReviewTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<ReviewTab> createState() => _ReviewTabState();
}

class _ReviewTabState extends ConsumerState<ReviewTab> {
  String? _selected;
  String? _awaitPlan;
  var _starting = false;

  Future<void> _newGrid() async {
    final choice = await AppSheet.show<Object>(
      context,
      title: 'New review grid',
      useRootNavigator: true,
      child: Builder(
        builder: (sheet) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Documents down the side, your questions across the top. Every answer is tied to a quote you can open and check.', style: AppText.of(sheet).meta.copyWith(fontSize: 14)),
            const SizedBox(height: 8),
            for (final t in gridTemplates)
              ListRow(
                title: t.name,
                subtitle: '${t.columns.length} questions · ${t.blurb}',
                leading: const Icon(Icons.grid_view_outlined, size: 22),
                chevron: true,
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                onTap: () => Navigator.of(sheet).pop(t),
              ),
            ListRow(
              title: 'Your own questions',
              subtitle: 'Write the questions to ask every document',
              leading: const Icon(Icons.edit_note_outlined, size: 22),
              chevron: true,
              divider: false,
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
              onTap: () => Navigator.of(sheet).pop('custom'),
            ),
          ],
        ),
      ),
    );
    if (!mounted || choice == null) return;
    (String, List<(String, ColumnType)>)? grid;
    if (choice is GridTemplate) {
      final yes = await confirmSheet(
        context,
        title: 'Start ${choice.title}?',
        body: 'Lisa asks ${choice.columns.length} questions of every document on the ${terms.matter} and ties each answer to a verified quote. It runs alongside the plan.',
        confirmLabel: 'Start the review',
      );
      if (yes) grid = (choice.title, choice.columns);
    } else {
      grid = await _CustomGrid.show(context);
    }
    if (grid == null || !mounted) return;
    setState(() => _starting = true);
    try {
      final plan = await startGrid(ref.read(osApiProvider), widget.matterId, grid.$1, grid.$2);
      if (!mounted) return;
      setState(() {
        _awaitPlan = plan;
        _selected = null;
      });
      AppToast.show(context, 'Lisa is filling the grid. Answers appear as she reads each document.', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final grids = ref.watch(matterGridsProvider(widget.matterId));
    final steps = ref.watch(matterStepsProvider(widget.matterId));
    final entries = gridEntries(grids.data, steps.data);

    if (grids.loading && entries.isEmpty) {
      return ListView(padding: const EdgeInsets.all(16), children: const [Skeleton(height: 80, radius: 12), SizedBox(height: Space.stack), Skeleton(height: 240, radius: 12)]);
    }
    if (grids.failed && entries.isEmpty) {
      return TabList(children: [const SizedBox(height: Space.stack), FailedLine(error: grids.error!, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll())]);
    }
    final newButton = FilledButton.icon(
      onPressed: _starting ? null : _newGrid,
      icon: const Icon(Icons.add, size: 20),
      label: const Text('New review grid'),
    );
    if (entries.isEmpty) {
      return TabList(
        children: [
          EmptyState(
            icon: Icons.table_chart_outlined,
            title: 'Ask every document the same questions',
            body: 'Documents down the side, your questions across the top. Every answer is tied to a quote you can open and check.',
            action: SizedBox(height: kMinTouchTarget + 4, child: newButton),
          ),
        ],
      );
    }
    final selected = entries.where((e) => e.key == _selected).firstOrNull ??
        (_awaitPlan == null ? null : entries.where((e) => e.key == 'plan:$_awaitPlan' || e.work?.plan == _awaitPlan).firstOrNull) ??
        entries.first;
    return TabList(
      waitFor: matterGridsQuery(widget.matterId),
      children: [
        if (entries.length > 1) ...[
          const SizedBox(height: 4),
          SizedBox(
            height: 92,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: entries.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (_, i) => _GridChooser(
                entry: entries[i],
                selected: entries[i].key == selected.key,
                onTap: () => setState(() {
                  _selected = entries[i].key;
                  _awaitPlan = null;
                }),
              ),
            ),
          ),
        ],
        _GridView(matterId: widget.matterId, entry: selected),
        const SizedBox(height: 20),
        SizedBox(height: kMinTouchTarget + 4, child: newButton),
      ],
    );
  }
}

class _GridChooser extends StatelessWidget {
  const _GridChooser({required this.entry, required this.selected, required this.onTap});

  final GridEntry entry;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final primary = Theme.of(context).colorScheme.primary;
    final e = entry;
    final docs = e.work?.tabular?.rows.length ?? 0;
    return Semantics(
      selected: selected,
      button: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          width: 240,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surfaceContainerLowest,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: selected ? primary.withValues(alpha: 0.6) : status.border, width: selected ? 1.5 : 1),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(child: Text(dedash(e.title), style: text.body.copyWith(fontSize: 14).weight(500), maxLines: 1, overflow: TextOverflow.ellipsis)),
                  _GridStatusDot(status: e.status),
                ],
              ),
              const SizedBox(height: 4),
              Text('$docs × ${e.columns.length} · ${relTimeAt(e.created)}', style: text.meta.copyWith(fontSize: 12.5)),
              if (e.live) ...[const SizedBox(height: 8), ThinProgress(value: e.progress < 3 ? 3 : e.progress)],
            ],
          ),
        ),
      ),
    );
  }
}

class _GridStatusDot extends StatelessWidget {
  const _GridStatusDot({required this.status});

  final GridStatus status;

  @override
  Widget build(BuildContext context) {
    final (label, tone, pulse) = switch (status) {
      GridStatus.starting => ('Starting', Tone.run, true),
      GridStatus.running => ('Filling', Tone.run, true),
      GridStatus.complete => ('Complete', Tone.ok, false),
      GridStatus.failed => ('Failed', Tone.blocked, false),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [StatusDot(tone: tone, pulse: pulse, size: 7), const SizedBox(width: 4), Text(label, style: AppText.of(context).meta.copyWith(fontSize: 12))],
    );
  }
}

/// The chosen grid: what it asked, how much is verified, and one card per document.
class _GridView extends ConsumerWidget {
  const _GridView({required this.matterId, required this.entry});

  final String matterId;
  final GridEntry entry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final e = entry;
    final data = e.work?.tabular;
    final rows = data?.rows ?? const <TabularRow>[];
    final cols = e.columns;
    final fast = data?.fastScreen ?? false;
    final total = e.work?.citationsTotal ?? 0;
    final verified = e.work?.citationsVerified ?? 0;
    final errors = rows.where((r) => r.error.isNotEmpty).length;
    final pending = e.live ? _pending(ref, rows) : const <(String, String)>[];
    final note = e.step?.step.progressNote ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 16),
        Semantics(header: true, child: Text(dedash(e.title), style: text.title.copyWith(fontSize: 24, height: 1.2))),
        const SizedBox(height: 6),
        Text('${rows.length + pending.length} documents × ${cols.length} questions', style: text.meta.copyWith(fontSize: 13.5)),
        const SizedBox(height: 2),
        if (fast)
          Text('Fast screen, no quotes attached. Confirm with a full review.', style: text.meta.copyWith(fontSize: 13.5))
        else
          Text(
            '$verified of $total answers verified against source',
            style: text.meta.copyWith(fontSize: 13.5, color: total > 0 ? (verified == total ? status.ok : status.judgment) : null),
          ),
        if (errors > 0) Text('${errors == 1 ? '1 document' : '$errors documents'} failed', style: text.meta.copyWith(fontSize: 13.5, color: status.blocked)),
        if (e.work != null) ...[
          const SizedBox(height: Space.x3),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                style: compactButton(),
                onPressed: () => context.push(AppRoutes.workProduct(e.work!.id)),
                icon: const Icon(Icons.description_outlined, size: 18),
                label: const Text('Open as document'),
              ),
              if (rows.isNotEmpty)
                Builder(
                  builder: (button) => OutlinedButton.icon(
                    style: compactButton(),
                    onPressed: () => exportWorkProduct(context, ref, e.work!.id, ExportFormat.csv, origin: NativeUi.rectOf(button)),
                    icon: const Icon(Icons.ios_share_rounded, size: 18),
                    label: const Text('Export CSV'),
                  ),
                ),
            ],
          ),
        ],
        if (e.live) ...[
          const SizedBox(height: Space.stack),
          Semantics(
            liveRegion: true,
            child: TabPanel(
              tone: Tone.run,
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const StatusDot(tone: Tone.run, pulse: true, size: 7),
                      const SizedBox(width: 8),
                      Expanded(child: Text('Lisa is filling the grid', style: text.body.copyWith(color: status.run).weight(500))),
                      Text('${e.progress.round()}%', style: text.meta.copyWith(fontSize: 12.5)),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(note.isEmpty ? 'Reading documents…' : dedash(note), style: text.meta.copyWith(fontSize: 13)),
                  const SizedBox(height: 8),
                  ThinProgress(value: e.progress < 2 ? 2 : e.progress),
                ],
              ),
            ),
          ),
        ],
        if (e.status == GridStatus.failed) ...[
          const SizedBox(height: Space.stack),
          TabPanel(
            tone: Tone.blocked,
            padding: const EdgeInsets.all(12),
            child: Text(
              'This review stopped before finishing${(e.step?.step.error ?? '').isNotEmpty ? ': ${dedash(e.step!.step.error)}' : '.'} Answers already filled are shown below.',
              style: text.body.copyWith(fontSize: 14, color: status.blocked),
            ),
          ),
        ],
        const SizedBox(height: Space.stack),
        for (final r in rows) Padding(padding: const EdgeInsets.only(bottom: 10), child: GridDocumentCard(row: r, columns: cols, fastScreen: fast)),
        for (final p in pending)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: TabPanel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(dedash(p.$2), style: text.body.weight(500)),
                  const SizedBox(height: 6),
                  Text('Lisa has not reached this document yet.', style: text.meta.copyWith(fontSize: 13)),
                  const SizedBox(height: 8),
                  const Skeleton(height: 10),
                ],
              ),
            ),
          ),
        if (!fast && rows.isNotEmpty)
          Text(
            'Tap an answer to open its passage. Verified means found word for word in the stored document; Not verified means check it before relying on it.',
            style: text.meta.copyWith(fontSize: 12.5),
          ),
      ],
    );
  }

  /// Documents the grid is still to answer: the ones it was started with, or every readable one.
  List<(String, String)> _pending(WidgetRef ref, List<TabularRow> rows) {
    final records = ref.watch(liveListProvider(matterSourceTitlesQuery(matterId))).value ?? const <RecordModel>[];
    final done = {for (final r in rows) r.source};
    final ids = entry.step?.params['source_ids'];
    final expected = ids is List && ids.isNotEmpty
        ? [for (final i in ids) '$i']
        : [
            for (final r in records)
              if (r.getStringValue('kind') != 'playbook' && !const {'queued', 'failed'}.contains(r.getStringValue('status'))) r.id,
          ];
    final title = {for (final r in records) r.id: r.getStringValue('title').isEmpty ? 'Document' : r.getStringValue('title')};
    return [for (final id in expected) if (!done.contains(id)) (id, title[id] ?? 'Document')]..sort((a, b) => a.$2.compareTo(b.$2));
  }
}

/// One document's answers to every question, read-only. An answer with a quote
/// opens it in the evidence sheet.
class GridDocumentCard extends StatelessWidget {
  const GridDocumentCard({super.key, required this.row, required this.columns, this.fastScreen = false});

  final TabularRow row;
  final List<TabularColumn> columns;
  final bool fastScreen;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return TabPanel(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(dedash(row.document.isEmpty ? 'Document' : row.document), style: text.body.weight(600)),
                if (row.counterparty.isNotEmpty) Text(row.counterparty, style: text.meta.copyWith(fontSize: 13)),
                if (row.error.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text('Lisa could not read this document: ${dedash(row.error)}', style: text.meta.copyWith(fontSize: 13, color: status.blocked)),
                ],
              ],
            ),
          ),
          for (final c in columns) _Answer(column: c, cell: row.cells[c.key], fastScreen: fastScreen),
        ],
      ),
    );
  }
}

class _Answer extends StatelessWidget {
  const _Answer({required this.column, required this.cell, required this.fastScreen});

  final TabularColumn column;
  final TabularCell? cell;
  final bool fastScreen;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = cell;
    final raw = dedash(c?.answer ?? '').trim();
    final answer = raw.isEmpty
        ? 'None'
        : (column.type == ColumnType.yesNo && const {'yes', 'no'}.contains(raw.toLowerCase()) ? '${raw[0].toUpperCase()}${raw.substring(1).toLowerCase()}' : raw);
    final hasQuote = c != null && c.evidence.isNotEmpty;
    Widget mark;
    if (c == null || raw.isEmpty) {
      mark = const SizedBox.shrink();
    } else if (fastScreen || c.screen) {
      mark = Text(
        c.probabilityYes == null ? 'Fast screen' : 'Fast screen · ${(c.probabilityYes! * 100).round()}% yes',
        style: text.meta.copyWith(fontSize: 12),
      );
    } else if (hasQuote) {
      mark = Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(c.verified ? Icons.verified_user_outlined : Icons.gpp_maybe_outlined, size: 14, color: c.verified ? status.ok : status.blocked),
          const SizedBox(width: 4),
          Text(
            [c.verified ? 'Verified' : 'Not verified', if (c.locator.isNotEmpty) c.locator].join(' · '),
            style: text.meta.copyWith(fontSize: 12, color: c.verified ? status.ok : status.blocked),
          ),
        ],
      );
    } else {
      mark = Text('No quote attached', style: text.meta.copyWith(fontSize: 12));
    }
    final body = Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(dedash(column.question), style: text.meta.copyWith(fontSize: 12.5).weight(500)),
          const SizedBox(height: 3),
          Text(answer, style: text.body.copyWith(fontSize: 14.5, height: 1.4)),
          if (c != null && c.note.isNotEmpty) ...[const SizedBox(height: 2), Text(dedash(c.note), style: text.meta.copyWith(fontSize: 12.5))],
          const SizedBox(height: 4),
          mark,
        ],
      ),
    );
    return DecoratedBox(
      decoration: BoxDecoration(border: Border(top: BorderSide(color: status.border))),
      child: hasQuote
          ? Semantics(
              button: true,
              hint: 'Opens the quoted passage',
              child: InkWell(onTap: () => EvidenceSheet.show(context, c.evidence), child: body),
            )
          : body,
    );
  }
}

// ---------------------------------------------------------------- own questions

class _CustomGrid extends StatefulWidget {
  const _CustomGrid();

  static Future<(String, List<(String, ColumnType)>)?> show(BuildContext context) =>
      AppSheet.show<(String, List<(String, ColumnType)>)>(context, title: 'Your own questions', useRootNavigator: true, child: const _CustomGrid());

  @override
  State<_CustomGrid> createState() => _CustomGridState();
}

class _CustomGridState extends State<_CustomGrid> {
  final _title = TextEditingController();
  final _questions = TextEditingController();

  @override
  void dispose() {
    _title.dispose();
    _questions.dispose();
    super.dispose();
  }

  List<String> get _lines => [
    for (final l in _questions.text.split('\n'))
      if (l.trim().length >= 4) l.trim(),
  ];

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final lines = _lines;
    final ok = _title.text.trim().length >= 2 && lines.isNotEmpty && lines.length <= 12;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _title,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(labelText: 'Name of the review', hintText: 'Lease renewals'),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: Space.stack),
        TextField(
          controller: _questions,
          minLines: 4,
          maxLines: 10,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(labelText: 'Questions, one per line', hintText: 'Is there a break clause?\nRent review mechanism'),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 6),
        Text(
          'Up to 12 questions. A question ending in a question mark is answered yes or no.',
          style: text.meta.copyWith(fontSize: 13),
        ),
        const SizedBox(height: 16),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            onPressed: ok
                ? () => Navigator.of(context).pop((
                    _title.text.trim(),
                    [for (final q in lines) (q.length > 400 ? q.substring(0, 400) : q, q.endsWith('?') ? ColumnType.yesNo : ColumnType.text)],
                  ))
                : null,
            child: const Text('Start the review'),
          ),
        ),
      ],
    );
  }
}
