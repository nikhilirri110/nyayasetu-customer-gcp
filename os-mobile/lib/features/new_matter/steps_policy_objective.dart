import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart' show calendarDayLabel;
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart' show CalendarDay;
import '../../ui/pill.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import 'draft.dart';
import 'form_bits.dart';
import 'intake_fields.dart';
import 'new_matter_controller.dart';
import 'new_matter_lists.dart';

/// Page 4: what Lisa may do without stopping for a lawyer, per risk class.
class ExecutionStep extends ConsumerWidget {
  const ExecutionStep({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(newMatterProvider);
    final lists = ref.watch(newMatterListsProvider);
    final c = ref.read(newMatterProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const StepHeading(title: 'Execution policy', lede: 'What Lisa may do without stopping for a lawyer; no plan can change a risk class.'),
        DecoratedBox(
          decoration: BoxDecoration(
            border: Border.all(color: status.border),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Column(
            children: [
              for (final r in riskClasses)
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    border: Border(bottom: BorderSide(color: status.border)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text('C${r.cls}', style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
                          Text(r.label, style: text.body.weight(500)),
                          if (r.lockedNote != null) Pill(label: r.lockedNote!, tone: r.cls == 4 ? Tone.blocked : Tone.judgment, icon: Icons.lock_outline),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(r.explainFor(lists), style: text.meta.copyWith(fontSize: 13.5)),
                      const SizedBox(height: 4),
                      Text('e.g. ${r.examples.join(' · ')}', style: text.meta.copyWith(fontSize: 12.5)),
                      const SizedBox(height: Space.x3),
                      if (r.locked)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: Pill(label: r.defaultRule.label(lists), icon: Icons.lock_outline),
                        )
                      else
                        ChoiceSegments<ExecutionRule>(
                          options: ExecutionRule.values,
                          value: ExecutionRule.fromWire(s.draft.exec[r.key]) ?? r.defaultRule,
                          labelOf: (x) => x.label(lists),
                          isAllowed: r.allowed.contains,
                          onChanged: (x) => c.edit((d) => d.copyWith(exec: {...d.exec, r.key: x.wire})),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        FormNote(
          icon: Icons.balance_outlined,
          text:
              'Floors the ${terms.matter} cannot lower: external communication always needs a named ${lists.lawyer}, and legally consequential actions are never executed by Lisa. The server enforces both, whatever is chosen here.',
        ),
      ],
    );
  }
}

const _examples = [
  'Complete buy-side diligence on the target’s commercial contracts, identify every change-of-control and assignment consent, and prepare the diligence memo and consent matrix for partner review before signing.',
  'Review the supply and distribution agreements against our playbook and produce an issue register with recommended positions.',
  'Track every signing and closing condition in the record and draft the consent request letters to counterparties.',
];

/// Page 5: the outcome Lisa works toward, the target date and the deal facts.
class ObjectiveStep extends ConsumerStatefulWidget {
  const ObjectiveStep({super.key});

  @override
  ConsumerState<ObjectiveStep> createState() => _ObjectiveStepState();
}

class _ObjectiveStepState extends ConsumerState<ObjectiveStep> {
  bool? _dealOpen;

  Future<void> _pickDate(String current) async {
    final now = DateTime.now();
    final initial = CalendarDay.tryParse(current)?.toLocal() ?? now;
    final picked = await showAdaptiveDate(
      context,
      initialDate: initial,
      firstDate: DateTime(now.year - 5),
      lastDate: DateTime(now.year + 10),
      helpText: 'Target date',
    );
    if (picked == null) return;
    ref.read(newMatterProvider.notifier).edit((d) => d.copyWith(targetDate: isoDay(picked)));
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(newMatterProvider);
    final dv = ref.watch(newMatterDirectoryProvider);
    final lists = ref.watch(newMatterListsProvider);
    final c = ref.read(newMatterProvider.notifier);
    final marks = liveMarks(s, dv.dir);
    final d = s.draft;
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final anyDeal = dealFields.any((f) => d.dealValue(f).trim().isNotEmpty);
    final dealOpen = _dealOpen ?? anyDeal;
    final day = CalendarDay.tryParse(d.targetDate);

    Widget deal(String field, String label, {String? hint, TextInputType? keyboard}) {
      final f = IntakeField.fromWire(field)!;
      return FieldBlock(
        label: label,
        error: s.errors[field],
        hint: field == 'cc_email' ? 'Lisa can draft to this address. Sending always waits for ${lists.lawyer} approval.' : null,
        mark: marks[f],
        child: SyncedTextField(
          key: Key('new-matter-$field'),
          value: d.dealValue(field),
          hint: hint,
          keyboardType: keyboard,
          capitalization: keyboard == TextInputType.emailAddress ? TextCapitalization.none : TextCapitalization.words,
          invalid: s.errors.containsKey(field),
          onChanged: (v) => c.edit((x) => x.withDeal(field, v)),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const StepHeading(title: 'Objective', lede: 'State the outcome, not the steps; Lisa proposes a plan, and nothing runs until the team approves it.'),
        FieldBlock(
          label: 'Objective',
          error: s.errors['objective'],
          hint: 'Optional. You can give Lisa the objective later, from the ${terms.matter}.',
          mark: marks[IntakeField.objective],
          child: SyncedTextField(
            key: const Key('new-matter-objective'),
            value: d.objective,
            minLines: 4,
            maxLines: 10,
            maxLength: 4000,
            hint: 'What outcome should Lisa help the team achieve?',
            invalid: s.errors.containsKey('objective'),
            onChanged: (v) => c.edit((x) => x.copyWith(objective: v)),
          ),
        ),
        if (d.objective.isEmpty) ...[
          Text('For example', style: text.meta),
          const SizedBox(height: 4),
          for (final ex in _examples)
            InkWell(
              borderRadius: BorderRadius.circular(8),
              onTap: () => c.edit((x) => x.copyWith(objective: ex)),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text('“$ex”', style: text.meta.copyWith(fontSize: 13.5)),
              ),
            ),
          const SizedBox(height: 18),
        ],
        FieldBlock(
          label: 'Target date',
          hint: 'Signing, closing or delivery.',
          mark: marks[IntakeField.targetDate],
          child: Row(
            children: [
              Expanded(
                child: Semantics(
                  button: true,
                  label: 'Target date: ${day == null ? 'none' : calendarDayLabel(day)}',
                  excludeSemantics: true,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(10),
                    onTap: () => _pickDate(d.targetDate),
                    child: Container(
                      constraints: const BoxConstraints(minHeight: kMinTouchTarget + 4),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        color: Theme.of(context).colorScheme.surfaceContainerLowest,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: status.border),
                      ),
                      child: Row(
                        children: [
                          Icon(Icons.event_outlined, size: 18, color: status.mutedFg),
                          const SizedBox(width: 8),
                          Text(
                            day == null ? 'Choose a date' : calendarDayLabel(day),
                            style: day == null ? text.body.copyWith(color: status.mutedFg) : text.body,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              if (day != null)
                IconButton(
                  tooltip: 'Clear the target date',
                  onPressed: () => c.edit((x) => x.copyWith(targetDate: '')),
                  icon: const Icon(Icons.close_rounded),
                ),
            ],
          ),
        ),
        DecoratedBox(
          decoration: BoxDecoration(
            border: Border.all(color: status.border),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                button: true,
                expanded: dealOpen,
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () => setState(() => _dealOpen = !dealOpen),
                  child: Container(
                    constraints: const BoxConstraints(minHeight: kMinTouchTarget + 8),
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    child: Row(
                      children: [
                        Text('Deal facts', style: text.body.weight(500)),
                        const SizedBox(width: 8),
                        Text('Optional', style: text.meta),
                        const Spacer(),
                        Text(dealOpen ? 'Hide' : 'Add', style: text.meta),
                      ],
                    ),
                  ),
                ),
              ),
              if (dealOpen)
                Container(
                  padding: const EdgeInsets.fromLTRB(14, 16, 14, 0),
                  decoration: BoxDecoration(
                    border: Border(top: BorderSide(color: status.border)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      deal('buyer', 'Buyer'),
                      deal('target', 'Target'),
                      deal('seller', 'Seller'),
                      deal('price', 'Price', hint: lists.code == 'IN' ? '₹ 3,400 crore' : '\$412 million'),
                      deal('structure', 'Structure', hint: 'Stock purchase of 100% of the equity, change of control of the target'),
                      deal('signing_date', 'Signing date', hint: lists.code == 'IN' ? '12 May 2027' : 'May 12, 2027'),
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Text('COUNTERPARTY COUNSEL', style: text.section),
                      ),
                      deal('cc_name', 'Name'),
                      deal('cc_firm', 'Firm'),
                      deal('cc_email', 'Email', keyboard: TextInputType.emailAddress),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
