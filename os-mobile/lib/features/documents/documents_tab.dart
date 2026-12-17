import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart' show UploadFile;
import '../../core/api/api_error.dart';
import '../../core/files/pickers.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart' show liveListProvider;
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/status_dot.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import '../../app/theme/spacing.dart';
import '../matters/matter_controller.dart' show matterIssuesProvider;
import '../matters/matter_ui.dart' show countOf;
import 'document_actions.dart';
import 'document_detail.dart';
import 'documents_data.dart';
import 'drive_import.dart';
import 'upload_controller.dart';
import 'upload_rows.dart';

/// The Documents tab: the matter record. Every document with where it stands,
/// folders and search, and the one action that matters on a phone: add more
/// (Files, Photos, Camera, Scan, Google Drive).
class DocumentsTab extends ConsumerStatefulWidget {
  const DocumentsTab({super.key, required this.matterId, this.doc});

  final String matterId;

  /// A document the link points at (`?doc=`): its page opens over the list.
  final String? doc;

  @override
  ConsumerState<DocumentsTab> createState() => _DocumentsTabState();
}

class _DocumentsTabState extends ConsumerState<DocumentsTab> {
  String? _folder;
  var _query = '';
  final _search = TextEditingController();
  String? _linkedDoc;

  @override
  void initState() {
    super.initState();
    _openLinked();
  }

