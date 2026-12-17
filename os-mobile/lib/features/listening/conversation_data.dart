import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/me.dart';
import '../../core/pb/filters.dart' show pbTime;
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../matters/matter_controller.dart' show matterFilter;

// ---------------------------------------------------------------------------
// What the listening screens read (PocketBase, as the signed-in person) and
// write (`/api/os/conversations`, `/api/os/client-calls`, `/api/os/clients`).
// ---------------------------------------------------------------------------

/// The PocketBase collection that holds listened conversations: the existing
/// `conversations`, extended. It also holds Lisa's call memory (records with
/// no `mode`), so every list reads only [conversationsFilter] records.
const conversationsCollection = 'conversations';

/// Listening and interactive conversations only, never call memory.
const conversationsFilter = 'mode != ""';

/// A conversation, live: the transcript grows as each piece is transcribed.
final conversationProvider = Provider.autoDispose.family<AsyncValue<Conversation>, String>(
  (ref, id) => ref.watch(liveRecordProvider(LiveRecordQuery(conversationsCollection, id))).whenData(Conversation.fromRecord),
);

/// A client, live (its phone and language for a call).
final firmClientProvider = Provider.autoDispose.family<FirmClient?, String>((ref, id) {
  if (id.isEmpty) return null;
  final r = ref.watch(liveRecordProvider(LiveRecordQuery('clients', id))).value;
  return r == null ? null : FirmClient.fromRecord(r);
});

/// The matter's calls to its client, newest first.
LiveQuery matterClientCallsQuery(String matterId) => LiveQuery('client_calls', filter: matterFilter(matterId), sort: '-created', perPage: 10);

final matterClientCallsProvider = Provider.autoDispose.family<List<ClientCall>, String>((ref, matterId) {
  final rows = ref.watch(liveListProvider(matterClientCallsQuery(matterId))).value ?? const [];
  return [for (final r in rows) ClientCall.fromRecord(r)];
});

/// The matter's conversations, newest first (for its open gaps).
LiveQuery matterConversationsQuery(String matterId) =>
    LiveQuery(conversationsCollection, filter: matterFilter(matterId, conversationsFilter), sort: '-created', perPage: 10);

final matterConversationsProvider = Provider.autoDispose.family<List<Conversation>, String>((ref, matterId) {
  final rows = ref.watch(liveListProvider(matterConversationsQuery(matterId))).value ?? const [];
  return [
    for (final r in rows)
      if (Conversation.fromRecord(r) case final c when c.isFeature && c.status != ConversationStatus.discarded) c,
  ];
});

/// How long a discarded conversation can be restored from the app
/// (`RESTORE_WINDOW_MS` in lib/os/conversation-stuck.ts). After that it leaves
/// Recently discarded; the server keeps its data.
const restoreWindow = Duration(hours: 24);

/// How long [discardedAt] can still be restored at [now]; null once it cannot.
Duration? restorableFor(DateTime? discardedAt, DateTime now) {
  if (discardedAt == null) return null;
  final left = discardedAt.add(restoreWindow).difference(now);
  return left > Duration.zero ? left : null;
}

/// "Restorable for N h": whole hours, rounded up, at least 1.
String restorableLabel(Duration left) {
  final hours = (left.inMinutes / 60).ceil();
  return 'Restorable for ${hours < 1 ? 1 : hours} h';
}

/// The signed-in person's discarded conversations, as PocketBase lists them.
/// The cutoff is rounded down to the hour so the query stays the same for an
/// hour; [restorableFor] then trims to the exact window.
LiveQuery discardedConversationsQuery(String userId, DateTime now) {
  final cut = now.toUtc().subtract(restoreWindow);
  final hour = DateTime.utc(cut.year, cut.month, cut.day, cut.hour);
  return LiveQuery(
    conversationsCollection,
    filter: '$conversationsFilter && status = "discarded" && discarded_at >= "${pbTime(hour)}" && started_by = "$userId"',
    sort: '-discarded_at',
    perPage: 50,
  );
}

/// Every conversation the signed-in person started (not discarded), newest first.
LiveQuery recordingsQuery(String userId) =>
    LiveQuery(conversationsCollection, filter: '$conversationsFilter && started_by = "$userId" && status != "discarded"', sort: '-created', perPage: 100);

