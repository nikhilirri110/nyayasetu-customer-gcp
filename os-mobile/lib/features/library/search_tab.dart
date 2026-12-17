import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/terms.dart';
import '../../ui/empty_state.dart';
import '../../ui/pill.dart';
import '../../ui/severity_badge.dart';
import '../../ui/skeleton.dart';
import '../../data/models.dart' show ClausePosition;
import '../evidence/source_viewer.dart';
import 'clauses_tab.dart' show ClauseSheet;
import 'documents_tab.dart' show LibraryDocumentScreen;
import 'library_common.dart';
import 'library_data.dart';
import 'playbooks_tab.dart' show PlaybookScreen;

/// How long typing must pause before the library is searched.
const kLibrarySearchDebounce = Duration(milliseconds: 400);

const _kindWords = {'template': 'Template', 'precedent': 'Precedent', 'form': 'Form', 'checklist': 'Checklist', 'guidance': 'Guidance', 'other': 'Other'};

/// One box across clauses, playbook positions, library documents and the
/// documents on the lawyer's own matters (the server keeps to matters they are
/// on and not walled from). Searches once typing pauses, or at once on Search.
class SearchTab extends ConsumerStatefulWidget {
  const SearchTab({super.key});

  @override
  ConsumerState<SearchTab> createState() => _SearchTabState();
}

class _SearchTabState extends ConsumerState<SearchTab> {
  final _q = TextEditingController();
  Timer? _debounce;
  LibraryResults? _results;
  String? _error;
  var _loading = false;

  /// The query asked last, so a slow answer to an older one is dropped.
  String _asked = '';

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _changed(String value) {
    _debounce?.cancel();
    if (value.trim().length < 2) {
      // Too short to search: results for older words go, and an answer still on its way is dropped.
      _asked = '';
      if (_results != null || _error != null || _loading) {
        setState(() {
          _results = null;
          _error = null;
          _loading = false;
        });
      }
      return;
    }
    _debounce = Timer(kLibrarySearchDebounce, () => _run(value));
  }

  /// An answer counts only if it is for the latest search and the box still says the same.
  bool _current(String q) => mounted && _asked == q && _q.text.trim() == q;

