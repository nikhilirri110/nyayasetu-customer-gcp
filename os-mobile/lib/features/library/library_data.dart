import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';

// The firm Library (components/os/library/*): playbooks, clauses, templates
// and precedents, firm memory, and one search. Reads are live lists as the
// signed-in person; writes go through `/api/os/library/*` and `/api/os/memory`.

const playbooksQuery = LiveQuery('playbooks', sort: 'name');

/// Which matters use which playbook (a playbook in use cannot be deleted).
const playbookUseQuery = LiveQuery('matters', filter: 'playbook != ""', fields: 'id,name,playbook', perPage: 500);
const clausesQuery = LiveQuery('clauses', sort: 'category,title', perPage: 500);

/// The list leaves out each document's text; one document is read whole when opened.
const libraryDocumentsQuery = LiveQuery(
  'library_documents',
  sort: '-created',
  perPage: 500,
  fields: 'id,title,kind,practice,filename,chars,summary,uploaded_by,approved,created,updated',
);
const firmMemoryQuery = LiveQuery('memories', filter: 'scope = "firm"', sort: 'created', perPage: 500);

/// Partners, admins and knowledge lawyers approve and remove firm knowledge.
bool isCurator(Role? role) => role == Role.partner || role == Role.admin || role == Role.knowledge;

final canCurateProvider = Provider<bool>((ref) => isCurator(ref.watch(meProvider.select((u) => u?.role))));

const positionLabels = {
  ClausePosition.favorable: 'Favorable',
  ClausePosition.balanced: 'Balanced',
  ClausePosition.concessive: 'Concessive',
  ClausePosition.fallback: 'Fallback',
};

const documentKindLabels = {
  LibraryDocumentKind.template: 'Template',
  LibraryDocumentKind.precedent: 'Precedent',
  LibraryDocumentKind.form: 'Form',
  LibraryDocumentKind.checklist: 'Checklist',
  LibraryDocumentKind.guidance: 'Guidance',
  LibraryDocumentKind.other: 'Other',
};

/// The files the library reads text from (`DOC_TYPES` in app/api/os/library/_lib/server.ts).
const libraryExtensions = {'docx', 'pdf', 'txt', 'md'};
const maxLibraryBytes = 50 * 1024 * 1024;

/// Null when [name] of [bytes] bytes can go into the library, else why not, in
/// the server's words. Checked before anything is sent.
String? libraryFileProblem(String name, int bytes) {
  final ext = name.contains('.') ? name.toLowerCase().split('.').last : '';
  if (!libraryExtensions.contains(ext)) return '$name: use .docx, .pdf, .txt or .md';
  if (bytes <= 0) return '$name is empty';
  if (bytes > maxLibraryBytes) return '$name: over 50 MB';
  return null;
}

/// The size of a picked file, or 0 when it cannot be read.
int fileBytes(String? path) {
  if (path == null) return 0;
  try {
    return File(path).lengthSync();
  } catch (_) {
    return 0;
  }
}

/// "Supply agreement v2" from "supply_agreement-v2.docx" (the server's `titleFromFilename`).
String titleFromFilename(String name) =>
    name.replaceFirst(RegExp(r'\.[^.]+$'), '').replaceAll(RegExp(r'[-_]+'), ' ').replaceAll(RegExp(r'\s+'), ' ').trim();

/// One playbook position, editable before an import is saved.
@immutable
class PositionDraft {
  const PositionDraft({this.topic = '', this.preferred = '', this.fallback = '', this.escalate = '', this.severity = 'medium'});

  factory PositionDraft.fromJson(Object? json) {
    final m = json is Map ? json : const {};
    String s(String k) => m[k] is String ? m[k] as String : '';
    final sev = s('severity');
    return PositionDraft(
      topic: s('topic'),
      preferred: s('preferred'),
      fallback: s('fallback'),
      escalate: s('escalate').isNotEmpty ? s('escalate') : s('escalate_if'),
      severity: const {'high', 'medium', 'low'}.contains(sev) ? sev : 'medium',
    );
  }

  final String topic;
  final String preferred;
  final String fallback;
  final String escalate;
  final String severity;

  Map<String, Object> toJson() => {'topic': topic, 'preferred': preferred, 'fallback': fallback, 'escalate': escalate, 'severity': severity};
}

/// What Lisa read out of an imported document, for the lawyer to check.
@immutable
class PlaybookImport {
  const PlaybookImport({required this.name, required this.practice, required this.content, required this.positions});

  final String name;
  final String practice;
  final String content;
  final List<PositionDraft> positions;
}

/// A draft Lisa wrote from a template.
@immutable
class TemplateDraft {
  const TemplateDraft({required this.title, required this.text, this.notes = const []});

  final String title;
  final String text;
  final List<String> notes;
}

/// `GET /api/os/library/search` results.
@immutable
class LibraryResults {
  const LibraryResults({
    required this.q,
    this.clauses = const [],
    this.positions = const [],
    this.documents = const [],
    this.matterDocuments = const [],
    this.mattersSearched = 0,
  });