/// [recordingsQuery] for the signed-in person.
final myRecordingsProvider = Provider.autoDispose<AsyncValue<List<Conversation>>>((ref) {
  final me = ref.watch(meProvider)?.id;
  if (me == null || me.isEmpty) return const AsyncData([]);
  return ref.watch(liveListProvider(recordingsQuery(me))).whenData((rows) => [
    for (final r in rows)
      if (Conversation.fromRecord(r) case final c when c.isFeature && c.status != ConversationStatus.discarded) c,
  ]);
});

/// The signed-in person's discarded conversations that can still be restored
/// at [now] (the screen passes its own clock so the list trims as time passes).
final myDiscardedProvider = Provider.autoDispose.family<AsyncValue<List<Conversation>>, DateTime>((ref, now) {
  final me = ref.watch(meProvider)?.id;
  if (me == null || me.isEmpty) return const AsyncData([]);
  return ref.watch(liveListProvider(discardedConversationsQuery(me, now))).whenData((rows) => [
    for (final r in rows)
      if (Conversation.fromRecord(r) case final c when c.isFeature && c.status == ConversationStatus.discarded && restorableFor(c.discardedAt, now) != null) c,
  ]);
});

/// A minute's precision is enough for [myDiscardedProvider]'s clock (one
/// query per minute at most, and the same one within it).
DateTime minuteOf(DateTime t) => DateTime.fromMillisecondsSinceEpoch(t.millisecondsSinceEpoch - t.millisecondsSinceEpoch % 60000, isUtc: t.isUtc);

/// The writes, one call each. Errors are the server's [ApiError]s.
class ConversationApi {
  const ConversationApi(this._api);

  final OsApi _api;

  static String _path(String id) => '/conversations/${Uri.encodeComponent(id)}';

  /// `POST /conversations {mode, matter?}`: a new conversation; its id.
  Future<String> create({String? matter}) async {
    final res = await _api.post<Object?>('/conversations', {'mode': 'listening', if (matter != null && matter.isNotEmpty) 'matter': matter});
    final id = res is Map ? res['id'] : null;
    if (id is! String || id.isEmpty) throw StateError('no conversation id');
    return id;
  }

  /// One recorded piece (`seq` 0, 1, 2...; `final` on the last).
  Future<void> addAudio(String id, {required int seq, required String path, required bool last}) => _api.upload<Object?>(
    '${_path(id)}/audio',
    files: [UploadFile(name: 'piece-${seq.toString().padLeft(4, '0')}.m4a', path: path, field: 'audio')],
    fields: {'seq': '$seq', if (last) 'final': '1'},
  );

  /// Lisa reads the whole conversation (roles, summary, match, gaps).
  Future<void> process(String id) => _api.post<Object?>('${_path(id)}/process', const <String, Object?>{});

  /// The lawyer says who [speaker] is: the role, the name (empty clears it),
  /// or both. Lisa never changes what the lawyer set.
  Future<void> relabel(String id, String speaker, {SpeakerRole? role, String? name}) => _api.post<Object?>(_path(id), {
    'action': 'relabel',
    'speaker': speaker,
    if (role != null && role != SpeakerRole.unknown) 'role': role.wire,
    if (name != null) 'name': name.trim(),
  });

  /// Adds the conversation to an existing matter; the matter's id.
  Future<String> fileToMatter(String id, String matter) async => _matterOf(await _api.post<Object?>(_path(id), {'action': 'file', 'target': 'existing', 'matter': matter}), matter);

  /// The advocate answers a gap themselves (typed or dictated).
  Future<void> answerGap(String id, String gap, String answer) => _api.post<Object?>(_path(id), {'action': 'answer', 'gap': gap, 'answer': answer});

  /// Opens a new matter with [fields]: a flat object keyed by intake field
  /// name, plus `court_code`, `case_numbers` (string[]), `client_phone` and
  /// `client_language`. The new matter's id.
  Future<String> fileAsNewMatter(String id, Map<String, Object> fields) async =>
      _matterOf(await _api.post<Object?>(_path(id), {'action': 'file', 'target': 'new', 'fields': fields}, timeout: const Duration(minutes: 2)), '');

