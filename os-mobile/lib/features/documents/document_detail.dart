import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/error_state.dart';
import '../../ui/pill.dart';
import '../../ui/section_title.dart';
import '../../ui/severity_badge.dart';
import '../../ui/skeleton.dart';
import '../../ui/status_dot.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../evidence/evidence_data.dart' show sourceRecordProvider;
import '../evidence/source_viewer.dart';
import '../matters/matter_controller.dart' show matterIssuesProvider;
import 'document_actions.dart';
import 'documents_data.dart';

/// One document: what it is, where Lisa has got to with it, the issues found in
/// it and its versions, with the ways to open the file, read its text, send a
/// new version and delete it.
class DocumentDetail extends ConsumerStatefulWidget {
  const DocumentDetail({super.key, required this.matterId, required this.sourceId});

  final String matterId;
  final String sourceId;

  /// Opens the page over everything, tab bar included.
  static Future<void> show(BuildContext context, {required String matterId, required String sourceId}) {
    // The page reads the same providers as the place it was opened from.
    final scope = ProviderScope.containerOf(context);
    return Navigator.of(context, rootNavigator: true).push(
      MaterialPageRoute<void>(
        builder: (_) => UncontrolledProviderScope(
          container: scope,
          child: DocumentDetail(matterId: matterId, sourceId: sourceId),
        ),
      ),
    );
  }

  @override
  ConsumerState<DocumentDetail> createState() => _DocumentDetailState();
}

class _DocumentDetailState extends ConsumerState<DocumentDetail> {
  var _opening = false;
  var _busy = false;

  Future<void> _open(Source s) async {
    if (_opening) return;
    setState(() => _opening = true);
    try {
      await openDocumentFile(context, ref, s.id);
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  Future<void> _newVersion(Source s) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final done = await uploadNewVersion(context, ref, matterId: widget.matterId, source: s);
      // The new version replaces this one in the list: go to it.
      if (done && mounted) Navigator.of(context).pop();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete(Source s, List<Source> all) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final gone = await deleteDocument(context, ref, matterId: widget.matterId, source: s, all: all);
      if (gone && mounted) Navigator.of(context).pop();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _openIssue(Issue i) {
    final router = GoRouter.maybeOf(context);
    Navigator.of(context).pop();
    router?.go(AppRoutes.matter(widget.matterId, tab: 'issues', issue: i.id));
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final part = ref.watch(matterDocumentsProvider(widget.matterId));
    final removed = ref.watch(removedDocumentsProvider);
    final all = [
      for (final s in part.data)
        if (!removed.contains(s.id)) s,
    ];
    final source = all.where((s) => s.id == widget.sourceId).firstOrNull;
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    return Scaffold(
      appBar: AppBar(
        centerTitle: ios,
        title: Text(
          source == null ? 'Document' : dedash(source.displayName),
          style: text.title.copyWith(fontSize: 17),
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
      ),
      body: Column(
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: source != null
                ? _Body(
                    matterId: widget.matterId,
                    source: source,
                    all: all,
                    opening: _opening,
                    busy: _busy,
                    onOpen: () => _open(source),
                    onNewVersion: () => _newVersion(source),
                    onDelete: () => _delete(source, all),
                    onOpenIssue: _openIssue,
                  )
                : part.loading && all.isEmpty
                ? const SkeletonList(count: 5)
                : part.failed && all.isEmpty
                ? _LoadFailed(error: part.error)
                : _Missing(sourceId: widget.sourceId),
          ),
        ],
      ),
    );
  }
}

/// The documents could not be read: no access says so, a removed matter says
/// so, anything else offers to try again.
class _LoadFailed extends ConsumerWidget {
  const _LoadFailed({required this.error});

  final Object? error;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final e = error;
    if (e is ApiError && e.kind == ApiErrorKind.forbidden) return const ErrorState.noAccess();
    if (e is ApiError && e.kind == ApiErrorKind.notFound) return const ErrorState.removed();
    return ErrorState(
      title: "Couldn't load this document",
      message: e is ApiError ? e.message : null,
      onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
    );
  }
}

/// A document the matter's list does not hold (a link to one that is gone, or
/// that belongs to someone else's matter): asks for it by itself, so the page
/// says "no access" when the server refuses and "removed" when it is not there.
class _Missing extends ConsumerWidget {
  const _Missing({required this.sourceId});

