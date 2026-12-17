import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/platform_only_screen.dart' show webLauncherProvider;
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/external_link.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matters/matter_picker.dart';
import '../matters/matters_screen.dart' show FilterPill;
import '../matters/shell_matters.dart';
import 'library_common.dart';
import 'library_data.dart';

/// Official texts seeded from government sites start with `Source: https://...`.
String? officialUrl(String text) => RegExp(r'^Source: (https://\S+)').firstMatch(text)?.group(1);

/// Templates and precedents: the firm's own documents. Upload from Files,
/// filter, read, and have Lisa draft from one for a matter.
class DocumentsTab extends ConsumerStatefulWidget {
  const DocumentsTab({super.key});

  @override
  ConsumerState<DocumentsTab> createState() => _DocumentsTabState();
}

class _DocumentsTabState extends ConsumerState<DocumentsTab> {
  final _q = TextEditingController();
  LibraryDocumentKind? _kind;
  String _practice = '';

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _pickKind() async {
    final picked = await showAdaptiveMenu(
      context,
      title: 'Kind',
      actions: [
        SheetAction('', _kind == null ? Icons.check_rounded : Icons.circle_outlined, 'All kinds', checked: _kind == null),
        for (final e in documentKindLabels.entries) SheetAction(e.key.wire, _kind == e.key ? Icons.check_rounded : Icons.circle_outlined, e.value, checked: _kind == e.key),
      ],
    );
    if (picked != null) setState(() => _kind = picked.isEmpty ? null : LibraryDocumentKind.fromWire(picked));
  }

  Future<void> _pickPractice(List<String> practices) async {
    final picked = await showAdaptiveMenu(
      context,
      title: 'Practice',
      actions: [
        SheetAction('', _practice.isEmpty ? Icons.check_rounded : Icons.circle_outlined, 'All practices', checked: _practice.isEmpty),
        for (final p in practices) SheetAction(p, _practice == p ? Icons.check_rounded : Icons.circle_outlined, p, checked: _practice == p),
      ],
    );
    if (picked != null) setState(() => _practice = picked);
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return liveBody<List<RecordModel>>(
      ref.watch(liveListProvider(libraryDocumentsQuery)),
      what: 'templates and precedents',
      onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
      data: (records) {
        final all = [for (final r in records) LibraryDocument.fromRecord(r)];
        final practices = {for (final d in all) if (d.practice.isNotEmpty) d.practice}.toList()..sort();
        final q = _q.text.trim().toLowerCase();
        final rows = [
          for (final d in all)
            if ((_kind == null || d.kind == _kind) && (_practice.isEmpty || d.practice == _practice) && (q.isEmpty || '${d.title} ${d.summary} ${d.practice}'.toLowerCase().contains(q))) d,
        ];
        final filtered = q.isNotEmpty || _kind != null || _practice.isNotEmpty;
        return ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 8, 4),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _q,
                      onChanged: (_) => setState(() {}),
                      textInputAction: TextInputAction.search,
                      decoration: const InputDecoration(hintText: 'Search documents', prefixIcon: Icon(Icons.search_rounded, size: 20)),
                    ),
                  ),
                  const SizedBox(width: 4),
                  TextButton.icon(onPressed: () => UploadSheet.show(context), icon: const Icon(Icons.upload_rounded, size: 18), label: const Text('Upload')),
                ],
              ),
            ),
            SizedBox(
              height: 44,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  FilterPill(label: _kind == null ? 'All kinds' : documentKindLabels[_kind]!, selected: _kind != null, menu: true, onTap: _pickKind),
                  if (practices.isNotEmpty) FilterPill(label: _practice.isEmpty ? 'All practices' : _practice, selected: _practice.isNotEmpty, menu: true, onTap: () => _pickPractice(practices)),
                ],
              ),
            ),
            if (all.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 4),
                child: Text(filtered ? '${rows.length} of ${all.length}' : '${all.length} document${all.length == 1 ? '' : 's'}', style: text.meta.copyWith(fontSize: 13)),
              ),
            if (rows.isEmpty)
              EmptyState(
                icon: Icons.description_outlined,
                title: all.isEmpty ? 'No templates or precedents yet' : 'No documents match',
                body: all.isEmpty ? "Upload the firm's own forms, templates and precedents." : 'Clear a filter to see more.',
              )
            else
              for (final d in rows)
                Semantics(
                  button: true,
                  child: InkWell(
                    onTap: () => pushLibraryPage<void>(context, LibraryDocumentScreen(id: d.id)),
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 60),
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Padding(padding: const EdgeInsets.only(top: 2), child: Icon(Icons.description_outlined, size: 18, color: status.mutedFg)),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(d.title, style: text.body.copyWith(fontSize: 15).weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
                                const SizedBox(height: 2),
                                Text(
                                  d.summary.isNotEmpty ? d.summary : [documentKindLabels[d.kind] ?? '', d.practice].where((s) => s.isNotEmpty).join(' · '),
                                  style: text.meta.copyWith(fontSize: 13),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                const SizedBox(height: 2),
                                Text([documentKindLabels[d.kind] ?? '', if (d.created != null) agoAt(d.created)].where((s) => s.isNotEmpty).join(' · '), style: text.meta.copyWith(fontSize: 12)),
                              ],
                            ),
                          ),
                          if (!d.approved) ...[const SizedBox(width: 8), const Pill(label: 'Pending', tone: Tone.judgment)],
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

