import 'dart:async';
import 'dart:io';

import 'package:fleather/fleather.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' as mui;
import 'package:pasteboard/pasteboard.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart' show UploadFile;
import '../../core/files/pickers.dart';
import '../../core/pb/pb_client.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart' show MatterNote;
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../voice/dictation.dart';
import 'note_markdown.dart';
import 'notes_data.dart';

/// Reads a picture from the phone's clipboard. Replaced in tests.
typedef ClipboardImageReader = Future<Uint8List?> Function();

final clipboardImageProvider = Provider<ClipboardImageReader>((ref) => () async {
  try {
    return await Pasteboard.image;
  } catch (_) {
    return null;
  }
});

/// One note being written: the rich document, the files added here and not
/// sent yet, and the files already on the note.
class NoteDraft {
  NoteDraft({String markdown = '', this.note}) : editor = FleatherController(document: noteDocument(markdown));

  final FleatherController editor;

  /// The note being edited (its stored files are shown inline); null for a new one.
  final MatterNote? note;

  /// Files added in this editor, by the name the Markdown references.
  final Map<String, UploadFile> pending = {};

  /// Recordings kept with the note (dictation).
  final List<UploadFile> audio = [];

  String get markdown => noteMarkdown(editor.document);

  bool get isEmpty => markdown.trim().isEmpty;

  /// The files to send: the added ones still referenced in the text.
  List<UploadFile> get newFiles {
    final refs = attachmentRefs(markdown).toSet();
    return [for (final e in pending.entries) if (refs.contains(e.key)) e.value];
  }

  /// Stored files the text no longer references (removed in the editor).
  List<String> get removedFiles {
    final n = note;
    if (n == null) return const [];
    final kept = {for (final r in attachmentRefs(markdown)) resolveAttachment(r, n.files)};
    return [for (final f in n.files) if (!kept.contains(f)) f];
  }

  /// Puts [file] where the cursor is: a picture inline, any other file as a
  /// line of its own. Returns the name it is referenced by.
  String attach(UploadFile file) {
    final name = uniqueAttachmentName(file.name, [...pending.keys, ...?note?.files]);
    pending[name] = UploadFile(name: name, path: file.path, bytes: file.bytes);
    final source = '$attachmentScheme$name';
    final embed = isImageName(name) ? BlockEmbed(imageEmbed, data: {'source': source, 'alt': ''}) : BlockEmbed(fileEmbed, data: {'source': source, 'name': file.name});
    final sel = editor.selection;
    final at = sel.isValid ? sel.start.clamp(0, editor.document.length - 1) : editor.document.length - 1;
    editor.replaceText(at, sel.isValid ? (sel.end - sel.start).clamp(0, editor.document.length - 1 - at) : 0, embed, selection: TextSelection.collapsed(offset: at + 2));
    return name;
  }

  /// Puts [text] where the cursor is (dictation).
  void insertText(String text) {
    if (text.trim().isEmpty) return;
    final sel = editor.selection;
    final at = sel.isValid ? sel.start.clamp(0, editor.document.length - 1) : editor.document.length - 1;
    final before = at > 0 ? editor.document.toPlainText().substring(at - 1, at) : '\n';
    final words = (before == ' ' || before == '\n' ? '' : ' ') + text.trim();
    editor.replaceText(at, 0, words, selection: TextSelection.collapsed(offset: at + words.length));
  }

  void dispose() => editor.dispose();
}

/// The rich editor for a note (spec section 7): headings, bold, italic, lists,
/// checklists, links and quotes as you see them; pictures inline; files from
/// the camera, photos, Files or the scanner; paste; dictation.
class NoteEditor extends ConsumerStatefulWidget {
  const NoteEditor({super.key, required this.draft, this.hint = 'Write here', this.minHeight = 140, this.dictation = true, this.keepAudio = false, this.autofocus = false});