  @override
  void didUpdateWidget(DocumentsTab old) {
    super.didUpdateWidget(old);
    if (old.doc != widget.doc) _openLinked();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  /// A link to a document opens its page once, over the list.
  void _openLinked() {
    final doc = widget.doc;
    if (doc == null || doc.isEmpty || doc == _linkedDoc) return;
    _linkedDoc = doc;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(DocumentDetail.show(context, matterId: widget.matterId, sourceId: doc));
    });
  }

  /// Whether "Google Drive" is offered (read in [build], which keeps the connections loaded).
  var _driveOn = false;

  Future<void> _refresh() async {
    ref.read(liveRefreshProvider.notifier).refreshAll();
    try {
      await Future.wait([
        ref.read(liveListProvider(matterDocumentsQuery(widget.matterId)).future),
        Future<void>.delayed(const Duration(milliseconds: 600)),
      ]).timeout(const Duration(seconds: 6));
    } catch (_) {
      // Offline or slow: whatever arrives later still shows.
    }
  }

  Future<void> _add() async {
    final choice = await chooseAddSource(context, drive: _driveOn);
    if (choice == null || !mounted) return;
    if (choice == AddSource.drive) {
      final result = await DriveImportScreen.show(context, widget.matterId);
      if (!mounted || result == null) return;
      if (result.error != null) {
        AppToast.show(context, result.error!, tone: ToastTone.error);
      } else if (result.count > 0) {
        AppToast.show(context, addedMessage(result.count), tone: ToastTone.success);
      }
      return;
    }
    final pickers = ref.read(pickersProvider);
    final List<UploadFile> files;
    try {
      files = switch (choice) {
        AddSource.files => await pickers.files(),
        AddSource.photos => await pickers.photos(),
        AddSource.camera => await pickers.camera(),
        _ => await pickers.scan(),
      };
    } on PickerFailure catch (e) {
      if (mounted) AppToast.show(context, e.message, tone: ToastTone.error);
      return;
    }
    if (files.isEmpty) return;
    final controller = ref.read(uploadControllerProvider.notifier);
    final created = await controller.upload(widget.matterId, files, folder: _folder ?? 'uploads');
    if (mounted && created.isNotEmpty) AppToast.show(context, addedMessage(created.length), tone: ToastTone.success);
  }

  Future<void> _showActions(Source s, List<Source> all) async {
    final me = ref.read(meProvider);
    final canDelete = canDeleteDocument(me, s);
    final newer = newerVersion(all, s);
    final action = await showAdaptiveMenu(
      context,
      title: dedash(s.displayName),
      actions: [
        if (s.file.isNotEmpty) const SheetAction('open', Icons.open_in_new, 'Open file', symbol: 'arrow.up.forward.app'),
        const SheetAction('details', Icons.description_outlined, 'Details and versions', symbol: 'info.circle'),
        if (s.file.isNotEmpty && isWordFile(s) && newer == null)
          const SheetAction('version', Icons.upload_file_outlined, 'Upload new version', symbol: 'arrow.up.doc'),
        if (canDelete) const SheetAction('delete', Icons.delete_outline, 'Delete', destructive: true, symbol: 'trash'),
      ],
    );
    if (!mounted || action == null) return;
    switch (action) {
      case 'open':
        await openDocumentFile(context, ref, s.id);
      case 'details':
        await DocumentDetail.show(context, matterId: widget.matterId, sourceId: s.id);
      case 'version':
        await uploadNewVersion(context, ref, matterId: widget.matterId, source: s);
      case 'delete':
        await deleteDocument(context, ref, matterId: widget.matterId, source: s, all: all);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final me = ref.watch(meProvider);
    _driveOn = me != null && driveAvailable(ref.watch(myConnectorsProvider(me.id)));
    final part = ref.watch(matterDocumentsProvider(widget.matterId));
    final removed = ref.watch(removedDocumentsProvider);
    final issues = ref.watch(matterIssuesProvider(widget.matterId));
    final all = [
      for (final s in part.data)
        if (!removed.contains(s.id)) s,
    ];
    final latest = latestDocuments(all);
    final counts = issueCountsBySource(issues.data);
    final folders = <String, int>{};
    for (final s in latest) {
      final f = s.folder.isEmpty ? 'uploads' : s.folder;
      folders[f] = (folders[f] ?? 0) + 1;
    }
    final folderKeys = folders.keys.toList()..sort();
    // A folder that no longer holds anything falls back to all of them.
    final folder = _folder != null && folders.containsKey(_folder) ? _folder : null;
    final shown = filterDocuments(latest, folder: folder, query: _query);
    final inFlight = latest.where((s) => isInProgress(s.status)).length;
    final bottom = MediaQuery.paddingOf(context).bottom;
    final loadingFirst = part.loading && all.isEmpty;
    final failedFirst = part.failed && all.isEmpty;

    Widget body;
    if (loadingFirst) {
      body = const _DocumentsSkeleton();
    } else if (failedFirst) {
      final e = part.error;
      body = ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          if (e is ApiError && e.kind == ApiErrorKind.forbidden)
            const ErrorState.noAccess()
          else
            ErrorState(
              title: "Couldn't load the documents",
              message: e is ApiError ? e.message : null,
              onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
            ),
        ],
      );
    } else {
      body = RefreshIndicator.adaptive(
        onRefresh: withRefreshHaptic(_refresh),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: EdgeInsets.fromLTRB(16, 4, 16, 96 + bottom),
          children: [
            UploadRows(matterId: widget.matterId),
            if (latest.isEmpty)
              EmptyState(
                icon: Icons.inbox_outlined,
                title: 'No documents yet',
                body: 'Add the data room or a few files. Lisa reads and reviews each one against the ${terms.matter}.',
              )
            else ...[
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    Text(countOf(latest.length, 'document'), style: text.meta.copyWith(fontSize: 13.5)),
                    if (inFlight > 0) ...[
                      const SizedBox(width: 12),
                      const StatusDot(tone: Tone.run, pulse: true, size: 7),
                      const SizedBox(width: 6),
                      Text('$inFlight in progress', style: text.meta.copyWith(color: status.run)),
                    ],
                  ],
                ),
              ),
              _SearchField(controller: _search, onChanged: (v) => setState(() => _query = v)),
              if (folderKeys.length > 1)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: _FolderChips(
                    folders: [for (final k in folderKeys) (k, folders[k]!)],
                    total: latest.length,
                    selected: folder,
                    onSelect: (f) => setState(() => _folder = f),
                  ),
                ),
              const SizedBox(height: 8),
              if (shown.isEmpty)
                EmptyState(
                  icon: Icons.search_off,
                  title: 'No documents match',
                  body: _query.trim().isEmpty ? 'This folder is empty.' : 'Nothing here matches "${_query.trim()}".',
                )
              else
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: Theme.of(context).colorScheme.surfaceContainerLowest,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: status.border),
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: Column(
                      children: [
                        for (var i = 0; i < shown.length; i++)
                          DocumentRow(
                            source: shown[i],
                            showFolder: folder == null,
                            issues: counts[shown[i].id],
                            last: i == shown.length - 1,
                            onTap: () => DocumentDetail.show(context, matterId: widget.matterId, sourceId: shown[i].id),
                            onMore: () => _showActions(shown[i], all),
                          ),
                      ],
                    ),
                  ),
                ),
            ],
          ],
        ),
      );
    }

    return Stack(
      children: [
        Positioned.fill(child: body),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: _AddBar(onPressed: _add, bottom: bottom),
        ),
      ],
    );
  }
}

