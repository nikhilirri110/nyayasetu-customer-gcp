import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/sheet.dart';
import '../../app/theme/spacing.dart';
import 'matter_controller.dart';

/// What the server accepted: the plan Lisa is now drafting.
class ObjectiveSent {
  const ObjectiveSent({required this.planId, required this.objective});

  final String planId;
  final String objective;
}

/// The shortest objective the server takes (`objective` min 8 characters).
const int kMinObjectiveLength = 8;
const int kMaxObjectiveLength = 4000;

const _dealExamples = [
  'Prepare the diligence report and keep us ready for signing',
  'Build the consent matrix and draft the consent request letters for my approval',
  'Tell me what changed in the new data-room uploads and update the memo',
];

// Matters that are not transactions (immigration, litigation, family, advisory).
List<String> get _generalExamples => [
  'Get me up to speed: brief this ${terms.matter}, calendar the key dates and flag open items',
  'What is due in the next 30 days, and what is missing from the file?',
  'Draft a status update to the client for my approval',
];

/// "Give Lisa the objective": an outcome in a sentence or two. Lisa answers with
/// a plan, and nothing runs until the lawyer approves it.
abstract final class ObjectiveSheet {
  /// Completes with the accepted objective, or null if the sheet was dismissed.
  static Future<ObjectiveSent?> show(BuildContext context, {required Matter matter}) {
    return AppSheet.show<ObjectiveSent>(
      context,
      useRootNavigator: true,
      title: matter.objective.isEmpty ? 'Give Lisa the objective' : 'Change the objective',
      child: ObjectiveForm(matter: matter),
    );
  }
}

class ObjectiveForm extends ConsumerStatefulWidget {
  const ObjectiveForm({super.key, required this.matter});

  final Matter matter;

  @override
  ConsumerState<ObjectiveForm> createState() => _ObjectiveFormState();
}

class _ObjectiveFormState extends ConsumerState<ObjectiveForm> {
  final _text = TextEditingController();
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  List<String> get _examples {
    final base = widget.matter.deal.buyer.isNotEmpty ? _dealExamples : _generalExamples;
    final current = widget.matter.objective.trim();
    // The matter's own objective is offered first, so it can be picked up and reworded.
    return current.isNotEmpty && !base.contains(current) ? [current, ...base.skip(1)] : base;
  }

  Future<void> _submit() async {
    if (_busy) return;
    final objective = _text.text.trim();
    if (objective.length < kMinObjectiveLength) {
      setState(() => _error = 'Describe the outcome in a sentence.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final planId = await sendObjective(ref, widget.matter.id, objective);
      if (!mounted) return;
      HapticFeedback.lightImpact();
      Navigator.of(context).pop(ObjectiveSent(planId: planId, objective: objective));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e is ApiError ? e.message : 'That did not work. Try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(padding: EdgeInsets.only(top: 2), child: LisaMark(size: 22)),
            const SizedBox(width: 10),
            Expanded(child: Text('She proposes a plan. Nothing runs until you approve it.', style: text.meta.copyWith(fontSize: 14))),
          ],
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _text,
          enabled: !_busy,
          autofocus: true,
          minLines: 4,
          maxLines: 8,
          keyboardType: TextInputType.multiline,
          textCapitalization: TextCapitalization.sentences,
          inputFormatters: [LengthLimitingTextInputFormatter(kMaxObjectiveLength)],
          onChanged: (_) {
            if (_error != null) setState(() => _error = null);
          },
          decoration: const InputDecoration(labelText: 'Objective for Lisa', alignLabelWithHint: true, hintText: 'What should be true when she is done?'),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Semantics(
              liveRegion: true,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(padding: const EdgeInsets.only(top: 2), child: Icon(Icons.error_outline, size: 16, color: status.blocked)),
                  const SizedBox(width: 6),
                  Expanded(child: Text(_error!, style: text.meta.copyWith(color: status.blocked, fontSize: 14))),
                ],
              ),
            ),
          ),
        const SizedBox(height: Space.stack),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            onPressed: _busy ? null : _submit,
            child: _busy
                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary))
                : const Text('Plan it'),
          ),
        ),
        const SizedBox(height: 16),
        Semantics(header: true, child: Text('Or start from'.toUpperCase(), style: text.section)),
        const SizedBox(height: 4),
        for (final ex in _examples)
          InkWell(
            onTap: _busy
                ? null
                : () {
                    _text.value = TextEditingValue(text: ex, selection: TextSelection.collapsed(offset: ex.length));
                    setState(() => _error = null);
                  },
            child: Container(
              constraints: const BoxConstraints(minHeight: kMinTouchTarget),
              alignment: Alignment.centerLeft,
              padding: const EdgeInsets.symmetric(vertical: 10),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
              child: Text(ex, style: text.body.copyWith(fontSize: 14, color: status.mutedFg), maxLines: 3, overflow: TextOverflow.ellipsis),
            ),
          ),
      ],
    );
  }
}