  final NoteDraft draft;
  final String hint;
  final double minHeight;
  final bool dictation;

  /// Keep each dictation's recording with the note.
  final bool keepAudio;
  final bool autofocus;

  @override
  ConsumerState<NoteEditor> createState() => _NoteEditorState();
}

class _NoteEditorState extends ConsumerState<NoteEditor> {
  final _dictated = TextEditingController();
  final _focus = FocusNode();

  /// What was last copied from this editor, with its styles.
  Delta? _copiedDelta;
  String? _copiedText;

  FleatherController get _c => widget.draft.editor;

  @override
  void initState() {
    super.initState();
    _c.addListener(_changed);
    _focus.addListener(_changed);
  }

  @override
  void didUpdateWidget(NoteEditor old) {
    super.didUpdateWidget(old);
    if (old.draft != widget.draft) {
      old.draft.editor.removeListener(_changed);
      _c.addListener(_changed);
    }
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _c.removeListener(_changed);
    _dictated.dispose();
    _focus.dispose();
    super.dispose();
  }

  bool _has(ParchmentAttribute a) => _c.getSelectionStyle().containsSame(a);

  void _toggle(ParchmentAttribute a) {
    final on = _has(a);
    _c.formatSelection(on ? a.unset : a);
  }

  void _block(ParchmentAttribute<String> a) {
    _c.formatSelection(_has(a) ? ParchmentAttribute.block.unset : a);
  }

  void _heading(ParchmentAttribute<int> a) {
    _c.formatSelection(_has(a) ? ParchmentAttribute.heading.unset : a);
  }