/// "Upload to the library": files from Files (Word, PDF, text), their kind and
/// practice, and whether Lisa writes a two-sentence summary.
abstract final class UploadSheet {
  static Future<void> show(BuildContext context) =>
      AppSheet.show<void>(context, useRootNavigator: true, title: 'Upload to the library', child: const _UploadForm());
}

class _UploadForm extends ConsumerStatefulWidget {
  const _UploadForm();

  @override
  ConsumerState<_UploadForm> createState() => _UploadFormState();
}

class _UploadFormState extends ConsumerState<_UploadForm> {
  var _files = <UploadFile>[];
  var _problems = <String>[];
  var _kind = LibraryDocumentKind.template;
  final _practice = TextEditingController();
  var _summarize = true;
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _practice.dispose();
    super.dispose();
  }

  Future<void> _choose() async {
    final picked = await pickLibraryFiles(context, ref);
    if (picked == null || !mounted) return;
    setState(() {
      _files = picked.ok.take(20).toList();
      _problems = [...picked.problems, if (picked.ok.length > 20) 'Up to 20 files at a time; the first 20 are kept.'];
      _error = null;
    });
  }

  Future<void> _submit() async {
    if (_busy || _files.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final n = await ref.read(libraryActionsProvider).uploadDocuments(_files, kind: _kind.wire, practice: _practice.text.trim(), summarize: _summarize);
      if (!mounted) return;
      HapticFeedback.lightImpact();
      AppToast.show(context, 'Added $n document${n == 1 ? '' : 's'}', tone: ToastTone.success);
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e is ApiError ? e.message : 'Not uploaded. Try again.';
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
        Text('Word, PDF or text, up to 50 MB each. Lisa reads the text so it can draft from it.', style: text.meta.copyWith(fontSize: 14)),
        const SizedBox(height: Space.stack),
        Align(
          alignment: Alignment.centerLeft,
          child: OutlinedButton.icon(onPressed: _busy ? null : _choose, icon: const Icon(Icons.folder_open_outlined, size: 18), label: Text(_files.isEmpty ? 'Choose files' : 'Choose other files')),
        ),
        for (final f in _files)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(children: [Icon(Icons.description_outlined, size: 16, color: status.mutedFg), const SizedBox(width: 6), Expanded(child: Text(f.name, style: text.body.copyWith(fontSize: 14)))]),
          ),
        for (final p in _problems)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(padding: const EdgeInsets.only(top: 2), child: Icon(Icons.block_rounded, size: 15, color: status.blocked)),
                const SizedBox(width: 6),
                Expanded(child: Text(p, style: text.meta.copyWith(fontSize: 13.5, color: status.blocked))),
              ],
            ),
          ),
        const SizedBox(height: 14),
        Text('Kind', style: text.meta.copyWith(fontSize: 13).weight(500)),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 4,
          children: [
            for (final e in documentKindLabels.entries)
              ChoiceChip(label: Text(e.value), selected: _kind == e.key, onSelected: _busy ? null : (_) => setState(() => _kind = e.key)),
          ],
        ),
        const SizedBox(height: Space.stack),
        TextField(controller: _practice, enabled: !_busy, decoration: const InputDecoration(labelText: 'Practice', hintText: 'For example, Corporate or M&A')),
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _summarize,
          onChanged: _busy ? null : (v) => setState(() => _summarize = v ?? false),
          title: Text('Two-sentence summary by Lisa (slower)', style: text.body.copyWith(fontSize: 14)),
        ),
        if (_busy)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              _summarize ? 'Reading ${_files.length} document${_files.length == 1 ? '' : 's'} and writing summaries' : 'Reading ${_files.length} document${_files.length == 1 ? '' : 's'}',
              style: text.meta.copyWith(fontSize: 13.5),
            ),
          ),
        if (_error != null)
          Padding(padding: const EdgeInsets.only(bottom: 8), child: Semantics(liveRegion: true, child: Text(_error!, style: text.meta.copyWith(color: status.blocked, fontSize: 14)))),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            onPressed: _busy || _files.isEmpty ? null : _submit,
            child: _busy
                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary))
                : Text(_files.isEmpty ? 'Add' : 'Add ${_files.length}'),
          ),
        ),
      ],
    );
  }
}

