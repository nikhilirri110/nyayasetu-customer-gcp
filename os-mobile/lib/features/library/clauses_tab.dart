import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matters/matters_screen.dart' show FilterPill;
import 'library_common.dart';
import 'library_data.dart';

Tone positionTone(ClausePosition p) => switch (p) {
  ClausePosition.favorable => Tone.ok,
  ClausePosition.balanced => Tone.primary,
  ClausePosition.concessive => Tone.judgment,
  _ => Tone.muted,
};

/// Clauses: the firm's approved language. Search and filters, then a clause
/// opens with its text, guidance and fallbacks to copy.
class ClausesTab extends ConsumerStatefulWidget {
  const ClausesTab({super.key});

  @override
  ConsumerState<ClausesTab> createState() => _ClausesTabState();
}

class _ClausesTabState extends ConsumerState<ClausesTab> {
  final _q = TextEditingController();
  String _category = '';
  String _jurisdiction = '';

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _choose(String title, List<String> values, String current, String anyLabel, ValueChanged<String> set) async {
    final picked = await showAdaptiveMenu(
      context,
      title: title,
      actions: [
        SheetAction('', current.isEmpty ? Icons.check_rounded : Icons.circle_outlined, anyLabel, checked: current.isEmpty),
        for (final v in values) SheetAction(v, v == current ? Icons.check_rounded : Icons.circle_outlined, v, checked: v == current),
      ],
    );
    if (picked != null) setState(() => set(picked));
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return liveBody<List<RecordModel>>(
      ref.watch(liveListProvider(clausesQuery)),
      what: 'clauses',
      onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
      data: (records) {
        final all = [for (final r in records) Clause.fromRecord(r)];
        final cats = {for (final c in all) if (c.category.isNotEmpty) c.category}.toList()..sort();
        final jurs = {for (final c in all) if (c.jurisdiction.isNotEmpty) c.jurisdiction}.toList()..sort();
        final q = _q.text.trim().toLowerCase();
        final rows = [
          for (final c in all)
            if ((_category.isEmpty || c.category == _category) &&
                (_jurisdiction.isEmpty || c.jurisdiction == _jurisdiction) &&
                (q.isEmpty || '${c.title} ${c.category} ${c.body} ${c.tags.join(' ')}'.toLowerCase().contains(q)))
              c,
        ];
        final filtered = q.isNotEmpty || _category.isNotEmpty || _jurisdiction.isNotEmpty;
        return ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
              child: TextField(
                controller: _q,
                onChanged: (_) => setState(() {}),
                textInputAction: TextInputAction.search,
                decoration: const InputDecoration(hintText: 'Search clauses', prefixIcon: Icon(Icons.search_rounded, size: 20)),
              ),
            ),
            if (cats.isNotEmpty || jurs.isNotEmpty)
              SizedBox(
                height: 44,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  children: [
                    if (cats.isNotEmpty)
                      FilterPill(label: _category.isEmpty ? 'All categories' : _category, selected: _category.isNotEmpty, menu: true, onTap: () => _choose('Category', cats, _category, 'All categories', (v) => _category = v)),
                    if (jurs.isNotEmpty)
                      FilterPill(label: _jurisdiction.isEmpty ? 'Any jurisdiction' : _jurisdiction, selected: _jurisdiction.isNotEmpty, menu: true, onTap: () => _choose('Jurisdiction', jurs, _jurisdiction, 'Any jurisdiction', (v) => _jurisdiction = v)),
                  ],
                ),
              ),
            if (all.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 4),
                child: Text(filtered ? '${rows.length} of ${all.length}' : '${all.length} clause${all.length == 1 ? '' : 's'}', style: text.meta.copyWith(fontSize: 13)),
              ),
            if (rows.isEmpty)
              EmptyState(
                icon: Icons.article_outlined,
                title: all.isEmpty ? 'No clauses yet' : 'No clauses match',
                body: all.isEmpty ? 'Approved firm language appears here.' : 'Clear a filter or try another word.',
              )
            else
              for (final c in rows)
                Semantics(
                  button: true,
                  child: InkWell(
                    onTap: () => ClauseSheet.show(context, c),
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(child: Text(c.title, style: text.body.copyWith(fontSize: 15.5).weight(500))),
                              if (positionLabels[c.position] != null) ...[const SizedBox(width: 8), Pill(label: positionLabels[c.position]!, tone: positionTone(c.position))],
                            ],
                          ),
                          Text([c.category, if (c.jurisdiction.isNotEmpty && c.jurisdiction != 'General') c.jurisdiction].where((s) => s.isNotEmpty).join(' · '), style: text.meta.copyWith(fontSize: 12.5)),
                          const SizedBox(height: 6),
                          Text(c.body, style: text.meta.copyWith(fontSize: 13.5, height: 1.45), maxLines: 2, overflow: TextOverflow.ellipsis),
                          if (!c.approved || c.variants.isNotEmpty || c.usageCount > 0) ...[
                            const SizedBox(height: 6),
                            Wrap(
                              spacing: 10,
                              children: [
                                if (!c.approved) Text('Pending approval', style: text.meta.copyWith(fontSize: 12.5, color: ToneColors.of(context, Tone.judgment).foreground)),
                                if (c.variants.isNotEmpty) Text('${c.variants.length} fallback${c.variants.length == 1 ? '' : 's'}', style: text.meta.copyWith(fontSize: 12.5)),
                                if (c.usageCount > 0) Text('Used ${c.usageCount} times', style: text.meta.copyWith(fontSize: 12.5)),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
          ],
        );
      },
    );
  }
}