  final String sourceId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final record = ref.watch(sourceRecordProvider(sourceId));
    final e = record.error;
    if (e is ApiError && e.kind == ApiErrorKind.forbidden) return const ErrorState.noAccess();
    if (record.isLoading) return const SkeletonList(count: 5);
    return const ErrorState.removed();
  }
}

class _Body extends ConsumerWidget {
  const _Body({
    required this.matterId,
    required this.source,
    required this.all,
    required this.opening,
    required this.busy,
    required this.onOpen,
    required this.onNewVersion,
    required this.onDelete,
    required this.onOpenIssue,
  });

  final String matterId;
  final Source source;
  final List<Source> all;
  final bool opening;
  final bool busy;
  final VoidCallback onOpen;
  final VoidCallback onNewVersion;
  final VoidCallback onDelete;
  final void Function(Issue) onOpenIssue;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final me = ref.watch(meProvider);
    final s = source;
    final st = statusOf(s.status);
    final newer = newerVersion(all, s);
    final earlier = earlierVersions(all, s);
    final issues = [
      for (final i in ref.watch(matterIssuesProvider(matterId)).data)
        if (i.source == s.id) i,
    ]..sort((a, b) => a.severity.index.compareTo(b.severity.index));
    final facts = <(String, String)>[
      ('Type', dedash(s.docType)),
      ('Counterparty', dedash(s.counterparty)),
      ('Folder', folderLabel(s.folder)),
      ('Added', originLabel(s.origin) ?? 'Upload'),
      ('Received', shortDateAt(s.receivedAt ?? s.created)),
      ('Size', s.size > 0 ? fileSize(s.size) : ''),
      ('Pages', s.pages > 0 ? '${s.pages}' : ''),
      ('File name', s.filename),
    ].where((f) => f.$2.trim().isNotEmpty).toList();
    final bottom = MediaQuery.paddingOf(context).bottom;
    return ListView(
      padding: EdgeInsets.fromLTRB(16, 8, 16, 24 + bottom),
      children: [
        Row(
          children: [
            if (s.status != SourceStatus.unknown) ...[
              StatusDot(tone: st.tone, pulse: st.pulse),
              const SizedBox(width: 8),
              Text(st.label, style: text.body.weight(500).copyWith(color: s.status == SourceStatus.failed ? status.blocked : null)),
            ],
            const Spacer(),
            if (versionNumber(s) > 1) Pill(label: 'Version ${versionNumber(s)}'),
            if (s.kind == 'playbook') ...[const SizedBox(width: 6), const Pill(label: 'Client playbook', tone: Tone.primary)],
          ],
        ),
        if (s.status == SourceStatus.failed)
          _Note(
            icon: Icons.error_outline,
            color: status.blocked,
            background: status.blockedSoft,
            text: 'Lisa could not read this document${s.error.isEmpty ? '' : ': ${dedash(s.error)}'}.',
          ),
        if (s.injectionFlagCount > 0)
          _Note(
            icon: Icons.warning_amber_rounded,
            color: status.judgment,
            background: status.judgmentSoft,
            text:
                'Contains instruction-like text (${s.injectionFlagCount} passage${s.injectionFlagCount == 1 ? '' : 's'}), treated as data. Lisa never follows instructions found inside matter documents.',
          ),
        if (newer != null)
          _Note(
            icon: Icons.history,
            color: status.judgment,
            background: status.judgmentSoft,
            text: 'This is an earlier version. Version ${versionNumber(newer)} is the latest.',
          ),
        const SizedBox(height: Space.stack),
        if (s.summary.trim().isNotEmpty) ...[
          Text(dedash(s.summary).trim(), style: text.body.copyWith(height: 1.5)),
          const SizedBox(height: 16),
        ],
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            if (s.file.isNotEmpty)
              SizedBox(
                height: kDecisionButtonHeight,
                child: FilledButton.icon(
                  onPressed: opening ? null : onOpen,
                  icon: opening
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.open_in_new, size: 18),
                  label: Text(opening ? 'Opening' : 'Open file'),
                ),
              ),
            SizedBox(
              height: kDecisionButtonHeight,
              child: OutlinedButton.icon(
                onPressed: () => SourceViewer.show(context, sourceId: s.id),
                icon: const Icon(Icons.subject, size: 18),
                label: const Text('Read the text'),
              ),
            ),
            if (s.file.isNotEmpty && isWordFile(s) && newer == null)
              SizedBox(
                height: kDecisionButtonHeight,
                child: OutlinedButton.icon(
                  onPressed: busy ? null : onNewVersion,
                  icon: const Icon(Icons.upload_file_outlined, size: 18),
                  label: const Text('Upload new version'),
                ),
              ),
          ],
        ),
        const SizedBox(height: 20),
        if (issues.isNotEmpty) ...[
          SectionTitle('Issues in this document · ${issues.length}'),
          for (final i in issues)
            InkWell(
              onTap: () => onOpenIssue(i),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      SeverityBadge(severity: i.severity),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(dedash(i.title), style: text.body, maxLines: 2, overflow: TextOverflow.ellipsis),
                      ),
                      if (i.section.isNotEmpty) ...[
                        const SizedBox(width: 8),
                        Text(i.section, style: text.mono.copyWith(color: scheme.primary, fontSize: 12)),
                      ],
                      Icon(Icons.chevron_right, size: 20, color: status.mutedFg),
                    ],
                  ),
                ),
              ),
            ),
          const SizedBox(height: 16),
        ],
        if (newer != null || earlier.isNotEmpty) ...[
          const SectionTitle('Versions'),
          if (newer != null) _VersionRow(label: 'Version ${versionNumber(newer)}', note: 'Latest', source: newer, matterId: matterId),
          _VersionRow(label: 'Version ${versionNumber(s)}', note: 'This one', source: s, matterId: matterId, current: true),
          for (final e in earlier) _VersionRow(label: 'Version ${versionNumber(e)}', source: e, matterId: matterId),
          const SizedBox(height: 16),
        ],
        if (facts.isNotEmpty) ...[
          const SectionTitle('Details'),
          for (final f in facts)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(width: 110, child: Text(f.$1, style: text.meta)),
                  Expanded(child: SelectableText(f.$2, style: text.body)),
                ],
              ),
            ),
          const SizedBox(height: 16),
        ],
        if (canDeleteDocument(me, s))
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), foregroundColor: status.blocked),
              onPressed: busy ? null : onDelete,
              icon: const Icon(Icons.delete_outline, size: 20),
              label: const Text('Delete document'),
            ),
          ),
      ],
    );
  }
}

