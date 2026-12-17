import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/pb/live.dart';
import '../../core/pb/pb_client.dart';
import '../../data/models.dart';
import '../matter_tabs/court_tab.dart' show matterHearingNotesQuery;
import '../matters/matter_controller.dart' show matterFilter;

/// A matter's notes, newest first (deleted ones are kept on the server, hidden here).
LiveQuery matterNotesQuery(String id) => LiveQuery('matter_notes', filter: matterFilter(id), sort: '-created', perPage: 200, all: true);

typedef NotesData = ({List<MatterNote> notes, bool loading, Object? error});

/// The notes, pinned first then newest, with the older hearing notes shown as
/// hearing notes (read only). A site without the notes collection yet answers
/// 404: the list is simply the older hearing notes.
final matterNotesProvider = Provider.autoDispose.family<NotesData, String>((ref, id) {
  final v = ref.watch(liveListProvider(matterNotesQuery(id)));
  final legacy = ref.watch(liveListProvider(matterHearingNotesQuery(id))).value ?? const <RecordModel>[];
  final err = v.error;
  final quiet = err is ApiError && (err.isNotFound || err.status == 400);
  final notes = [
    for (final r in v.value ?? const <RecordModel>[])
      if (MatterNote.fromRecord(r) case final n when !n.deleted) n,
  ];
  final linked = {for (final n in notes) if (n.hearing.isNotEmpty) '${n.hearing}|${n.heldDay}'};
  for (final r in legacy) {
    final h = HearingNote.fromRecord(r);
    if (h.text.trim().isEmpty || linked.contains('${h.hearing}|${h.heldDay}')) continue;
    notes.add(MatterNote(id: 'hn_${h.id}', created: h.created, matter: h.matter, author: h.user, kind: MatterNoteKind.hearing, body: h.text, hearing: h.hearing, heldOn: h.heldOn, legacy: true));
  }
  notes.sort((a, b) {
    if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
    final ca = a.heldOn ?? a.created, cb = b.heldOn ?? b.created;
    if (ca == null || cb == null) return 0;
    return cb.compareTo(ca);
  });
  return (notes: notes, loading: v.value == null && !v.hasError, error: quiet ? null : err);
});

/// Notes matching [query] in their title or text (case ignored).
List<MatterNote> searchNotes(List<MatterNote> notes, String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return notes;
  return [for (final n in notes) if (n.title.toLowerCase().contains(q) || n.body.toLowerCase().contains(q)) n];
}

String _id(String id) => Uri.encodeComponent(id);

/// `POST /api/os/matters/:id/notes` (multipart). Returns the new note's id.
Future<String> createNote(OsApi api, String matterId, {required MatterNoteKind kind, String title = '', required String body, List<UploadFile> files = const []}) async {
  final r = await api.upload<Map<String, dynamic>?>(
    '/matters/${_id(matterId)}/notes',
    files: [for (final f in files) UploadFile(name: f.name, path: f.path, bytes: f.bytes)],
    fields: {'kind': kind.wire, 'title': title.trim(), 'body': body},
  );
  return '${r?['id'] ?? ''}';
}

/// `POST /api/os/matters/:id/notes/:nid` (multipart): update, pin, unpin or delete.
Future<void> noteAction(
  OsApi api,
  String matterId,
  String noteId,
  String action, {
  String? title,
  String? body,
  List<UploadFile> add = const [],
  List<String> remove = const [],
}) => api.upload<Object?>(
  '/matters/${_id(matterId)}/notes/${_id(noteId)}',
  files: [for (final f in add) UploadFile(name: f.name, path: f.path, bytes: f.bytes)],
  fields: {'action': action, 'title': ?title, 'body': ?body},
  lists: {if (remove.isNotEmpty) 'remove': remove},
);

/// A short-lived token for protected files (note pictures), as PocketBase
/// hands out; renewed when the screen asks again.
final fileTokenProvider = FutureProvider.autoDispose<String>((ref) async {
  try {
    return await ref.read(pbProvider).files.getToken();
  } catch (_) {
    return '';
  }
});

/// The address of [file] on a note record, with [token].
Uri noteFileUrl(PocketBase pb, MatterNote note, String file, String token) => pb.files.getUrl(
  RecordModel.fromJson({'id': note.id, 'collectionId': note.collectionId, 'collectionName': note.collectionName}),
  file,
  token: token.isEmpty ? null : token,
);
