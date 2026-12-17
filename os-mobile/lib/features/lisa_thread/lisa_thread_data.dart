import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/file_rules.dart';
import '../../core/me.dart';
import '../../core/files/temp_files.dart' show deleteScratchCopy, scratchRootsProvider;
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../documents/upload_controller.dart';
import '../matters/matter_controller.dart' show matterFilter;
import '../today/today_data.dart' show Part;

// ---------------------------------------------------------------------------
// The matter's conversation with Lisa: the same records and request as the
// web's Lisa tab (components/os/matter/lisa-tab.tsx, lisa-composer.tsx).
// ---------------------------------------------------------------------------

/// Files per question, as the server takes them (`attachments` max 10).
const int kMaxAttachments = 10;

/// The longest question the server takes (`content` max 8000).
const int kMaxQuestionLength = 8000;

/// Where files attached to a question are filed in the matter record (the web's folder).
const String kChatFolder = 'lisa-chat';

/// The most recent messages, newest first: the thread is drawn from the bottom up.
LiveQuery matterMessagesQuery(String matterId) => LiveQuery('messages', filter: matterFilter(matterId), sort: '-created', perPage: 200);

/// The matter's messages, newest first, live.
final matterMessagesProvider = Provider.autoDispose.family<Part<List<Message>>, String>((ref, matterId) {
  final v = ref.watch(liveListProvider(matterMessagesQuery(matterId)));
  final records = v.value;
  if (records != null) return Part<List<Message>>([for (final r in records) Message.fromRecord(r)]);
  if (v.hasError) return Part<List<Message>>(const [], error: v.error);
  return const Part<List<Message>>([], loading: true);
});

/// `POST /api/os/matters/:id/messages`: asks Lisa [content] in the matter, with
/// files already added to the matter record. Lisa's answer arrives as a new
/// message over realtime. Returns the question's id.
Future<String> postLisaMessage(OsApi api, String matterId, String content, {List<MessageAttachment> attachments = const []}) async {
  final res = await api.post<Object?>('/matters/${Uri.encodeComponent(matterId)}/messages', {
    'content': content,
    if (attachments.isNotEmpty)
      'attachments': [
        for (final a in attachments)
          {'source': a.source, 'name': a.name, 'size': a.size, if (a.mime.isNotEmpty) 'mime': a.mime},
      ],
  });
  final id = res is Map ? res['id'] : null;
  return id is String ? id : '';
}

// ---------------------------------------------------------------------------
// The thread as the screen draws it
// ---------------------------------------------------------------------------

/// One row of the thread, newest first.
@immutable
sealed class ThreadEntry {
  const ThreadEntry();

  /// Stable across updates, so a reply that lands replaces its own row in place.
  String get key;
}

/// A message on record.
class MessageEntry extends ThreadEntry {
  const MessageEntry(this.message);

  final Message message;

  @override
  String get key => message.id;
}

/// A question Lisa has not picked up yet: her reply has no record so far, so
/// the thread shows her starting on it.
class AwaitingReplyEntry extends ThreadEntry {
  const AwaitingReplyEntry(this.question);

  final Message question;

  @override
  String get key => 'awaiting-${question.id}';
}

/// The rows to draw for [newestFirst]: the messages, with a reply on its way
/// in front of a question still in flight.
List<ThreadEntry> threadEntries(List<Message> newestFirst) {
  final out = <ThreadEntry>[];
  final first = newestFirst.firstOrNull;
  if (first != null && first.role == MessageRole.user && first.status.isInFlight) out.add(AwaitingReplyEntry(first));
  for (final m in newestFirst) {
    out.add(MessageEntry(m));
  }
  return out;
}

/// The question a reply at [index] of [newestFirst] answers: the nearest older question.
Message? questionBefore(List<Message> newestFirst, int index) {
  for (var i = index + 1; i < newestFirst.length; i++) {
    if (newestFirst[i].role == MessageRole.user) return newestFirst[i];
  }
  return null;
}

/// What Lisa is doing while she answers [question]: reading the files attached
/// to it, or the matter record ([documents] read so far, 0 when unknown).
String readingLabel(Message? question, int documents) {
  final files = question?.attachments.length ?? 0;
  if (files == 1) return 'Lisa is reading the attached file';
  if (files > 1) return 'Lisa is reading the $files attached files';
  if (documents == 1) return 'Lisa is reading the 1 document in the ${terms.matter} record';
  if (documents > 1) return 'Lisa is reading $documents documents in the ${terms.matter} record';
  return 'Lisa is reading the ${terms.matter} record';
}

/// The documents Lisa answers from: the ones she has read (the engine's own rule).
int readableDocuments(List<Source> sources) =>
    sources.where((s) => s.status == SourceStatus.indexed || s.status == SourceStatus.reviewed || s.status == SourceStatus.reviewing).length;