/// The pinned "Add documents" action at the foot of the tab.
class _AddBar extends StatelessWidget {
  const _AddBar({required this.onPressed, required this.bottom});

  final VoidCallback onPressed;
  final double bottom;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surface,
        border: Border(top: BorderSide(color: status.border)),
      ),
      child: Padding(
        padding: EdgeInsets.fromLTRB(16, 10, 16, 10 + bottom),
        child: SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton.icon(onPressed: onPressed, icon: const Icon(Icons.add, size: 20), label: const Text('Add documents')),
        ),
      ),
    );
  }
}

class _SearchField extends StatelessWidget {
  const _SearchField({required this.controller, required this.onChanged});

  final TextEditingController controller;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return SizedBox(
      height: kMinTouchTarget,
      child: TextField(
        controller: controller,
        onChanged: onChanged,
        textInputAction: TextInputAction.search,
        style: text.body,
        decoration: InputDecoration(
          hintText: 'Search documents',
          hintStyle: text.body.copyWith(color: status.mutedFg),
          prefixIcon: Icon(Icons.search, size: 20, color: status.mutedFg),
          suffixIcon: controller.text.isEmpty
              ? null
              : IconButton(
                  tooltip: 'Clear search',
                  constraints: const BoxConstraints(minWidth: kMinTouchTarget, minHeight: kMinTouchTarget),
                  icon: const Icon(Icons.close, size: 18),
                  onPressed: () {
                    controller.clear();
                    onChanged('');
                  },
                ),
          isDense: true,
          contentPadding: const EdgeInsets.symmetric(vertical: 10),
          filled: true,
          fillColor: status.muted,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
        ),
      ),
    );
  }
}

class _FolderChips extends StatelessWidget {
  const _FolderChips({required this.folders, required this.total, required this.selected, required this.onSelect});

  final List<(String, int)> folders;
  final int total;
  final String? selected;
  final ValueChanged<String?> onSelect;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          _FolderChip(label: 'All documents', count: total, selected: selected == null, onTap: () => onSelect(null)),
          for (final (key, count) in folders) ...[
            const SizedBox(width: 8),
            _FolderChip(label: folderLabel(key), count: count, selected: selected == key, onTap: () => onSelect(key)),
          ],
        ],
      ),
    );
  }
}

class _FolderChip extends StatelessWidget {
  const _FolderChip({required this.label, required this.count, required this.selected, required this.onTap});

  final String label;
  final int count;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      selected: selected,
      label: '$label, $count',
      child: ExcludeSemantics(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(999),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: kMinTouchTarget),
            child: Center(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: selected ? scheme.primary.withValues(alpha: 0.10) : Colors.transparent,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: selected ? scheme.primary.withValues(alpha: 0.5) : status.border),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        selected ? Icons.folder_open_outlined : Icons.folder_outlined,
                        size: 16,
                        color: selected ? scheme.primary : status.mutedFg,
                      ),
                      const SizedBox(width: 6),
                      Text(
                        label,
                        style: text.meta
                            .copyWith(fontSize: 13, color: selected ? scheme.onSurface : status.mutedFg)
                            .weight(selected ? 500 : 400),
                      ),
                      const SizedBox(width: 6),
                      Text('$count', style: text.meta.copyWith(fontSize: 12, color: status.mutedFg)),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One document in the list.
