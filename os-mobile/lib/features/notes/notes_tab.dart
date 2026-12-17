import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../journey/journey_logic.dart' show dayMonthYear, outcomeLabels;
import '../matter_tabs/tab_kit.dart';
import '../settings/settings_common.dart' show pushPage;
import '../today/today_common.dart';
import 'note_editor.dart';
import 'note_markdown.dart';
import 'notes_data.dart';

/// Notes: the advocate's own notes on the matter, newest first, searchable,
/// pinnable to the journey (spec section 7). Older hearing notes show here as
/// hearing notes.
class NotesTab extends ConsumerStatefulWidget {
  const NotesTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<NotesTab> createState() => _NotesTabState();
}

class _NotesTabState extends ConsumerState<NotesTab> {
  final _search = TextEditingController();

  @override
  void initState() {
    super.initState();
    _search.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final data = ref.watch(matterNotesProvider(widget.matterId));
    final notes = searchNotes(data.notes, _search.text);
    return TabList(
      waitFor: matterNotesQuery(widget.matterId),
      children: [
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: TextField(
                key: const Key('notes-search'),
                controller: _search,
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: 'Search notes', isDense: true),
              ),
            ),
            const SizedBox(width: 8),
            FilledButton.icon(
              key: const Key('notes-new'),
              style: FilledButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
              onPressed: () => pushPage<void>(context, NoteScreen(matterId: widget.matterId)),
              icon: const Icon(Icons.add, size: 18),
              label: const Text('New'),
            ),
          ],
        ),
        const SizedBox(height: Space.stack),
        if (data.error != null)
          FailedLine(error: data.error!)
        else if (data.loading && data.notes.isEmpty)
          const SectionSkeleton(rows: 3)
        else if (notes.isEmpty)
          QuietLine(_search.text.trim().isEmpty ? 'No notes yet. Write one, add photos, or dictate.' : 'No note matches that.')
        else
          TodayCard(children: [for (final n in notes) _NoteRow(note: n, matterId: widget.matterId)]),
      ],
    );
  }
}

class _NoteRow extends StatelessWidget {
  const _NoteRow({required this.note, required this.matterId});

  final MatterNote note;
  final String matterId;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final n = note;
    final when = n.heldDay != null ? dayMonthYear(n.heldDay!) : shortDateAt(n.created);
    final pictures = attachmentRefs(n.body).where(isImageName).length;
    return TodayRowTap(
      key: Key('note-${n.id}'),
      onTap: () => pushPage<void>(context, NoteScreen(matterId: matterId, note: n)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 6,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Pill(label: n.kind.label, tone: n.kind == MatterNoteKind.idea ? Tone.judgment : (n.kind == MatterNoteKind.hearing ? Tone.primary : Tone.muted)),
              if (n.pinned) const Pill(label: 'On the journey', icon: Icons.push_pin_outlined, tone: Tone.ok),
              Text(when, style: text.meta.copyWith(fontSize: 12.5)),
            ],
          ),
          const SizedBox(height: 4),
          Text(n.headline, style: text.body.weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
          if (n.outcomes.isNotEmpty) Text(outcomeLabels(n.outcomes), style: text.meta.copyWith(fontSize: 13)),
          if (pictures > 0 || n.files.isNotEmpty)
            Text(
              [if (pictures > 0) pictures == 1 ? '1 picture' : '$pictures pictures', if (n.files.length > pictures) '${n.files.length - pictures} other files'].join(' · '),
              style: text.meta.copyWith(fontSize: 12.5, color: status.mutedFg),
            ),
        ],
      ),
    );
  }
}

/// One note: write or edit it in the rich editor, pin it to the journey, or delete it.
class NoteScreen extends ConsumerStatefulWidget {
  const NoteScreen({super.key, required this.matterId, this.note, this.kind = MatterNoteKind.note});

  final String matterId;
  final MatterNote? note;
  final MatterNoteKind kind;

  @override
  ConsumerState<NoteScreen> createState() => _NoteScreenState();
}

class _NoteScreenState extends ConsumerState<NoteScreen> {
  late final NoteDraft _draft = NoteDraft(markdown: widget.note?.body ?? '', note: widget.note);
  late final _title = TextEditingController(text: widget.note?.title ?? '');
  late MatterNoteKind _kind = widget.note?.kind ?? widget.kind;
  late bool _pinned = widget.note?.pinned ?? false;
  var _busy = false;

  bool get _readOnly => widget.note?.legacy ?? false;