/// One clause: its text and fallbacks to copy, the drafting guidance, and
/// (for curators) approve or delete.
abstract final class ClauseSheet {
  static Future<void> show(BuildContext context, Clause clause) =>
      AppSheet.show<void>(context, useRootNavigator: true, title: clause.title, child: _ClauseBody(clause: clause));

  /// Opens a clause known only by id (from search).
  static Future<void> showById(BuildContext context, WidgetRef ref, String id) async {
    for (final r in ref.read(liveListProvider(clausesQuery)).value ?? const <RecordModel>[]) {
      if (r.id == id) return show(context, Clause.fromRecord(r));
    }
    try {
      final r = await ref.read(liveRecordProvider(LiveRecordQuery('clauses', id)).future);
      if (context.mounted) await show(context, Clause.fromRecord(r));
    } catch (e) {
      if (context.mounted) showFailure(context, e, prefix: 'Could not open the clause.');
    }
  }
}

class _ClauseBody extends ConsumerStatefulWidget {
  const _ClauseBody({required this.clause});

  final Clause clause;

  @override
  ConsumerState<_ClauseBody> createState() => _ClauseBodyState();
}

class _ClauseBodyState extends ConsumerState<_ClauseBody> {
  var _busy = false;
  late bool _approved = widget.clause.approved;

  Clause get c => widget.clause;

  Future<void> _copy(String body, String label) async {
    // Counts toward how often the firm uses it; a failure here does not matter.
    ref.read(libraryActionsProvider).clause(c.id, 'used').catchError((Object _) {});
    await copyToClipboard(context, body, label);
  }

  Future<void> _approve(bool on) async {
    setState(() => _busy = true);
    try {
      await ref.read(libraryActionsProvider).clause(c.id, on ? 'approve' : 'unapprove');
      if (!mounted) return;
      setState(() => _approved = on);
      AppToast.show(context, on ? 'Approved' : 'Approval withdrawn', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete() async {
    if (!await confirmDelete(context, c.title)) return;
    setState(() => _busy = true);
    try {
      await ref.read(libraryActionsProvider).deleteClause(c.id);
      if (!mounted) return;
      AppToast.show(context, 'Clause deleted', tone: ToastTone.success);
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      showFailure(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final curator = ref.watch(canCurateProvider);
    final serif = text.body.copyWith(fontFamily: 'Newsreader', fontSize: 16, height: 1.6);
    Widget box(Widget child) => Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(border: Border.all(color: status.border), borderRadius: BorderRadius.circular(12)),
      child: child,
    );
    Widget heading(String label, {VoidCallback? onCopy}) => Padding(
      padding: const EdgeInsets.only(top: 14, bottom: 6),
      child: Row(
        children: [
          Expanded(child: Text(label.toUpperCase(), style: text.section)),
          if (onCopy != null) TextButton.icon(onPressed: onCopy, icon: const Icon(Icons.copy_rounded, size: 16), label: const Text('Copy')),
        ],
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (positionLabels[c.position] != null) Pill(label: positionLabels[c.position]!, tone: positionTone(c.position)),
            Text([c.category, if (c.jurisdiction.isNotEmpty && c.jurisdiction != 'General') c.jurisdiction].where((s) => s.isNotEmpty).join(' · '), style: text.meta.copyWith(fontSize: 13)),
            if (!_approved) const Pill(label: 'Pending approval', tone: Tone.judgment),
          ],
        ),
        heading('Text', onCopy: () => _copy(c.body, 'Clause copied')),
        box(SelectableText(c.body, style: serif)),
        if (c.guidance.isNotEmpty) ...[
          heading('Guidance'),
          for (final para in c.guidance.split(RegExp(r'\n{2,}')))
            Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(para, style: text.body.copyWith(fontSize: 14.5, height: 1.5))),
        ],
        if (c.variants.isNotEmpty) ...[
          heading('Fallbacks'),
          for (final v in c.variants)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: box(
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text(v.label, style: text.body.copyWith(fontSize: 14).weight(500))),
                        IconButton(tooltip: 'Copy ${v.label}', onPressed: () => _copy(v.text, 'Fallback copied'), icon: const Icon(Icons.copy_rounded, size: 18)),
                      ],
                    ),
                    SelectableText(v.text, style: serif.copyWith(fontSize: 15)),
                  ],
                ),
              ),
            ),
        ],
        if (c.tags.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(spacing: 6, runSpacing: 6, children: [for (final t in c.tags) Pill(label: t)]),
          ),
        const SizedBox(height: Space.x3),
        Text('In Word: copy it, or insert it from the CouncilGPT add-in.', style: text.meta.copyWith(fontSize: 12.5)),
        if (curator) ...[
          const SizedBox(height: 14),
          Row(
            children: [
              TextButton.icon(onPressed: _busy ? null : _delete, icon: const Icon(Icons.delete_outline_rounded, size: 18), label: const Text('Delete')),
              const Spacer(),
              _approved
                  ? OutlinedButton(onPressed: _busy ? null : () => _approve(false), child: const Text('Withdraw approval'))
                  : FilledButton.icon(onPressed: _busy ? null : () => _approve(true), icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Approve')),
            ],
          ),
        ],
      ],
    );
  }
}
