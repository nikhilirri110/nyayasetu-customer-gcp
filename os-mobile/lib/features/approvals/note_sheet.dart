import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../ui/sheet.dart';
import 'approvals_data.dart';

/// Asks for the note that goes with Return or Reject. Return needs one (it is
/// what Lisa redrafts from); a reason for rejecting is optional. Completes with
/// the note, or null when the lawyer backs out.
abstract final class DecisionNoteSheet {
  static Future<String?> show(BuildContext context, Decision decision, {String initial = ''}) => AppSheet.show<String>(
    context,
    useRootNavigator: true,
    title: decision == Decision.returnToLisa ? 'Return to Lisa' : 'Reject',
    child: _NoteForm(decision: decision, initial: initial),
  );
}

class _NoteForm extends StatefulWidget {
  const _NoteForm({required this.decision, required this.initial});

  final Decision decision;
  final String initial;

  @override
  State<_NoteForm> createState() => _NoteFormState();
}

class _NoteFormState extends State<_NoteForm> {
  late final _note = TextEditingController(text: widget.initial);

  bool get _required => widget.decision == Decision.returnToLisa;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final ready = !_required || _note.text.trim().isNotEmpty;
    final reject = widget.decision == Decision.reject;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _note,
          autofocus: true,
          minLines: 3,
          maxLines: 6,
          inputFormatters: [LengthLimitingTextInputFormatter(4000)],
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(
            labelText: _required ? 'What should Lisa change?' : 'Reason for rejecting (optional)',
            hintText: _required ? 'For example: soften the second paragraph and ask for a reply within 5 business days.' : null,
            alignLabelWithHint: true,
          ),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: ready ? () => Navigator.of(context).pop(_note.text.trim()) : null,
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(kDecisionButtonHeight), backgroundColor: reject ? status.blocked : null),
          child: Text(_required ? 'Return to Lisa' : 'Reject'),
        ),
        const SizedBox(height: 8),
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          style: TextButton.styleFrom(minimumSize: const Size.fromHeight(kMinTouchTarget)),
          child: const Text('Cancel'),
        ),
      ],
    );
  }
}