  @override
  void dispose() {
    _draft.dispose();
    _title.dispose();
    super.dispose();
  }

  OsApi get _api => ref.read(osApiProvider);

  Future<void> _save() async {
    if (_busy) return;
    if (_draft.isEmpty && _title.text.trim().isEmpty) {
      AppToast.show(context, 'Write something first.', tone: ToastTone.error);
      return;
    }
    setState(() => _busy = true);
    try {
      final n = widget.note;
      if (n == null) {
        await createNote(_api, widget.matterId, kind: _kind, title: _title.text, body: _draft.markdown, files: _draft.newFiles);
      } else {
        await noteAction(_api, widget.matterId, n.id, 'update', title: _title.text.trim(), body: _draft.markdown, add: _draft.newFiles, remove: _draft.removedFiles);
      }
      if (!mounted) return;
      AppToast.show(context, 'Note saved', tone: ToastTone.success);
      Navigator.of(context).maybePop();
    } catch (e) {
      if (mounted) showFailure(context, e, 'Not saved. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _more() async {
    final n = widget.note;
    if (n == null) return;
    final pick = await showAdaptiveMenu(
      context,
      actions: [
        SheetAction('pin', _pinned ? Icons.push_pin : Icons.push_pin_outlined, _pinned ? 'Take off the journey' : 'Pin to the journey', symbol: _pinned ? 'pin.slash' : 'pin'),
        const SheetAction('delete', Icons.delete_outline_rounded, 'Delete note', destructive: true, symbol: 'trash'),
      ],
    );
    if (!mounted || pick == null) return;
    if (pick == 'delete') {
      final yes = await confirmSheet(context, title: 'Delete this note?', body: 'It is hidden from the ${terms.matter}. Your firm keeps a copy for its records.', confirmLabel: 'Delete', destructive: true);
      if (!yes || !mounted) return;
    }
    setState(() => _busy = true);
    try {
      final action = pick == 'delete' ? 'delete' : (_pinned ? 'unpin' : 'pin');
      await noteAction(_api, widget.matterId, n.id, action);
      if (!mounted) return;
      if (action == 'delete') {
        AppToast.show(context, 'Note deleted', tone: ToastTone.success);
        Navigator.of(context).maybePop();
      } else {
        setState(() => _pinned = action == 'pin');
        AppToast.show(context, _pinned ? 'Pinned to the journey' : 'Taken off the journey', tone: ToastTone.success);
      }
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final n = widget.note;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Scaffold(
      appBar: AppBar(
        title: Text(n == null ? 'New note' : (_readOnly ? 'Hearing note' : 'Note'), style: text.title.copyWith(fontSize: 18)),
        actions: [
          if (n != null && !_readOnly) IconButton(key: const Key('note-more'), tooltip: 'More', onPressed: _busy ? null : _more, icon: const Icon(Icons.more_horiz)),
          if (!_readOnly)
            TextButton(key: const Key('note-save'), onPressed: _busy ? null : _save, child: _busy ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Save')),
        ],
      ),
      body: ListView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
        children: [
          if (_readOnly) ...[
            if (n!.heldDay != null) Text('Held ${dayMonthYear(n.heldDay!)}', style: text.meta),
            const SizedBox(height: 8),
            SelectableText(n.body, style: text.body.copyWith(height: 1.5)),
          ] else ...[
            if (n == null)
              SegmentedButton<MatterNoteKind>(
                segments: const [
                  ButtonSegment(value: MatterNoteKind.note, label: Text('Note')),
                  ButtonSegment(value: MatterNoteKind.idea, label: Text('Ideas for the case')),
                ],
                selected: {_kind == MatterNoteKind.hearing ? MatterNoteKind.note : _kind},
                onSelectionChanged: (s) => setState(() => _kind = s.first),
              ),
            const SizedBox(height: Space.stack),
            TextField(key: const Key('note-title'), controller: _title, textCapitalization: TextCapitalization.sentences, maxLength: 200, decoration: const InputDecoration(labelText: 'Title (optional)', counterText: '')),
            const SizedBox(height: Space.stack),
            NoteEditor(draft: _draft, hint: _kind == MatterNoteKind.idea ? 'Law to use, evidence to collect, arguments' : 'Write, add photos, files or a scan, or dictate', minHeight: 220, autofocus: n == null),
            if (_kind == MatterNoteKind.idea) ...[
              const SizedBox(height: 8),
              Text('Marked as your research note: Lisa can use it later when she works on the ${terms.matter}.', style: text.meta),
            ],
          ],
        ],
      ),
    );
  }
}