  Future<void> _run(String value) async {
    _debounce?.cancel();
    final q = value.trim();
    if (q.length < 2) return;
    _asked = q;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await ref.read(libraryActionsProvider).search(q);
      if (!_current(q)) return;
      setState(() {
        _results = r;
        _loading = false;
      });
    } catch (e) {
      if (!_current(q)) return;
      setState(() {
        _loading = false;
        _error = e is ApiError ? e.message : 'The search did not work. Try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final r = _results;
    final children = <Widget>[
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
        child: TextField(
          controller: _q,
          onChanged: _changed,
          onSubmitted: _run,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(hintText: 'Search clauses, playbooks, templates and your ${terms.matters}', prefixIcon: const Icon(Icons.search_rounded, size: 20)),
        ),
      ),
    ];
    if (_loading) {
      children.add(const SkeletonList(count: 3));
    } else if (_error != null) {
      children.add(Padding(padding: const EdgeInsets.all(16), child: Semantics(liveRegion: true, child: Text(_error!, style: text.body.copyWith(color: status.blocked)))));
    } else if (r == null) {
      children.add(Padding(
        padding: const EdgeInsets.all(16),
        child: Text('Try "change of control", "non-solicit" or "governing law".', style: text.meta.copyWith(fontSize: 14)),
      ));
    } else if (r.total == 0) {
      children.add(EmptyState(
        icon: Icons.search_off_rounded,
        title: 'Nothing for "${r.q}"',
        body: 'Searched the firm library and ${r.mattersSearched} ${terms.matter}${r.mattersSearched == 1 ? '' : 's'} you are on.',
      ));
    } else {
      String s(Map<String, dynamic> m, String k) => m[k] is String ? m[k] as String : '';
      if (r.clauses.isNotEmpty) {
        children.add(GroupTitle('Clauses', count: r.clauses.length));
        for (final c in r.clauses) {
          final position = positionLabels[ClausePosition.fromWire(c['position'])];
          children.add(_Hit(
            title: s(c, 'title'),
            meta: [s(c, 'category'), if (s(c, 'jurisdiction') != 'General') s(c, 'jurisdiction')].where((x) => x.isNotEmpty).join(' · '),
            badge: position == null ? null : Pill(label: position),
            snippet: s(c, 'snippet'),
            q: r.q,
            onTap: () => ClauseSheet.showById(context, ref, s(c, 'id')),
          ));
        }
      }
      if (r.positions.isNotEmpty) {
        children.add(GroupTitle('Playbook positions', count: r.positions.length));
        for (final p in r.positions) {
          children.add(_Hit(
            title: s(p, 'topic'),
            meta: s(p, 'playbookName'),
            badge: SeverityBadge(severity: Severity.fromWire(s(p, 'severity'))),
            snippet: s(p, 'snippet'),
            q: r.q,
            onTap: () => pushLibraryPage<void>(context, PlaybookScreen(id: s(p, 'playbook'))),
          ));
        }
      }
      if (r.documents.isNotEmpty) {
        children.add(GroupTitle('Templates and precedents', count: r.documents.length));
        for (final d in r.documents) {
          children.add(_Hit(
            title: s(d, 'title'),
            meta: [_kindWords[s(d, 'kind')] ?? '', s(d, 'practice')].where((x) => x.isNotEmpty).join(' · '),
            snippet: s(d, 'snippet'),
            q: r.q,
            onTap: () => pushLibraryPage<void>(context, LibraryDocumentScreen(id: s(d, 'id'))),
          ));
        }
      }
      if (r.matterDocuments.isNotEmpty) {
        children.add(GroupTitle('Your ${terms.matters}', count: r.matterDocuments.length, trailing: '${r.mattersSearched} ${terms.matter}${r.mattersSearched == 1 ? '' : 's'} searched'));
        for (final m in r.matterDocuments) {
          final start = m['start'] is num ? (m['start'] as num).toInt() : -1;
          final end = m['end'] is num ? (m['end'] as num).toInt() : -1;
          children.add(_Hit(
            title: s(m, 'title'),
            meta: [s(m, 'matterName'), s(m, 'docType')].where((x) => x.isNotEmpty).join(' · '),
            snippet: s(m, 'snippet'),
            q: r.q,
            onTap: () => SourceViewer.show(context, sourceId: s(m, 'source'), start: start, end: end, label: s(m, 'title')),
            onMeta: s(m, 'matter').isEmpty ? null : () => context.push(AppRoutes.matter(s(m, 'matter'))),
          ));
        }
      }
    }
    return ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
      children: children,
    );
  }
}

class _Hit extends StatelessWidget {
  const _Hit({required this.title, required this.meta, required this.snippet, required this.q, required this.onTap, this.badge, this.onMeta});

  final String title;
  final String meta;
  final String snippet;
  final String q;
  final VoidCallback onTap;
  final Widget? badge;

  /// Opens the matter named in the meta line.
  final VoidCallback? onMeta;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    // Matched on the snippet itself, case-insensitively, so the marked span is
    // always the snippet's own characters (lowercasing can change a string's length).
    final m = q.isEmpty ? null : RegExp(RegExp.escape(q), caseSensitive: false).firstMatch(snippet);
    final base = text.meta.copyWith(fontSize: 13.5, height: 1.45);
    final marked = m == null
        ? TextSpan(text: snippet)
        : TextSpan(children: [
            TextSpan(text: snippet.substring(0, m.start)),
            TextSpan(text: m.group(0), style: TextStyle(backgroundColor: status.judgmentSoft, color: text.body.color)),
            TextSpan(text: snippet.substring(m.end)),
          ]);
    return Semantics(
      button: true,
      child: InkWell(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: Text(title, style: text.body.copyWith(fontSize: 15).weight(500))),
                  if (badge != null) ...[const SizedBox(width: 8), badge!],
                ],
              ),
              if (meta.isNotEmpty)
                onMeta == null
                    ? Text(meta, style: text.meta.copyWith(fontSize: 12.5))
                    : GestureDetector(onTap: onMeta, child: Text(meta, style: text.meta.copyWith(fontSize: 12.5, color: scheme.primary))),
              if (snippet.isNotEmpty) ...[const SizedBox(height: 4), Text.rich(marked, style: base, maxLines: 3, overflow: TextOverflow.ellipsis)],
            ],
          ),
        ),
      ),
    );
  }
}