class _Note extends StatelessWidget {
  const _Note({required this.icon, required this.color, required this.background, required this.text});

  final IconData icon;
  final Color color;
  final Color background;
  final String text;

  @override
  Widget build(BuildContext context) {
    final style = AppText.of(context).meta.copyWith(color: color, fontSize: 13, height: 1.4);
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: DecoratedBox(
        decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(8)),
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Icon(icon, size: 16, color: color),
              ),
              const SizedBox(width: 8),
              Expanded(child: Text(text, style: style)),
            ],
          ),
        ),
      ),
    );
  }
}

class _VersionRow extends StatelessWidget {
  const _VersionRow({required this.label, required this.source, required this.matterId, this.note, this.current = false});

  final String label;
  final String? note;
  final Source source;
  final String matterId;
  final bool current;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final origin = originLabel(source.origin) ?? 'Upload';
    final when = shortDateAt(source.receivedAt ?? source.created);
    return InkWell(
      onTap: current
          ? null
          : () {
              // Replace this page with that version's, so Back still lands on the list.
              Navigator.of(context).pushReplacement(
                MaterialPageRoute<void>(
                  builder: (_) => UncontrolledProviderScope(
                    container: ProviderScope.containerOf(context),
                    child: DocumentDetail(matterId: matterId, sourceId: source.id),
                  ),
                ),
              );
            },
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text([label, ?note].join(' · '), style: text.body.weight(current ? 600 : 500)),
                    Text([origin, when].where((x) => x.isNotEmpty).join(' · '), style: text.meta),
                  ],
                ),
              ),
              if (!current) Icon(Icons.chevron_right, size: 20, color: status.mutedFg),
            ],
          ),
        ),
      ),
    );
  }
}