  /// Moves the conversation to Recently discarded (its data is kept); it can
  /// be restored for [restoreWindow].
  Future<void> discard(String id) => _api.post<Object?>(_path(id), {'action': 'discard'});

  /// Brings a discarded conversation back to where it was. The server answers
  /// 410 once [restoreWindow] has passed.
  Future<void> restore(String id) => _api.post<Object?>(_path(id), {'action': 'restore'});

  /// Questions the advocate may not have asked yet, from the conversation so
  /// far (`POST /conversations/:id/suggest`). Already asked or dismissed ones
  /// are not offered again.
  Future<List<ConversationSuggestion>> suggest(String id) async {
    final res = await _api.post<Object?>('${_path(id)}/suggest', const <String, Object?>{}, timeout: const Duration(seconds: 40));
    final list = res is Map ? res['questions'] : null;
    if (list is! List) return const [];
    return [
      for (final q in list)
        if (q is Map && q['id'] is String && q['question'] is String && (q['question'] as String).trim().isNotEmpty)
          ConversationSuggestion(id: q['id'] as String, question: q['question'] as String, why: q['why'] is String ? q['why'] as String : ''),
    ];
  }

  /// Marks a suggested question asked, dismissed or open again.
  Future<void> markSuggestion(String id, String suggestion, SuggestionState state) =>
      _api.post<Object?>('${_path(id)}/suggest', {'action': 'mark', 'id': suggestion, 'state': state.wire});

  static String _matterOf(Object? res, String fallback) {
    final m = res is Map ? res['matter'] : null;
    if (m is String && m.isNotEmpty) return m;
    if (m is Map && m['id'] is String) return m['id'] as String;
    return fallback;
  }
}

final conversationApiProvider = Provider<ConversationApi>((ref) => ConversationApi(ref.watch(osApiProvider)));

/// `POST /client-calls`: Lisa calls the client for [gaps] (ids from
/// [conversation]'s gaps). The tap is the approval (the server records it).
/// Returns the call's id.
Future<String> requestClientCall(
  OsApi api, {
  required String matter,
  required List<String> gaps,
  String? client,
  String? phone,
  String? language,
  String? conversation,
  bool callMeWithResult = false,
}) async {
  final res = await api.post<Object?>('/client-calls', {
    'matter': matter,
    'gaps': gaps,
    if (conversation != null && conversation.isNotEmpty) 'conversation': conversation,
    if (client != null && client.isNotEmpty) 'client': client,
    if (phone != null && phone.isNotEmpty) 'phone': phone,
    if (language != null && language.isNotEmpty) 'language': language,
    'notify': callMeWithResult ? 'call' : 'push',
  });
  final id = res is Map ? res['id'] : null;
  return id is String ? id : '';
}

/// `POST /client-calls/:id {action}`: `cancel` or `retry`.
Future<void> clientCallAction(OsApi api, String id, String action) => api.post<Object?>('/client-calls/${Uri.encodeComponent(id)}', {'action': action});

/// `PATCH /clients/:id`: the client's phone and language for calls.
Future<void> updateClientContact(OsApi api, String id, {required String phone, required String language}) =>
    api.patch<Object?>('/clients/${Uri.encodeComponent(id)}', {'phone': phone, 'language': language});

/// A phone number as the server wants it: `+91` and the digits. Ten digits
/// on their own are read as an Indian mobile; a leading 0 is a trunk prefix.
/// Null when it cannot be a phone number.
String? normalizePhone(String raw, {String country = '91'}) {
  final t = raw.trim();
  if (t.isEmpty) return null;
  final plus = t.startsWith('+');
  var d = t.replaceAll(RegExp(r'\D'), '');
  if (plus) return d.length >= 8 && d.length <= 15 ? '+$d' : null;
  if (d.startsWith('00')) d = d.substring(2);
  if (d.length == 11 && d.startsWith('0')) d = d.substring(1);
  if (d.length == 10) return '+$country$d';
  if (d.length >= 11 && d.length <= 15) return '+$d';
  return null;
}