  Future<void> _link() async {
    final field = TextEditingController(text: 'https://');
    final url = await AppSheet.show<String>(
      context,
      title: 'Link',
      useRootNavigator: true,
      child: Builder(
        builder: (sheet) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(controller: field, autofocus: true, keyboardType: TextInputType.url, autocorrect: false, decoration: const InputDecoration(labelText: 'Address')),
            const SizedBox(height: 16),
            SizedBox(height: kDecisionButtonHeight, child: FilledButton(onPressed: () => Navigator.of(sheet).pop(field.text.trim()), child: const Text('Add link'))),
          ],
        ),
      ),
    );
    field.dispose();
    if (url == null || url.isEmpty || url == 'https://') return;
    if (_c.selection.isCollapsed) {
      final at = _c.selection.start.clamp(0, _c.document.length - 1);
      _c.replaceText(at, 0, url);
      _c.updateSelection(TextSelection(baseOffset: at, extentOffset: at + url.length));
    }
    _c.formatSelection(ParchmentAttribute.link.fromString(url));
  }

  Future<void> _attach() async {
    final pick = await showAdaptiveMenu(
      context,
      title: 'Add to the note',
      actions: const [
        SheetAction('camera', Icons.photo_camera_outlined, 'Take a photo', symbol: 'camera'),
        SheetAction('photos', Icons.photo_library_outlined, 'Photos', symbol: 'photo.on.rectangle'),
        SheetAction('files', Icons.folder_open_outlined, 'Files', symbol: 'folder'),
        SheetAction('scan', Icons.document_scanner_outlined, 'Scan a document', symbol: 'doc.viewfinder'),
        SheetAction('paste', Icons.content_paste_rounded, 'Paste a picture', symbol: 'doc.on.clipboard'),
      ],
    );
    if (pick == null || !mounted) return;
    if (pick == 'paste') {
      await _pasteImage();
      return;
    }
    final pickers = ref.read(pickersProvider);
    try {
      final files = switch (pick) {
        'camera' => await pickers.camera(),
        'photos' => await pickers.photos(),
        'scan' => await pickers.scan(),
        _ => await pickers.files(),
      };
      if (!mounted) return;
      for (final f in files) {
        widget.draft.attach(f);
      }
    } on PickerFailure catch (e) {
      if (mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    }
  }

  Future<bool> _pasteImage({bool quiet = false}) async {
    final bytes = await ref.read(clipboardImageProvider)();
    if (!mounted) return false;
    if (bytes == null || bytes.isEmpty) {
      if (!quiet) AppToast.show(context, 'There is no picture to paste.', tone: ToastTone.error);
      return false;
    }
    widget.draft.attach(UploadFile(name: 'Pasted ${photoStamp(DateTime.now())}.png', bytes: bytes));
    return true;
  }

  /// Copy keeps the styles inside the app; paste takes text, or a picture
  /// when that is what the clipboard holds.
  ClipboardManager get _clipboard => FleatherCustomClipboardManager(
    setData: (data) async {
      _copiedDelta = data.delta;
      _copiedText = data.plainText;
      if (data.plainText != null) await Clipboard.setData(ClipboardData(text: data.plainText!));
    },
    getData: () async {
      final text = (await Clipboard.getData(Clipboard.kTextPlain))?.text;
      if (text != null && text.isNotEmpty) {
        if (text == _copiedText && _copiedDelta != null) return FleatherClipboardData(delta: _copiedDelta, plainText: text);
        return FleatherClipboardData(plainText: text);
      }
      await _pasteImage(quiet: true);
      return null;
    },
  );

  Widget _embed(BuildContext context, EmbedNode node) {
    final type = node.value.type;
    final source = '${node.value.data['source'] ?? ''}';
    if (type == ruleEmbed) return const Divider(height: 24);
    final name = source.startsWith(attachmentScheme) ? source.substring(attachmentScheme.length) : source;
    final local = widget.draft.pending[name];
    if (type == imageEmbed) {
      Widget image;
      if (local != null) {
        image = local.bytes != null ? Image.memory(local.bytes!, fit: BoxFit.contain) : Image.file(File(local.path!), fit: BoxFit.contain);
      } else {
        image = _StoredImage(note: widget.draft.note, source: source, name: name);
      }
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 280),
          child: ClipRRect(borderRadius: BorderRadius.circular(8), child: Semantics(image: true, label: 'Picture $name', child: image)),
        ),
      );
    }
    final label = '${node.value.data['name'] ?? name}';
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(border: Border.all(color: status.border), borderRadius: BorderRadius.circular(8)),
        child: Row(
          children: [
            Icon(Icons.attach_file_rounded, size: 18, color: status.mutedFg),
            const SizedBox(width: 8),
            Expanded(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis)),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    Widget tool(String key, IconData icon, String label, bool on, VoidCallback onTap) => IconButton(
      key: Key('note-tool-$key'),
      tooltip: label,
      isSelected: on,
      style: IconButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), backgroundColor: on ? status.muted : null),
      onPressed: onTap,
      icon: Icon(icon, size: 20),
    );
    return Container(
      decoration: BoxDecoration(border: Border.all(color: status.border), borderRadius: BorderRadius.circular(12), color: Theme.of(context).colorScheme.surfaceContainerLowest),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Row(
              children: [
                tool('attach', Icons.add_photo_alternate_outlined, 'Add a photo, file or scan', false, _attach),
                if (widget.dictation)
                  DictateButton(
                    controller: _dictated,
                    onText: (words) {
                      widget.draft.insertText(words);
                      _dictated.clear();
                    },
                    onAudio: widget.keepAudio ? (path) => widget.draft.audio.add(UploadFile(name: 'Dictation ${photoStamp(DateTime.now())}.m4a', path: path)) : null,
                  ),
                tool('h1', Icons.title_rounded, 'Heading', _has(ParchmentAttribute.h1), () => _heading(ParchmentAttribute.h1)),
                tool('h2', Icons.text_fields_rounded, 'Subheading', _has(ParchmentAttribute.h2), () => _heading(ParchmentAttribute.h2)),
                tool('bold', Icons.format_bold_rounded, 'Bold', _has(ParchmentAttribute.bold), () => _toggle(ParchmentAttribute.bold)),
                tool('italic', Icons.format_italic_rounded, 'Italic', _has(ParchmentAttribute.italic), () => _toggle(ParchmentAttribute.italic)),
                tool('ul', Icons.format_list_bulleted_rounded, 'Bullet list', _has(ParchmentAttribute.block.bulletList), () => _block(ParchmentAttribute.block.bulletList)),
                tool('ol', Icons.format_list_numbered_rounded, 'Numbered list', _has(ParchmentAttribute.block.numberList), () => _block(ParchmentAttribute.block.numberList)),
                tool('cl', Icons.checklist_rounded, 'Checklist', _has(ParchmentAttribute.block.checkList), () => _block(ParchmentAttribute.block.checkList)),
                tool('quote', Icons.format_quote_rounded, 'Quote', _has(ParchmentAttribute.block.quote), () => _block(ParchmentAttribute.block.quote)),
                tool('link', Icons.link_rounded, 'Link', false, _link),
              ],
            ),
          ),
          DictationNotice(controller: _dictated),
          Divider(height: 1, color: status.border),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
            child: Stack(
              children: [
                if (widget.draft.isEmpty && !_focus.hasFocus)
                  IgnorePointer(child: Text(widget.hint, style: AppText.of(context).body.copyWith(color: status.mutedFg))),
                MaterialUiBridge(
                  child: FleatherEditor(
                  controller: _c,
                  focusNode: _focus,
                  autofocus: widget.autofocus,
                  scrollable: false,
                  minHeight: widget.minHeight,
                  embedBuilder: _embed,
                  clipboardManager: _clipboard,
                ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The editor is built on the decoupled Material library (`material_ui`),
/// whose widgets (the checklist box, selection handles) look for its own
/// Material and Theme. This gives them both, in the app's colours.
class MaterialUiBridge extends StatelessWidget {
  const MaterialUiBridge({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final scheme = mui.ColorScheme(
      brightness: s.brightness,
      primary: s.primary,
      onPrimary: s.onPrimary,
      secondary: s.secondary,
      onSecondary: s.onSecondary,
      error: s.error,
      onError: s.onError,
      surface: s.surface,
      onSurface: s.onSurface,
      surfaceContainerHigh: s.surfaceContainerHigh,
      outline: s.outline,
    );
    return mui.Theme(
      data: mui.ThemeData(
        colorScheme: scheme,
        platform: Theme.of(context).platform,
        textSelectionTheme: mui.TextSelectionThemeData(cursorColor: s.primary, selectionColor: s.primary.withValues(alpha: 0.25), selectionHandleColor: s.primary),
      ),
      child: mui.Material(type: mui.MaterialType.transparency, child: child),
    );
  }
}

/// A picture already stored on the note, fetched with a file token.
class _StoredImage extends ConsumerWidget {
  const _StoredImage({required this.note, required this.source, required this.name});

  final MatterNote? note;
  final String source;
  final String name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = StatusColors.of(context);
    Widget missing() => Container(
      height: 80,
      color: status.muted,
      alignment: Alignment.center,
      child: Text(name, style: AppText.of(context).meta),
    );
    if (!source.startsWith(attachmentScheme)) {
      final uri = Uri.tryParse(source);
      if (uri == null || !(uri.scheme == 'https' || uri.scheme == 'http')) return missing();
      return Image.network(source, fit: BoxFit.contain, errorBuilder: (_, _, _) => missing());
    }
    final n = note;
    final stored = n == null ? null : resolveAttachment(name, n.files);
    if (n == null || stored == null) return missing();
    final token = ref.watch(fileTokenProvider).value;
    if (token == null) return missing();
    final url = noteFileUrl(ref.read(pbProvider), n, stored, token);
    return Image.network(url.toString(), fit: BoxFit.contain, errorBuilder: (_, _, _) => missing());
  }
}
