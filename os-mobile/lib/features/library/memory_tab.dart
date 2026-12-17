import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/lisa_markdown.dart';
import '../../ui/pill.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import 'library_common.dart';
import 'library_data.dart';

const _examples = [
  'Client letters are addressed to the client by first name and signed by the responsible attorney.',
  'Cite the USCIS Policy Manual by volume, part and chapter, with the date you checked it.',
  'Personal injury demand letters never state a settlement figure without partner approval.',
];

/// The firm's people, by id, to say who set or suggested a standard.
const _peopleQuery = LiveQuery('users', sort: 'name', fields: 'id,name');

/// Firm memory: standards Lisa applies on every matter. Partners, admins and
/// knowledge leads set them; anyone can suggest one for them to adopt.
class MemoryTab extends ConsumerStatefulWidget {
  const MemoryTab({super.key});

  @override
  ConsumerState<MemoryTab> createState() => _MemoryTabState();
}

class _MemoryTabState extends ConsumerState<MemoryTab> {
  final _draft = TextEditingController();
  var _saving = false;
  final _busy = <String>{};

  @override
  void dispose() {
    _draft.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final text = _draft.text.trim();
    if (text.length < 3 || _saving) return;
    setState(() => _saving = true);
    try {
      final status = await ref.read(libraryActionsProvider).addMemory(text);
      if (!mounted) return;
      HapticFeedback.lightImpact();
      _draft.clear();
      AppToast.show(context, status == 'suggested' ? 'Suggested. A partner, admin or knowledge lead can adopt it.' : 'Added. Lisa applies it on every ${terms.matter}.', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e, prefix: 'Not added.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _run(String id, Future<void> Function() fn, String ok) async {
    if (_busy.contains(id)) return;
    setState(() => _busy.add(id));
    try {
      await fn();
      if (mounted) AppToast.show(context, ok, tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _busy.remove(id));
    }
  }

  Future<void> _edit(Memory m) async {
    final controller = TextEditingController(text: m.text);
    final text = await showDialog<String>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Edit standard'),
        content: TextField(controller: controller, autofocus: true, minLines: 2, maxLines: 6, inputFormatters: [LengthLimitingTextInputFormatter(1000)]),
        actions: [
          TextButton(onPressed: () => Navigator.of(d).pop(), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.of(d).pop(controller.text.trim()), child: const Text('Save')),
        ],
      ),
    );
    controller.dispose();
    if (text == null || text.length < 3 || text == m.text) return;
    await _run(m.id, () => ref.read(libraryActionsProvider).editMemory(m.id, text), 'Saved');
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final curator = ref.watch(canCurateProvider);
    final me = ref.watch(meProvider.select((u) => u?.id ?? ''));
    final people = {
      for (final r in ref.watch(liveListProvider(_peopleQuery)).value ?? const <RecordModel>[]) r.id: r.getStringValue('name'),
    };
    return liveBody<List<RecordModel>>(
      ref.watch(liveListProvider(firmMemoryQuery)),
      what: 'firm memory',
      onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
      data: (records) {
        final all = [for (final r in records) Memory.fromRecord(r)];
        final active = [for (final m in all) if (m.isActive && m.kind != MemoryKind.knowledgeCard) m];
        final suggested = [for (final m in all) if (m.status == MemoryStatus.suggested && m.kind != MemoryKind.knowledgeCard) m];
        final cards = [
          for (final m in all) if (m.kind == MemoryKind.knowledgeCard && m.status == MemoryStatus.suggested) m,
          for (final m in all) if (m.kind == MemoryKind.knowledgeCard && m.status != MemoryStatus.suggested) m,
        ];
        String who(Memory m) => m.origin == MemoryOrigin.lisa ? 'Suggested by Lisa' : (people[m.createdBy] ?? 'Someone');
        String meta(Memory m) => [who(m), if (m.created != null) shortDateAt(m.created)].join(' · ');

        Widget row(Memory m, {required bool suggestion}) => _StandardRow(
          memory: m,
          meta: meta(m),
          busy: _busy.contains(m.id),
          onAdopt: suggestion && curator ? () => _run(m.id, () => ref.read(libraryActionsProvider).approveMemory(m.id), 'Adopted') : null,
          onEdit: curator ? () => _edit(m) : null,
          onRemove: curator || (suggestion && m.createdBy == me)
              ? () => _run(m.id, () => ref.read(libraryActionsProvider).deleteMemory(m.id), suggestion ? 'Dismissed' : 'Removed')
              : null,
          removeLabel: suggestion ? 'Dismiss' : 'Remove',
        );

        return ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextField(
                    controller: _draft,
                    enabled: !_saving,
                    minLines: 2,
                    maxLines: 5,
                    onChanged: (_) => setState(() {}),
                    textCapitalization: TextCapitalization.sentences,
                    inputFormatters: [LengthLimitingTextInputFormatter(1000)],
                    decoration: InputDecoration(
                      labelText: 'A firm standard',
                      alignLabelWithHint: true,
                      hintText: 'How should Lisa work on every ${terms.matter}? One instruction per entry.',
                      helperText: curator ? 'Applies to every ${terms.matter} once added.' : 'A partner, admin or knowledge lead reviews it first.',
                      helperMaxLines: 2,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Align(
                    alignment: Alignment.centerRight,
                    child: FilledButton(
                      onPressed: _saving || _draft.text.trim().length < 3 ? null : _add,
                      child: Text(curator ? 'Add' : 'Suggest'),
                    ),
                  ),
                ],
              ),
            ),
            if (suggested.isNotEmpty) ...[
              GroupTitle('Suggestions waiting', count: suggested.length),
              for (final m in suggested) row(m, suggestion: true),
            ],
            if (cards.isNotEmpty) ...[
              GroupTitle('Knowledge cards', count: cards.length),
              for (final c in cards) _CardRow(card: c, curator: curator, busy: _busy.contains(c.id), onPublish: () => _run(c.id, () => ref.read(libraryActionsProvider).approveMemory(c.id), 'Published to the firm'), onRemove: () => _run(c.id, () => ref.read(libraryActionsProvider).deleteMemory(c.id), c.status == MemoryStatus.suggested ? 'Discarded' : 'Removed')),
            ],
            GroupTitle('Standards Lisa applies', count: active.isEmpty ? null : active.length),
            if (active.isEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('None yet. Firms keep standards like these:', style: text.meta.copyWith(fontSize: 14)),
                    for (final x in _examples)
                      Padding(
                        padding: const EdgeInsets.only(top: 8),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(child: Text(x, style: text.body.copyWith(fontSize: 14, height: 1.45))),
                            TextButton(onPressed: () => setState(() => _draft.text = x), child: const Text('Use')),
                          ],
                        ),
                      ),
                  ],
                ),
              )
            else
              for (final m in active) row(m, suggestion: false),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
              child: Text(
                "Firm memory is house style, citation habits and sign-off rules Lisa follows on every ${terms.matter}. ${terms.Matter} memory is set in each ${terms.matter}'s Lisa tab and wins where the two conflict. Every change is in the audit trail.",
                style: text.meta.copyWith(fontSize: 13, height: 1.45),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _StandardRow extends StatelessWidget {
  const _StandardRow({required this.memory, required this.meta, required this.busy, required this.removeLabel, this.onAdopt, this.onEdit, this.onRemove});

  final Memory memory;
  final String meta;
  final bool busy;
  final String removeLabel;
  final VoidCallback? onAdopt;
  final VoidCallback? onEdit;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final lisa = memory.origin == MemoryOrigin.lisa;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 10, 4, 10),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(padding: const EdgeInsets.only(top: 2), child: Icon(lisa ? Icons.auto_awesome_outlined : Icons.bookmark_outline_rounded, size: 17, color: status.lisaAccent)),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(memory.text, style: text.body.copyWith(fontSize: 14.5, height: 1.45)),
                const SizedBox(height: 2),
                Text(meta, style: text.meta.copyWith(fontSize: 12.5)),
                if (onAdopt != null || onEdit != null || onRemove != null)
                  Wrap(
                    spacing: 4,
                    children: [
                      if (onAdopt != null) TextButton.icon(onPressed: busy ? null : onAdopt, icon: const Icon(Icons.check_rounded, size: 16), label: const Text('Adopt')),
                      if (onEdit != null) TextButton(onPressed: busy ? null : onEdit, child: const Text('Edit')),
                      if (onRemove != null) TextButton(onPressed: busy ? null : onRemove, child: Text(removeLabel)),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A knowledge card from a closed matter: an anonymised lesson, published
/// after a curator checks the redactions.
class _CardRow extends StatelessWidget {
  const _CardRow({required this.card, required this.curator, required this.busy, required this.onPublish, required this.onRemove});

  final Memory card;
  final bool curator;
  final bool busy;
  final VoidCallback onPublish;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = card.card;
    final waiting = card.status == MemoryStatus.suggested;
    final facts = [c?.practice, c?.jurisdiction, c?.court, c?.decided].whereType<String>().where((s) => s.isNotEmpty).join(' · ');
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (facts.isNotEmpty) Text(facts, style: text.meta.copyWith(fontSize: 12.5)),
              Pill(label: waiting ? 'Waiting for review' : 'Published', tone: waiting ? Tone.judgment : Tone.ok),
            ],
          ),
          const SizedBox(height: 4),
          Text((c?.title.isNotEmpty ?? false) ? c!.title : card.text, style: text.body.copyWith(fontSize: 15).weight(500)),
          if (card.body.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: LisaMarkdown(card.body, dense: true)),
          if ((c?.limitations ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text('May not apply: ${c!.limitations}', style: text.meta.copyWith(fontSize: 13))),
          if (waiting && (c?.redactions.isNotEmpty ?? false))
            Theme(
              data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
              child: ExpansionTile(
                tilePadding: EdgeInsets.zero,
                title: Text(
                  'Lisa removed ${c!.redactions.length} identifying detail${c.redactions.length == 1 ? '' : 's'}. Check nothing identifying is left before publishing.',
                  style: text.meta.copyWith(fontSize: 13).weight(500),
                ),
                children: [for (final r in c.redactions) Align(alignment: Alignment.centerLeft, child: Text('•  $r', style: text.meta.copyWith(fontSize: 13)))],
              ),
            ),
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text('Verify before relying on it.', style: text.meta.copyWith(fontSize: 12.5, color: ToneColors.of(context, Tone.judgment).foreground)),
          ),
          if (curator)
            Wrap(
              spacing: 8,
              children: [
                if (waiting) FilledButton(onPressed: busy ? null : onPublish, child: const Text('Publish to the firm')),
                TextButton(onPressed: busy ? null : onRemove, child: Text(waiting ? 'Discard' : 'Remove')),
              ],
            ),
        ],
      ),
    );
  }
}
