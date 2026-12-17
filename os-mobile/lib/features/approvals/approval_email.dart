import 'package:flutter/material.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../data/approval_display.dart';
import '../../ui/pill.dart';
import '../../ui/section_title.dart';
import '../../ui/tone.dart';
import 'approvals_data.dart';

/// The email an approval would send, exactly as it will go. While the approval
/// is pending the lawyer can edit the recipients, subject and body first; the
/// changes go with the approval as `edits`.
class ApprovalEmail extends StatelessWidget {
  const ApprovalEmail({
    super.key,
    required this.pending,
    required this.editing,
    required this.edited,
    required this.original,
    required this.to,
    required this.cc,
    required this.subject,
    required this.body,
    required this.toFocus,
    required this.onEdit,
    required this.onCancel,
    required this.onChanged,
    this.redrafted = false,
    this.onUseLisas,
    this.onKeepMine,
  });

  final bool pending;
  final bool editing;
  final bool edited;

  /// The email as it is stored now (what Approve sends when nothing is edited).
  final EmailDraft original;
  final TextEditingController to;
  final TextEditingController cc;
  final TextEditingController subject;
  final TextEditingController body;
  final FocusNode toFocus;
  final VoidCallback onEdit;

  /// Leaves editing and puts the stored email back.
  final VoidCallback onCancel;
  final VoidCallback onChanged;

  /// Lisa changed the stored email while the lawyer was editing it.
  final bool redrafted;
  final VoidCallback? onUseLisas;
  final VoidCallback? onKeepMine;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final draftTo = recipientState(splitRecipients(editing ? to.text : original.to));

    Widget? action;
    if (editing) {
      action = Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (edited) const Pill(label: 'Edited by you', tone: Tone.judgment),
          TextButton(onPressed: onCancel, child: Text(edited ? 'Discard edits' : 'Cancel')),
        ],
      );
    } else if (pending) {
      action = TextButton.icon(onPressed: onEdit, icon: const Icon(Icons.edit_outlined, size: 16), label: const Text('Edit'));
    }

    Widget toProblem() => Padding(
      padding: const EdgeInsets.only(top: 2, bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ExcludeSemantics(
            child: Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(Icons.warning_amber_rounded, size: 14, color: status.blocked),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: Text(
              draftTo.status == RecipientStatus.missing
                  ? 'Recipient required: enter at least one email address.'
                  : 'Not a usable address: ${draftTo.invalid.join(', ')}',
              style: text.meta.copyWith(color: status.blocked).weight(500),
            ),
          ),
        ],
      ),
    );

    final InputDecoration bare = const InputDecoration(
      isDense: true,
      border: InputBorder.none,
      enabledBorder: InputBorder.none,
      focusedBorder: InputBorder.none,
      filled: false,
      contentPadding: EdgeInsets.symmetric(vertical: 11),
    );

    final rows = <Widget>[
      _FieldRow(
        label: 'To',
        field: editing,
        child: editing
            ? Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextField(
                    controller: to,
                    focusNode: toFocus,
                    keyboardType: TextInputType.emailAddress,
                    autocorrect: false,
                    decoration: bare.copyWith(hintText: 'Recipient required'),
                    style: text.body,
                    onChanged: (_) => onChanged(),
                  ),
                  if (draftTo.status != RecipientStatus.ok) toProblem(),
                ],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (original.to.isNotEmpty) Text(original.to, style: text.body),
                  if (draftTo.status != RecipientStatus.ok)
                    pending
                        ? Row(
                            children: [
                              Expanded(child: toProblem()),
                              TextButton(onPressed: onEdit, child: const Text('Add recipient')),
                            ],
                          )
                        : Text('No recipient', style: text.body.copyWith(color: status.blocked).weight(500)),
                ],
              ),
      ),
      _FieldRow(
        label: 'Cc',
        field: editing,
        child: editing
            ? TextField(
                controller: cc,
                keyboardType: TextInputType.emailAddress,
                autocorrect: false,
                decoration: bare.copyWith(hintText: 'Optional'),
                style: text.body,
                onChanged: (_) => onChanged(),
              )
            : Text(original.cc.isEmpty ? 'None' : original.cc, style: original.cc.isEmpty ? text.meta : text.body),
      ),
      _FieldRow(
        label: 'Subject',
        field: editing,
        child: editing
            ? TextField(
                controller: subject,
                decoration: bare,
                style: text.body.weight(500),
                textCapitalization: TextCapitalization.sentences,
                onChanged: (_) => onChanged(),
              )
            : Text(original.subject, style: text.body.weight(500)),
      ),
    ];

    final bodyStyle = text.body.copyWith(fontFamily: AppText.serifFamily, fontSize: 16, height: 1.6);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionTitle('The email', action: action),
        if (editing && redrafted)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Semantics(
              liveRegion: true,
              child: Container(
                padding: const EdgeInsets.fromLTRB(12, 10, 8, 4),
                decoration: BoxDecoration(color: status.judgmentSoft, borderRadius: BorderRadius.circular(10)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text('Lisa changed this email. Review her version.', style: text.body.copyWith(color: status.judgment).weight(500)),
                    Text('Choose which version to approve.', style: text.meta),
                    Wrap(
                      alignment: WrapAlignment.end,
                      children: [
                        TextButton(onPressed: onKeepMine, child: const Text('Keep mine')),
                        TextButton(onPressed: onUseLisas, child: const Text("Use Lisa's version")),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        DecoratedBox(
          decoration: BoxDecoration(
            color: scheme.surfaceContainerLowest,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: status.border),
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final r in rows) ...[r, Divider(height: 1, thickness: 1, color: status.border)],
                Container(
                  color: status.paper,
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
                  child: editing
                      ? TextField(
                          controller: body,
                          decoration: bare.copyWith(contentPadding: EdgeInsets.zero),
                          style: bodyStyle,
                          minLines: 8,
                          maxLines: null,
                          keyboardType: TextInputType.multiline,
                          textCapitalization: TextCapitalization.sentences,
                          onChanged: (_) => onChanged(),
                        )
                      : SelectableText(original.body, style: bodyStyle),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _FieldRow extends StatelessWidget {
  const _FieldRow({required this.label, required this.child, this.field = false});

  final String label;
  final Widget child;

  /// The child is a text field, which brings its own vertical padding.
  final bool field;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 44),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 64,
              child: Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(label, style: text.meta.copyWith(fontSize: 12.5)),
              ),
            ),
            Expanded(
              child: Padding(
                padding: EdgeInsets.symmetric(vertical: field ? 1 : 12),
                child: child,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