/// A reply's actions sorted the way the web shows them.
@immutable
class ReplyActions {
  const ReplyActions({
    this.verification,
    this.graph,
    this.graphSkipped,
    this.imported,
    this.remembered = const [],
    this.objectives = const [],
    this.followUps = const [],
  });

  factory ReplyActions.of(Message m) {
    MessageAction? find(String kind) => m.actions.where((a) => a.kind == kind).firstOrNull;
    const notes = {'remembered', 'imported', 'graph', 'graph_skipped', 'verification'};
    final buttons = [
      for (final a in m.actions)
        if (a.label.isNotEmpty && !notes.contains(a.kind)) a,
    ];
    return ReplyActions(
      verification: find('verification'),
      graph: find('graph'),
      graphSkipped: find('graph_skipped'),
      imported: find('imported'),
      remembered: [
        for (final a in m.actions)
          if (a.kind == 'remembered' && a.label.isNotEmpty) a,
      ],
      objectives: [
        for (final a in buttons)
          if (a.kind == 'objective') a,
      ],
      followUps: [
        for (final a in buttons)
          if (a.kind != 'objective') a,
      ],
    );
  }

  /// The accuracy check Lisa ran on her answer.
  final MessageAction? verification;
  final MessageAction? graph;
  final MessageAction? graphSkipped;

  /// Set when the message came over from the previous version of CouncilGPT.
  final MessageAction? imported;
  final List<MessageAction> remembered;

  /// "Run this as a plan".
  final List<MessageAction> objectives;

  /// Questions to ask next.
  final List<MessageAction> followUps;
}

/// Whether the accuracy check found every statement supported.
bool verificationPassed(MessageAction v) => v.status == 'verified' || v.status == 'corrected';

final _evidenceMark = RegExp(r'\s?\[\[E:[a-z0-9]+\]\]');
final _passageMark = RegExp(r'\s?\[P\d+\]');
final _issueMark = RegExp(r'\s?\[I:[a-z0-9]+\]');

/// [content] without the citation marks, for copying.
String plainMessageText(String content) => content.replaceAll(_evidenceMark, '').replaceAll(_passageMark, '').replaceAll(_issueMark, '').trim();

/// What a question with files and no words asks.
String defaultFilesQuestion(int files) => files > 1 ? 'Please review the attached files.' : 'Please review the attached file.';

// ---------------------------------------------------------------------------
// The composer's draft and sending
// ---------------------------------------------------------------------------

/// A file attached to the question being written.
@immutable
class DraftFile {
  const DraftFile({required this.file, required this.size, this.sourceId});

  final UploadFile file;
  final int size;

  /// The document it became, once it is in the matter record. Sending again does not add it twice.
  final String? sourceId;

  String get name => file.name;

  DraftFile withSource(String id) => DraftFile(file: file, size: size, sourceId: id);
}

enum DraftStage {
  idle,

  /// The attached files are going into the matter record.
  uploading,

  /// The question is on its way.
  sending,
}

@immutable
class LisaDraftState {
  const LisaDraftState({this.text = '', this.files = const [], this.stage = DraftStage.idle});

  final String text;
  final List<DraftFile> files;
  final DraftStage stage;

  bool get busy => stage != DraftStage.idle;

  /// Something to send: words, or files to ask about.
  bool get canSend => !busy && (text.trim().isNotEmpty || files.isNotEmpty);

  LisaDraftState copyWith({String? text, List<DraftFile>? files, DraftStage? stage}) =>
      LisaDraftState(text: text ?? this.text, files: files ?? this.files, stage: stage ?? this.stage);
}

/// What became of files offered to the composer.
@immutable
class AttachOutcome {
  const AttachOutcome({this.added = 0, this.rejected = const [], this.overLimit = 0});

  final int added;

  /// One line per file turned down, naming it and the rule.
  final List<String> rejected;

  /// Files left out because the question already had [kMaxAttachments].
  final int overLimit;

  /// What to tell the person, or null when everything was attached.
  String? get message {
    final parts = [
      ...rejected,
      if (overLimit > 0) 'Up to $kMaxAttachments files per question. ${overLimit == 1 ? 'One file was' : '$overLimit files were'} not attached.',
    ];
    return parts.isEmpty ? null : parts.join('\n');
  }
}

/// The question being written in one matter, kept while the person moves
/// between tabs. Sending adds the attached files to the matter record first
/// (origin `chat`), then asks.
class LisaDraft extends Notifier<LisaDraftState> {
  LisaDraft(this.matterId);

  final String matterId;

  @override
  LisaDraftState build() {
    // A new person (or nobody, after sign-out) starts with an empty question:
    // one lawyer's half-written words never show to the next.
    ref.watch(meProvider.select((u) => u?.id));
    return const LisaDraftState();
  }

  void setText(String text) {
    if (text != state.text) state = state.copyWith(text: text);
  }