/// One template or precedent: Lisa's summary, "Draft from this" for a matter,
/// and the document's text. Curators approve or delete it.
class LibraryDocumentScreen extends ConsumerStatefulWidget {
  const LibraryDocumentScreen({super.key, required this.id});

  final String id;

  @override
  ConsumerState<LibraryDocumentScreen> createState() => _LibraryDocumentScreenState();
}

class _LibraryDocumentScreenState extends ConsumerState<LibraryDocumentScreen> {
  final _instruction = TextEditingController();
  String _matter = '';
  var _drafting = false;
  var _busy = false;
  var _showAll = false;
  TemplateDraft? _draft;
  String? _draftError;

  @override
  void dispose() {
    _instruction.dispose();
    super.dispose();
  }

  bool get _canDraft => _matter.isNotEmpty && _instruction.text.trim().length >= 3 && !_drafting;

  Future<void> _runDraft() async {
    if (!_canDraft) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _drafting = true;
      _draft = null;
      _draftError = null;
    });
    try {
      final d = await ref.read(libraryActionsProvider).draft(widget.id, instruction: _instruction.text.trim(), matter: _matter);
      if (!mounted) return;
      setState(() => _draft = d);
    } catch (e) {
      if (!mounted) return;
      setState(() => _draftError = e is ApiError ? e.message : 'Lisa could not draft it. Try again.');
    } finally {
      if (mounted) setState(() => _drafting = false);
    }
  }

  Future<void> _approve(bool on) async {
    setState(() => _busy = true);
    try {
      await ref.read(libraryActionsProvider).approveDocument(widget.id, on);
      if (mounted) AppToast.show(context, on ? 'Approved' : 'Approval withdrawn', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete(String title) async {
    if (!await confirmDelete(context, title)) return;
    setState(() => _busy = true);
    try {
      await ref.read(libraryActionsProvider).deleteDocument(widget.id);
      if (!mounted) return;
      AppToast.show(context, 'Deleted', tone: ToastTone.success);
      Navigator.of(context).maybePop();
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      showFailure(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final value = ref.watch(liveRecordProvider(LiveRecordQuery('library_documents', widget.id)));
    final Widget body;
    if (value.hasValue) {
      body = _content(LibraryDocument.fromRecord(value.value!));
    } else if (value.hasError) {
      final err = value.error;
      body = err is ApiError && err.isForbidden ? const ErrorState.noAccess() : const ErrorState.removed();
    } else {
      body = const SkeletonList(count: 3);
    }
    return LibraryPage(title: 'Template', child: body);
  }

  Widget _content(LibraryDocument d) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final curator = ref.watch(canCurateProvider);
    final matters = ref.watch(shellMattersProvider).live;
    final official = officialUrl(d.text);
    final serif = text.body.copyWith(fontFamily: 'Newsreader', fontSize: 15.5, height: 1.6);
    const cap = 6000;
    final long = d.text.length > cap && !_showAll;
    Widget card(Widget child) => Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: scheme.surfaceContainerLowest, border: Border.all(color: status.border), borderRadius: BorderRadius.circular(12)),
      child: child,
    );
    return ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: EdgeInsets.fromLTRB(16, 8, 16, MediaQuery.paddingOf(context).bottom + 32),
      children: [
        Text(d.title, style: text.display.copyWith(fontSize: 24, height: 1.2), textScaler: headlineScaler(context)),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(
              [documentKindLabels[d.kind] ?? '', d.practice, if (d.chars > 0) '${(d.chars / 1000).round()}k characters'].where((s) => s.isNotEmpty).join(' · '),
              style: text.meta.copyWith(fontSize: 13),
            ),
            if (!d.approved) const Pill(label: 'Pending approval', tone: Tone.judgment),
            if (official != null)
              TextButton.icon(
                onPressed: () => openExternalLink(context, official, siteBase: ref.read(siteProvider).baseUrl, launch: ref.read(webLauncherProvider)),
                icon: const Icon(Icons.open_in_new_rounded, size: 16),
                label: const Text('Official source'),
              ),
          ],
        ),
        if (d.summary.isNotEmpty) ...[const SizedBox(height: Space.stack), Text(d.summary, style: text.body.copyWith(fontSize: 15, height: 1.5))],
        const SizedBox(height: 18),
        card(
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(children: [Icon(Icons.edit_note_rounded, size: 20, color: scheme.primary), const SizedBox(width: 8), Text('Draft from this', style: text.body.copyWith(fontSize: 15).weight(500))]),
              const SizedBox(height: Space.stack),
              MatterField(matters: matters, value: _matter, enabled: !_drafting, label: 'For ${terms.matter}', onChanged: (v) => setState(() => _matter = v)),
              if (_matter.isEmpty)
                Padding(padding: const EdgeInsets.only(top: 6), child: Text('Choose the ${terms.matter} it is for.', style: text.meta.copyWith(fontSize: 12.5))),
              const SizedBox(height: Space.stack),
              TextField(
                controller: _instruction,
                enabled: !_drafting,
                minLines: 3,
                maxLines: 6,
                onChanged: (_) => setState(() {}),
                textCapitalization: TextCapitalization.sentences,
                inputFormatters: [LengthLimitingTextInputFormatter(8000)],
                decoration: const InputDecoration(
                  labelText: 'What should Lisa draft?',
                  alignLabelWithHint: true,
                  hintText: 'For example, adapt for a supplier agreement under New York law, 24-month term',
                ),
              ),
              const SizedBox(height: Space.x3),
              Align(
                alignment: Alignment.centerRight,
                child: FilledButton(
                  onPressed: _canDraft ? _runDraft : null,
                  child: _drafting ? SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary)) : const Text('Draft'),
                ),
              ),
              if (_drafting) Text('Lisa is drafting from "${d.title}"', style: text.meta.copyWith(fontSize: 13.5)),
              if (_draftError != null) Semantics(liveRegion: true, child: Text(_draftError!, style: text.meta.copyWith(color: status.blocked, fontSize: 14))),
              if (_draft != null) ...[
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(child: Text(_draft!.title, style: text.body.copyWith(fontSize: 15).weight(600))),
                    TextButton.icon(onPressed: () => copyToClipboard(context, _draft!.text, 'Draft copied'), icon: const Icon(Icons.copy_rounded, size: 16), label: const Text('Copy')),
                  ],
                ),
                SelectableText(_draft!.text, style: serif),
                if (_draft!.notes.isNotEmpty) ...[
                  const SizedBox(height: Space.x3),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: ToneColors.of(context, Tone.judgment).background, borderRadius: BorderRadius.circular(10)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [for (final n in _draft!.notes) Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Text('•  $n', style: text.body.copyWith(fontSize: 14)))],
                    ),
                  ),
                ],
                const SizedBox(height: 6),
                Text('Not saved to the ${terms.matter}. Copy it into your document, or ask Lisa in the ${terms.matter} to keep it.', style: text.meta.copyWith(fontSize: 12.5)),
              ],
            ],
          ),
        ),
        const SizedBox(height: 18),
        Row(
          children: [
            Expanded(child: Text('DOCUMENT', style: text.section)),
            if (d.text.isNotEmpty) TextButton.icon(onPressed: () => copyToClipboard(context, d.text, 'Text copied'), icon: const Icon(Icons.copy_rounded, size: 16), label: const Text('Copy text')),
          ],
        ),
        card(
          d.text.isEmpty
              ? Text('No text was read from this document.', style: text.meta)
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SelectableText(long ? '${d.text.substring(0, cap)}…' : d.text, style: serif),
                    if (long) TextButton(onPressed: () => setState(() => _showAll = true), child: const Text('Show the whole document')),
                  ],
                ),
        ),
        if (curator) ...[
          const SizedBox(height: 16),
          Row(
            children: [
              TextButton.icon(onPressed: _busy ? null : () => _delete(d.title), icon: const Icon(Icons.delete_outline_rounded, size: 18), label: const Text('Delete')),
              const Spacer(),
              d.approved
                  ? OutlinedButton(onPressed: _busy ? null : () => _approve(false), child: const Text('Withdraw approval'))
                  : FilledButton.icon(onPressed: _busy ? null : () => _approve(true), icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Approve')),
            ],
          ),
        ],
      ],
    );
  }
}
