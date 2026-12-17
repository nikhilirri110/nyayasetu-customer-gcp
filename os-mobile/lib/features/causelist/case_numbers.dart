import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../matter_tabs/tab_kit.dart' show TabPanel, showFailure;
import '../today/today_common.dart';
import 'causelist_data.dart';

/// The matter's Court tab on the India site: the court and case numbers Lisa
/// looks for on each day's cause list (editable), and every time the matter
/// was listed, latest first.
class CourtListingSection extends ConsumerWidget {
  const CourtListingSection({super.key, required this.matter});

  final Matter matter;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final items = [...ref.watch(matterCauselistProvider(matter.id))]..sort((a, b) {
      final d = (b.day?.iso ?? '').compareTo(a.day?.iso ?? '');
      return d != 0 ? d : compareCauselistItems(a, b);
    });
    final archived = matter.status == MatterStatus.archived;
    return Column(
      key: const Key('court-listing'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TodaySection(
          title: 'Case numbers',
          topGap: 8,
          icon: Icon(Icons.tag_rounded, size: 15, color: status.mutedFg),
          action: archived
              ? null
              // A text action on the title row, flush with the card's edge
              // (an outlined box there would sit on the card).
              : TextButton(
                  key: const Key('case-numbers-edit'),
                  onPressed: () => CaseNumbersSheet.show(context, matter: matter),
                  child: Text(matter.caseNumbers.isEmpty ? 'Add' : 'Edit'),
                ),
          child: TabPanel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(matter.courtCode == CourtCode.none ? 'Court not set' : matter.courtCode.label, style: text.body.weight(500)),
                const SizedBox(height: 8),
                if (matter.caseNumbers.isEmpty)
                  Text('Add the case numbers and Lisa watches the cause list for them every day.', style: text.meta.copyWith(fontSize: 13.5, height: 1.4))
                else
                  Wrap(spacing: 6, runSpacing: 6, children: [for (final n in matter.caseNumbers) Pill(label: n, mono: true, tone: Tone.primary)]),
                if (matter.cnr.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text('CNR ${matter.cnr}', style: text.mono.copyWith(fontSize: 12.5, color: status.mutedFg)),
                ],
              ],
            ),
          ),
        ),
        TodaySection(
          title: 'On the cause list',
          count: items.length,
          icon: Icon(Icons.list_alt_rounded, size: 15, color: status.mutedFg),
          child: items.isEmpty
              ? const QuietLine('Not listed yet. Lisa checks every evening and again at 7 in the morning.')
              : TodayCard(children: [for (final i in items) _ListedRow(item: i)]),
        ),
      ],
    );
  }
}

class _ListedRow extends StatelessWidget {
  const _ListedRow({required this.item});

  final CauselistItem item;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final i = item;
    final where = hallAndItem(i);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (i.day != null) Text('${shortDay(i.day!)}, ${i.day!.year}', style: text.body.weight(600)),
              if (i.court != CourtCode.none) Pill(label: i.court.short, mono: true, tone: Tone.primary),
              if (i.removed) const Pill(label: 'Not in the latest list', tone: Tone.judgment),
            ],
          ),
          if (where.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 2), child: Text(where, style: text.body.copyWith(fontSize: 15))),
          if (i.bench.isNotEmpty) Text('Before ${i.bench.join(', ')}', style: text.meta.copyWith(fontSize: 13.5)),
          if (i.caseNumber.isNotEmpty || i.parties.isNotEmpty)
            Text([if (i.caseNumber.isNotEmpty) i.caseNumber, if (i.parties.isNotEmpty) i.parties].join(' · '), style: text.meta.copyWith(fontSize: 13)),
          if (i.heading.isNotEmpty || i.section.isNotEmpty)
            Text([i.heading, i.section].where((s) => s.isNotEmpty).join(' · '), style: text.meta.copyWith(fontSize: 12.5)),
          if (i.hearing.isNotEmpty && !i.hearing.startsWith(removedPrefix)) Text(i.hearing, style: text.meta.copyWith(fontSize: 12.5)),
        ],
      ),
    );
  }
}

/// Edits the court and the case numbers (`POST /matters/:id/case-numbers`).
abstract final class CaseNumbersSheet {
  static Future<void> show(BuildContext context, {required Matter matter}) =>
      AppSheet.show<void>(context, useRootNavigator: true, title: 'Court and case numbers', child: _CaseNumbersBody(matter: matter));
}

class _CaseNumbersBody extends ConsumerStatefulWidget {
  const _CaseNumbersBody({required this.matter});

  final Matter matter;

  @override
  ConsumerState<_CaseNumbersBody> createState() => _CaseNumbersBodyState();
}

class _CaseNumbersBodyState extends ConsumerState<_CaseNumbersBody> {
  late CourtCode _court = widget.matter.courtCode;
  late List<String> _numbers = [...widget.matter.caseNumbers];
  final _add = TextEditingController();
  var _busy = false;

  @override
  void initState() {
    super.initState();
    _add.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _add.dispose();
    super.dispose();
  }

  void _addNumber() {
    final n = normalizeCaseNumber(_add.text);
    if (n.isEmpty) return;
    if (!_numbers.contains(n)) setState(() => _numbers = [..._numbers, n]);
    _add.clear();
  }

  Future<void> _save() async {
    if (_add.text.trim().isNotEmpty) _addNumber();
    setState(() => _busy = true);
    try {
      await saveCaseNumbers(ref.read(osApiProvider), widget.matter.id, court: _court, caseNumbers: _numbers);
      if (!mounted) return;
      AppToast.show(context, 'Saved. Lisa watches the cause list for these.', tone: ToastTone.success);
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        showFailure(context, e, 'Not saved. Try again.');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final preview = normalizeCaseNumber(_add.text);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Court', style: text.meta),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final c in const [CourtCode.tshc, CourtCode.aphc, CourtCode.other])
              ChoiceChip(
                key: Key('case-court-${c.wire}'),
                label: Text(c.label),
                selected: _court == c,
                onSelected: (on) => setState(() => _court = on ? c : CourtCode.none),
              ),
          ],
        ),
        const SizedBox(height: 16),
        if (_numbers.isNotEmpty)
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final n in _numbers)
                InputChip(
                  key: Key('case-number-$n'),
                  label: Text(n, style: text.mono.copyWith(fontSize: 13)),
                  onDeleted: _busy ? null : () => setState(() => _numbers = [for (final x in _numbers) if (x != n) x]),
                  deleteButtonTooltipMessage: 'Remove $n',
                ),
            ],
          ),
        const SizedBox(height: 8),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: TextField(
                key: const Key('case-number-field'),
                controller: _add,
                enabled: !_busy,
                textCapitalization: TextCapitalization.characters,
                decoration: InputDecoration(
                  labelText: 'Case number',
                  hintText: 'W.P.No.1234 of 2026',
                  helperText: preview.isEmpty || preview == _add.text.trim() ? null : 'Saved as $preview',
                ),
                onSubmitted: (_) => _addNumber(),
              ),
            ),
            const SizedBox(width: 8),
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: OutlinedButton(
                key: const Key('case-number-add'),
                style: OutlinedButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                onPressed: _busy || _add.text.trim().isEmpty ? null : _addNumber,
                child: const Text('Add'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            key: const Key('case-numbers-save'),
            onPressed: _busy ? null : _save,
            child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Save'),
          ),
        ),
      ],
    );
  }
}