class DocumentRow extends StatelessWidget {
  const DocumentRow({
    super.key,
    required this.source,
    required this.showFolder,
    required this.issues,
    required this.last,
    required this.onTap,
    required this.onMore,
  });

  final Source source;
  final bool showFolder;
  final ({int count, int high})? issues;
  final bool last;
  final VoidCallback onTap;
  final VoidCallback onMore;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final s = source;
    final st = statusOf(s.status);
    final speaks = isInProgress(s.status) || s.status == SourceStatus.failed;
    final what = [dedash(s.docType), dedash(s.counterparty)].where((x) => x.trim().isNotEmpty).join(' · ');
    final meta = [
      originLabel(s.origin),
      if (showFolder) folderLabel(s.folder),
      if (versionNumber(s) > 1) 'Version ${versionNumber(s)}',
    ].whereType<String>().where((x) => x.isNotEmpty).join(' · ');
    final issueLine = issues == null ? '' : '${countOf(issues!.count, 'issue')}${issues!.high > 0 ? ', ${issues!.high} high' : ''}';
    final date = shortDateAt(s.receivedAt ?? s.created);
    final detail = [meta, issueLine, date].where((x) => x.isNotEmpty).join(' · ');
    return Semantics(
      container: true,
      button: true,
      label: [dedash(s.displayName), if (st.label.isNotEmpty && speaks) st.label, what, detail].where((x) => x.isNotEmpty).join('. '),
      child: ExcludeSemantics(
        child: InkWell(
          onTap: onTap,
          onLongPress: onMore,
          child: Container(
            constraints: const BoxConstraints(minHeight: 64),
            decoration: BoxDecoration(
              border: last ? null : Border(bottom: BorderSide(color: status.border)),
            ),
            padding: const EdgeInsets.fromLTRB(14, 10, 2, 10),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Icon(
                    s.origin == SourceOrigin.email ? Icons.mail_outline : Icons.description_outlined,
                    size: 20,
                    color: status.mutedFg,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(dedash(s.displayName), style: text.body.weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
                      if (what.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(what, style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
                        ),
                      Padding(
                        padding: const EdgeInsets.only(top: 3),
                        child: Wrap(
                          crossAxisAlignment: WrapCrossAlignment.center,
                          spacing: 8,
                          runSpacing: 2,
                          children: [
                            if (speaks)
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  StatusDot(tone: st.tone, pulse: st.pulse, size: 7),
                                  const SizedBox(width: 5),
                                  Text(
                                    st.label,
                                    style: text.meta.copyWith(
                                      color: s.status == SourceStatus.failed
                                          ? status.blocked
                                          : (s.status == SourceStatus.queued ? status.mutedFg : status.run),
                                    ),
                                  ),
                                ],
                              )
                            else if (s.status == SourceStatus.reviewed || s.status == SourceStatus.indexed)
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.check, size: 13, color: status.mutedFg),
                                  const SizedBox(width: 3),
                                  Text(st.label, style: text.meta),
                                ],
                              ),
                            if (detail.isNotEmpty) Text(detail, style: text.meta),
                            if (s.kind == 'playbook')
                              Text('Client playbook', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary)),
                            if (s.injectionFlagCount > 0)
                              Text('Instruction-like text, treated as data', style: text.meta.copyWith(color: status.judgment)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'More for ${dedash(s.displayName)}',
                  constraints: const BoxConstraints(minWidth: kMinTouchTarget, minHeight: kMinTouchTarget),
                  icon: Icon(Icons.more_horiz, color: status.mutedFg),
                  onPressed: onMore,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _DocumentsSkeleton extends StatelessWidget {
  const _DocumentsSkeleton();

  @override
  Widget build(BuildContext context) {
    return ListView(
      physics: const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      children: [
        const Skeleton(width: 90, height: 14),
        const SizedBox(height: Space.stack),
        const Skeleton(height: 44, radius: 10),
        const SizedBox(height: Space.stack),
        for (var i = 0; i < 6; i++) ...[const Skeleton(height: 56, radius: 10), const SizedBox(height: 8)],
      ],
    );
  }
}