  factory LibraryResults.fromJson(Map<String, dynamic> j) {
    List<Map<String, dynamic>> list(String k) => [
      for (final x in (j[k] is List ? j[k] as List : const [])) if (x is Map<String, dynamic>) x,
    ];
    return LibraryResults(
      q: j['q'] is String ? j['q'] as String : '',
      clauses: list('clauses'),
      positions: list('positions'),
      documents: list('documents'),
      matterDocuments: list('matterDocuments'),
      mattersSearched: j['mattersSearched'] is num ? (j['mattersSearched'] as num).toInt() : 0,
    );
  }

  final String q;
  final List<Map<String, dynamic>> clauses;
  final List<Map<String, dynamic>> positions;
  final List<Map<String, dynamic>> documents;
  final List<Map<String, dynamic>> matterDocuments;
  final int mattersSearched;

  int get total => clauses.length + positions.length + documents.length + matterDocuments.length;
}

/// The Library's writes, through `/api/os/*`.
final libraryActionsProvider = Provider<LibraryActions>((ref) => LibraryActions(ref.read(osApiProvider)));

class LibraryActions {
  LibraryActions(this._api);

  final OsApi _api;

  Future<LibraryResults> search(String q) async =>
      LibraryResults.fromJson(await _api.get<Map<String, dynamic>>('/library/search', query: {'q': q}));

  /// Lisa reads a firm policy into positions. Nothing is saved yet.
  Future<PlaybookImport> importPlaybook(UploadFile file) async {
    final r = await _api.upload<Map<String, dynamic>>('/library/playbooks/import', files: [UploadFile(name: file.name, path: file.path, bytes: file.bytes, field: 'file')]);
    return PlaybookImport(
      name: r['name'] is String ? r['name'] as String : titleFromFilename(file.name),
      practice: r['practice'] is String ? r['practice'] as String : '',
      content: r['content'] is String ? r['content'] as String : '',
      positions: [for (final p in (r['positions'] is List ? r['positions'] as List : const [])) PositionDraft.fromJson(p)],
    );
  }

  Future<String> savePlaybook({required String name, required String practice, required String content, required List<PositionDraft> positions}) async {
    final r = await _api.post<Object?>('/library/playbooks', {
      'name': name,
      'practice': practice,
      'content': content,
      'positions': [for (final p in positions) if (p.topic.trim().isNotEmpty) p.toJson()],
    });
    return r is Map && r['id'] is String ? r['id'] as String : '';
  }

  Future<void> deletePlaybook(String id) => _api.delete<Object?>('/library/playbooks/${Uri.encodeComponent(id)}');

  /// `used`, `approve` or `unapprove`.
  Future<void> clause(String id, String action) => _api.post<Object?>('/library/clauses/${Uri.encodeComponent(id)}', {'action': action});

  Future<void> deleteClause(String id) => _api.delete<Object?>('/library/clauses/${Uri.encodeComponent(id)}');

  /// Uploads firm documents; returns how many were added.
  Future<int> uploadDocuments(List<UploadFile> files, {required String kind, required String practice, required bool summarize}) async {
    final r = await _api.upload<Map<String, dynamic>>(
      '/library/documents',
      files: [for (final f in files) UploadFile(name: f.name, path: f.path, bytes: f.bytes, field: 'files')],
      fields: {'kind': kind, 'practice': practice, 'summarize': summarize ? '1' : '0'},
    );
    return r['created'] is List ? (r['created'] as List).length : 0;
  }

  Future<void> approveDocument(String id, bool approved) => _api.patch<Object?>('/library/documents/${Uri.encodeComponent(id)}', {'approved': approved});

  Future<void> deleteDocument(String id) => _api.delete<Object?>('/library/documents/${Uri.encodeComponent(id)}');

  /// Lisa drafts from a template for [matter].
  Future<TemplateDraft> draft(String id, {required String instruction, required String matter}) async {
    final r = await _api.post<Map<String, dynamic>>('/library/documents/${Uri.encodeComponent(id)}/draft', {'instruction': instruction, 'matter': matter});
    return TemplateDraft(
      title: r['title'] is String ? r['title'] as String : '',
      text: r['text'] is String ? r['text'] as String : '',
      notes: [for (final n in (r['notes'] is List ? r['notes'] as List : const [])) '$n'],
    );
  }

  /// Adds a firm standard; returns `active` (a curator's) or `suggested`.
  Future<String> addMemory(String text) async {
    final r = await _api.post<Object?>('/memory', {'scope': 'firm', 'text': text});
    return r is Map && r['status'] is String ? r['status'] as String : 'active';
  }

  Future<void> editMemory(String id, String text) => _api.patch<Object?>('/memory/${Uri.encodeComponent(id)}', {'text': text});

  Future<void> approveMemory(String id) => _api.post<Object?>('/memory/${Uri.encodeComponent(id)}', {'action': 'approve'});

  Future<void> deleteMemory(String id) => _api.delete<Object?>('/memory/${Uri.encodeComponent(id)}');
}
