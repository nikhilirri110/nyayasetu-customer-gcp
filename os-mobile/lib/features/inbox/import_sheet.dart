import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import '../matters/matter_picker.dart';
import 'inbox_data.dart';

/// "Import to a matter": the email and the attachments chosen join the
/// matter's record as sources. Executables, macros and archives never do.
abstract final class ImportSheet {
  static Future<void> show(BuildContext context, {required InboxItem item, required List<Matter> matters, required String defaultMatter}) {
    return AppSheet.show<void>(
      context,
      useRootNavigator: true,
      title: 'Import to a ${terms.matter}',
      child: ImportForm(item: item, matters: matters, defaultMatter: defaultMatter),
    );
  }
}

class ImportForm extends ConsumerStatefulWidget {
  const ImportForm({super.key, required this.item, required this.matters, required this.defaultMatter});

  final InboxItem item;
  final List<Matter> matters;
  final String defaultMatter;

  @override
  ConsumerState<ImportForm> createState() => _ImportFormState();
}

class _ImportFormState extends ConsumerState<ImportForm> {
  late String _matter = widget.matters.any((m) => m.id == widget.defaultMatter) ? widget.defaultMatter : '';
  var _includeEmail = true;
  late final Set<String> _picked = {for (final a in _safe) a.id};
  var _remember = true;
  var _busy = false;
  String? _error;

  List<InboxAttachment> get _safe => [for (final a in widget.item.attachments) if (a.risky.isEmpty) a];

  bool get _ready => _matter.isNotEmpty && (_includeEmail || _picked.isNotEmpty);

  Future<void> _submit() async {
    if (_busy || !_ready) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await ref.read(inboxActionsProvider).email(widget.item.id, {
        'action': 'import',
        'matter': _matter,
        'attachments': [for (final a in _safe) if (_picked.contains(a.id)) a.id],
        'include_email': _includeEmail,
        'remember': _remember,
      });
      if (!mounted) return;
      HapticFeedback.lightImpact();
      final created = r['created'] is List ? (r['created'] as List).length : 0;
      final skipped = r['skipped'] is List ? [for (final s in r['skipped'] as List) '$s'] : const <String>[];
      final head = created > 0 ? '$created item${created == 1 ? '' : 's'} added to the matter.' : 'Nothing new to add.';
      final tail = skipped.isNotEmpty ? ' Skipped: ${skipped.join(', ')}.' : ' Lisa indexes them and reports what changed.';
      // The toast belongs to the app's messenger, so it stays up after the sheet closes.
      AppToast.show(context, '$head$tail', tone: ToastTone.success);
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e is ApiError ? e.message : 'Not imported. Try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final risky = widget.item.attachments.any((a) => a.risky.isNotEmpty);
    Widget check({required bool value, required ValueChanged<bool> onChanged, required Widget title}) => CheckboxListTile(
      contentPadding: EdgeInsets.zero,
      controlAffinity: ListTileControlAffinity.leading,
      value: value,
      onChanged: _busy ? null : (v) => onChanged(v ?? false),
      title: title,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('The email and the files you choose join the ${terms.matter} record. Lisa treats them as untrusted until reviewed.', style: text.meta.copyWith(fontSize: 14)),
        const SizedBox(height: 14),
        MatterField(matters: widget.matters, value: _matter, enabled: !_busy, onChanged: (v) => setState(() => _matter = v)),
        const SizedBox(height: 8),
        check(value: _includeEmail, onChanged: (v) => setState(() => _includeEmail = v), title: Text('The email itself', style: text.body)),
        if (_safe.isNotEmpty) ...[
          Padding(padding: const EdgeInsets.only(top: 6), child: Text('Attachments', style: text.meta.copyWith(fontSize: 13).weight(500))),
          for (final a in _safe)
            check(
              value: _picked.contains(a.id),
              onChanged: (v) => setState(() => v ? _picked.add(a.id) : _picked.remove(a.id)),
              title: Row(
                children: [
                  Expanded(child: Text(a.name, style: text.body, maxLines: 1, overflow: TextOverflow.ellipsis)),
                  const SizedBox(width: 8),
                  Text(fileSize(a.size), style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
                ],
              ),
            ),
        ],
        if (risky) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Executables, macros and archives are never imported.', style: text.meta.copyWith(fontSize: 13))),
        check(value: _remember, onChanged: (v) => setState(() => _remember = v), title: Text('Remember this sender for the ${terms.matter}', style: text.body.copyWith(fontSize: 14))),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 4, bottom: 4),
            child: Semantics(liveRegion: true, child: Text(_error!, style: text.meta.copyWith(color: status.blocked, fontSize: 14))),
          ),
        const SizedBox(height: Space.x3),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            onPressed: _busy || !_ready ? null : _submit,
            child: _busy ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary)) : const Text('Import'),
          ),
        ),
      ],
    );
  }
}