  /// Attaches [files], each checked against the file rules first. Files over
  /// [kMaxAttachments] and repeats of a file already attached are left out.
  Future<AttachOutcome> attach(List<UploadFile> files) async {
    final rejected = <String>[];
    final ok = <DraftFile>[];
    for (final f in files) {
      final size = await _sizeOf(f);
      final reason = size == null ? '${f.name} could not be read. It may have been moved or deleted.' : FileRule.check(f.name, size);
      if (reason != null) {
        rejected.add(reason);
        await _forget(f);
      } else {
        ok.add(DraftFile(file: f, size: size!));
      }
    }
    final merged = [...state.files];
    var added = 0;
    var over = 0;
    for (final d in ok) {
      if (merged.any((m) => m.name == d.name && m.size == d.size)) {
        await _forget(d.file);
        continue;
      }
      if (merged.length >= kMaxAttachments) {
        over++;
        await _forget(d.file);
        continue;
      }
      merged.add(d);
      added++;
    }
    state = state.copyWith(files: merged);
    return AttachOutcome(added: added, rejected: rejected, overLimit: over);
  }

  /// Takes a file off the question, and the copy the phone made of it.
  Future<void> remove(DraftFile file) async {
    if (state.busy) return;
    state = state.copyWith(files: [
      for (final f in state.files)
        if (!identical(f, file)) f,
    ]);
    if (file.sourceId == null) await _forget(file.file);
  }

  /// Sends the question. Returns null when it went, otherwise what to tell the
  /// person; the words and files stay so it can be sent again, and files
  /// already added to the matter are not added twice.
  Future<String?> send() async {
    final s = state;
    if (!s.canSend) return null;
    final content = s.text.trim().isNotEmpty ? s.text.trim() : defaultFilesQuestion(s.files.length);
    var files = s.files;
    final waiting = [
      for (final f in files)
        if (f.sourceId == null) f,
    ];
    if (waiting.isNotEmpty) {
      state = s.copyWith(stage: DraftStage.uploading);
      final List<UploadItem> ended;
      try {
        ended = await ref
            .read(uploadControllerProvider.notifier)
            .uploadEach(matterId, [for (final f in waiting) f.file], folder: kChatFolder, origin: chatUploadOrigin);
      } catch (_) {
        state = state.copyWith(stage: DraftStage.idle);
        return 'Could not add the files to the ${terms.matter}. Try again.';
      }
      final sources = <UploadFile, String>{
        for (final i in ended)
          if (i.sourceId != null) i.file: i.sourceId!,
      };
      files = [for (final f in files) sources[f.file] != null ? f.withSource(sources[f.file]!) : f];
      state = state.copyWith(files: files);
      final failed = ended.where((i) => i.sourceId == null).firstOrNull;
      if (failed != null) {
        state = state.copyWith(stage: DraftStage.idle);
        return failed.error ?? 'Could not add ${failed.name} to the ${terms.matter}. Try again.';
      }
    }
    state = state.copyWith(stage: DraftStage.sending);
    try {
      await postLisaMessage(ref.read(osApiProvider), matterId, content, attachments: [
        for (final f in files) MessageAttachment(source: f.sourceId!, name: f.name, size: f.size),
      ]);
    } on ApiError catch (e) {
      state = state.copyWith(stage: DraftStage.idle);
      return e.message;
    } catch (_) {
      state = state.copyWith(stage: DraftStage.idle);
      return ApiError.serverMessage;
    }
    // Whatever was typed while it went is kept; what went is cleared.
    state = LisaDraftState(text: state.text.trim() == s.text.trim() ? '' : state.text);
    return null;
  }

  /// Asks [question] again, with the files it had. Returns null when it went,
  /// otherwise what to tell the person.
  Future<String?> retry(Message question) async {
    if (state.busy) return null;
    state = state.copyWith(stage: DraftStage.sending);
    try {
      await postLisaMessage(ref.read(osApiProvider), matterId, question.content, attachments: question.attachments);
      return null;
    } on ApiError catch (e) {
      return e.message;
    } catch (_) {
      return ApiError.serverMessage;
    } finally {
      state = state.copyWith(stage: DraftStage.idle);
    }
  }

  Future<int?> _sizeOf(UploadFile f) async {
    if (f.bytes != null) return f.bytes!.length;
    try {
      return await File(f.path!).length();
    } on FileSystemException {
      return null;
    }
  }

  /// The copy the phone made of a picked file, when it will not be sent.
  Future<void> _forget(UploadFile f) async {
    final path = f.path;
    if (path == null) return;
    try {
      await deleteScratchCopy(path, await ref.read(scratchRootsProvider)());
    } catch (_) {
      // The purge on start and sign-out gets it.
    }
  }
}

final lisaDraftProvider = NotifierProvider.family<LisaDraft, LisaDraftState, String>(LisaDraft.new);
