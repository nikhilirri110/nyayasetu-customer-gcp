import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart' show TextEditingController;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image/image.dart' as img;
import 'package:image_picker/image_picker.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/router.dart';
import '../../app/routes.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/pickers.dart';
import '../../core/mic.dart';
import '../../core/pb/pb_client.dart';
import '../../core/site.dart';
import '../approvals/pending_approvals.dart';
import '../documents/upload_controller.dart';
import '../matters/shell_matters.dart';
import '../new_matter/intake_controller.dart';
import 'audio_io.dart';
import 'dictation.dart';
import 'voice_new_matter.dart';
import 'voice_protocol.dart';
import 'voice_session.dart';
import 'voice_tools.dart';

/// `VOICE_LANGUAGES`: what the gateway accepts, with the menu's labels.
const voiceLanguages = <String, String>{'auto': 'Auto', 'en-US': 'English', 'en-IN': 'English (India)', 'te-IN': 'తెలుగు', 'hi-IN': 'हिन्दी'};

/// The languages offered on a site, in menu order (`voiceLanguagesFor`).
List<String> voiceLanguagesFor(Site site) => site == Site.india ? const ['auto', 'en-IN', 'hi-IN', 'te-IN'] : const ['auto', 'en-US', 'te-IN', 'hi-IN'];

const _languageKey = 'voice.language';

/// Where a file picker Lisa asked for stands.
enum FileAsk { choosing, sending, done, failed }

/// Lisa asked the lawyer for documents (`request_documents`).
@immutable
class VoiceFileRequest {
  const VoiceFileRequest({required this.purpose, this.matter, this.state = FileAsk.choosing, this.names = const [], this.error});

  final String purpose;

  /// The matter they join; null on the new-matter form (Lisa reads them into the form).
  final VoiceMatter? matter;
  final FileAsk state;
  final List<String> names;
  final String? error;

  VoiceFileRequest copyWith({FileAsk? state, List<String>? names, String? error}) =>
      VoiceFileRequest(purpose: purpose, matter: matter, state: state ?? this.state, names: names ?? this.names, error: error);
}

/// Everything the voice view and the pill show.
@immutable
class VoiceState {
  const VoiceState({
    this.status = VoiceStatus.idle,
    this.lines = const [],
    this.activity,
    this.error,
    this.micRefused = false,
    this.muted = false,
    this.route = AudioRoute.speaker,
    this.textReplies = false,
    this.fileRequest,
    this.notice,
    this.startedAt,
    this.language = 'auto',
    this.noEchoCancellation = false,
    this.parting,
  });

  final VoiceStatus status;
  final List<VoiceLine> lines;
  final String? activity;
  final String? error;
  final bool micRefused;
  final bool muted;
  final AudioRoute route;
  final bool textReplies;
  final VoiceFileRequest? fileRequest;

  /// A passing message about something the lawyer did in the view (a photo too large).
  final String? notice;

  /// When this conversation started, for the pill's clock.
  final DateTime? startedAt;
  final String language;

  /// The phone could not turn on echo cancellation (headphones work better).
  final bool noEchoCancellation;

  /// Why a conversation ended while the lawyer was elsewhere in the app: the
  /// pill stays a few seconds to say so.
  final String? parting;

  bool get live => status == VoiceStatus.listening || status == VoiceStatus.thinking || status == VoiceStatus.speaking;

  /// Starting, talking or reconnecting: the microphone is Lisa's and the pill shows.
  bool get active => live || status == VoiceStatus.connecting || status == VoiceStatus.reconnecting;
  bool get finished => status == VoiceStatus.ended || status == VoiceStatus.error;

  VoiceState copyWith({
    String? language,
    VoiceFileRequest? fileRequest,
    bool clearFileRequest = false,
    String? notice,
    bool clearNotice = false,
    String? parting,
    bool clearParting = false,
  }) => VoiceState(
    status: status,
    lines: lines,
    activity: activity,
    error: error,
    micRefused: micRefused,
    muted: muted,
    route: route,
    textReplies: textReplies,
    fileRequest: clearFileRequest ? null : (fileRequest ?? this.fileRequest),
    notice: clearNotice ? null : (notice ?? this.notice),
    startedAt: startedAt,
    language: language ?? this.language,
    noEchoCancellation: noEchoCancellation,
    parting: clearParting ? null : (parting ?? this.parting),
  );
}

/// Opens the gateway socket; tests point it at a fake gateway.
final voiceSocketConnectorProvider = Provider<VoiceSocketConnector?>((ref) => null);

/// How long the session waits before retrying a dropped socket.
final voiceReconnectDelayProvider = Provider<Duration>((ref) => const Duration(seconds: 1));

/// Takes a photo (or picks one) for Lisa to see, re-encoded as a JPEG small
/// enough for the gateway. Null when cancelled.
final voicePhotoPickerProvider = Provider<Future<Uint8List?> Function({required bool camera})>((ref) {
  return ({required bool camera}) async {
    final shot = await ImagePicker().pickImage(
      source: camera ? ImageSource.camera : ImageSource.gallery,
      maxWidth: 1280,
      maxHeight: 1280,
      imageQuality: 70,
      requestFullMetadata: false,
    );
    if (shot == null) return null;
    final bytes = await shot.readAsBytes();
    try {
      await File(shot.path).delete();
    } catch (_) {}
    return bytes;
  };
});

/// [bytes] (any image the phone gives: JPEG, PNG, WebP...) as a JPEG small
/// enough for the gateway (base64 under [voiceMaxImageChars]), turned upright
/// and scaled down step by step until it fits; null when it cannot be read or
/// never fits. Runs in an isolate ([compute]).
Uint8List? jpegForLisa(Uint8List bytes) {
  bool fits(int n) => (n + 2) ~/ 3 * 4 < voiceMaxImageChars;
  final isJpeg = bytes.length > 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF;
  // A small JPEG goes as it is, unless it was taken sideways: the gateway does
  // not read the orientation tag, so Lisa would see it on its side.
  if (isJpeg && fits(bytes.length)) {
    final orientation = img.decodeJpgExif(bytes)?.imageIfd.orientation ?? 1;
    if (orientation == 1) return bytes;
  }
  final decoded = img.decodeImage(bytes);
  if (decoded == null) return null;
  final upright = img.bakeOrientation(decoded);
  for (final (side, quality) in const [(1280, 70), (1024, 60), (800, 55), (640, 50)]) {
    final wide = upright.width >= upright.height;
    final scaled = (wide ? upright.width : upright.height) > side
        ? img.copyResize(upright, width: wide ? side : null, height: wide ? null : side, interpolation: img.Interpolation.average)
        : upright;
    final out = img.encodeJpg(scaled, quality: quality);
    if (fits(out.length)) return out;
  }
  return null;
}

/// The recap of the last conversation is offered to the next one for this long.
const _recapFor = Duration(hours: 2);

/// Lisa voice for the whole app: one conversation at a time, started from the
/// orb, shown full screen (`/voice`) or as the pill above the tab bar, and
/// kept going across navigation and with the screen locked. Runs the voice
/// model's tools through [VoiceToolRunner] on the app's own router, data and
/// new-matter form.
class VoiceController extends Notifier<VoiceState> implements VoiceToolHost {
  VoiceSession? _session;
  late final VoiceToolRunner _runner = VoiceToolRunner(this);
  Timer? _contextTimer;
  String _lastContext = '';
  ({DateTime at, String page, String text})? _recap;
  VoiceMatter? _lastOpened;
  List<VoiceLine> _lines = const [];
  Timer? _partingTimer;

  /// How long the pill stays to say why a conversation ended off the voice screen.
  static const partingFor = Duration(seconds: 6);

  /// The pill's message went away (the lawyer dismissed it).
  void dismissParting() {
    _partingTimer?.cancel();
    state = state.copyWith(clearParting: true);
  }

  @override
  VoiceState build() {
    final mic = ref.read(micOwnerProvider);
    ref.onDispose(() {
      mic.release(MicUser.voice);
      _partingTimer?.cancel();
      _contextTimer?.cancel();
      _session?.removeListener(_sync);
      _session?.dispose();
      _session = null;
    });
    // Signing out ends the conversation.
    ref.listen(authStateProvider, (_, next) {
      if (next == null) unawaited(end());
    });
    String language = 'auto';
    try {
      final saved = ref.read(sharedPreferencesProvider).getString(_languageKey);
      if (saved != null && voiceLanguages.containsKey(saved)) language = saved;
    } catch (_) {
      // No preferences (tests): Auto.
    }
    return VoiceState(language: language);
  }

  GoRouter get _router => ref.read(routerProvider);

  // ---------------------------------------------------------------- the conversation

  /// Starts a conversation, unless one is under way. The view shows itself.
  Future<void> start() async {
    if (state.active) return;
    // One microphone user at a time: a dictation or a call recording must finish first.
    final mic = ref.read(micOwnerProvider);
    if (!mic.claim(MicUser.voice)) {
      state = VoiceState(status: VoiceStatus.error, error: mic.busyMessage(MicUser.voice), lines: _lines, language: state.language);
      return;
    }
    _partingTimer?.cancel();
    _session?.removeListener(_sync);
    _session?.dispose();
    final session = VoiceSession(
      api: ref.read(osApiProvider),
      siteBaseUrl: ref.read(siteProvider).baseUrl,
      audio: ref.read(voiceAudioProvider)(),
      runTool: _runner.run,
      connect: ref.read(voiceSocketConnectorProvider),
      onTurnComplete: _runner.onTurnComplete,
      reconnectDelay: ref.read(voiceReconnectDelayProvider),
      lines: _lines,
    );
    _session = session;
    session.addListener(_sync);
    state = state.copyWith(clearFileRequest: true, clearNotice: true, clearParting: true);
    HapticFeedback.mediumImpact();
    final recap = _recap;
    String? history;
    if (recap != null && DateTime.now().difference(recap.at) < _recapFor) {
      final mins = DateTime.now().difference(recap.at).inMinutes.clamp(1, 999);
      history = 'About $mins minute(s) ago, on the ${recap.page} page:\n${recap.text}';
    }
    await session.start(page: pageName(location), language: state.language, history: history);
  }

  /// Ends the conversation and gives the microphone back.
  Future<void> end() async {
    if (_session?.active ?? false) HapticFeedback.mediumImpact();
    await _session?.stop();
  }

  void setMuted(bool v) => _session?.setMuted(v);

  Future<void> toggleSpeaker() async {
    final s = _session;
    if (s == null) return;
    await s.setSpeaker(s.route != AudioRoute.speaker);
  }

  /// A suggestion the lawyer tapped: said to Lisa as typed text.
  void say(String text) {
    if (state.live) _session?.say(text);
  }

  /// A new language takes a fresh session (the gateway fixes it at the start).
  Future<void> setLanguage(String language) async {
    if (!voiceLanguages.containsKey(language) || language == state.language) return;
    state = state.copyWith(language: language);
    try {
      await ref.read(sharedPreferencesProvider).setString(_languageKey, language);
    } catch (_) {}
    if (state.active) {
      await end();
      await start();
    }
  }

  /// Opens the phone's settings for this app, to allow the microphone.
  Future<void> openSettings() => ref.read(voiceAudioProvider)().openSettings();

  /// Dictation into a text field (no Lisa audio): see [DictationController].
  Future<void> dictate(TextEditingController field, {void Function(String text)? onText}) =>
      ref.read(dictationProvider.notifier).toggle(field, onText: onText);

  void clearNotice() => state = state.copyWith(clearNotice: true);

  /// Shows Lisa a photo: taken now, or one from the library.
  Future<void> showPhoto({required bool camera}) async {
    final session = _session;
    if (session == null || !state.live) return;
    Uint8List? bytes;
    try {
      bytes = await ref.read(voicePhotoPickerProvider)(camera: camera);
    } on PlatformException catch (e) {
      final denied = e.code.contains('denied') || e.code.contains('access');
      state = state.copyWith(notice: denied ? 'CouncilGPT cannot use the ${camera ? 'camera' : 'photo library'}. Allow it in Settings.' : 'Could not get the photo. Try again.');
      return;
    }
    if (bytes == null) return;
    final jpeg = await compute(jpegForLisa, bytes);
    if (jpeg == null) {
      state = state.copyWith(notice: 'That photo could not be prepared for Lisa. Try another one.');
      return;
    }
    final data = base64Encode(jpeg);
    session.image(data);
    session.note('The lawyer is showing you a photo${camera ? ' they just took' : ''}. Look at it and help with what they ask.');
    state = state.copyWith(notice: 'Lisa can see the photo.');
  }

  // ---------------------------------------------------------------- files Lisa asked for

  void dismissFileRequest() {
    if (state.fileRequest == null) return;
    state = state.copyWith(clearFileRequest: true);
    _session?.note('The lawyer dismissed the file picker.');
  }

  Future<void> chooseFiles() async {
    final ask = state.fileRequest;
    if (ask == null) return;
    List<UploadFile> files;
    try {
      files = await ref.read(pickersProvider).files();
    } on PickerFailure catch (e) {
      state = state.copyWith(fileRequest: ask.copyWith(state: FileAsk.failed, error: e.message));
      return;
    }
    if (files.isEmpty) return;
    final names = [for (final f in files) f.name];
    state = state.copyWith(fileRequest: ask.copyWith(state: FileAsk.sending, names: names));
    try {
      final matter = ask.matter;
      if (matter != null) {
        final ids = await ref.read(uploadControllerProvider.notifier).upload(matter.id, files);
        if (ids.isEmpty) throw const VoiceToolFailure('None of the files could be added.');
        _session?.note('The lawyer added ${ids.length} file(s) to ${matter.name}: ${names.join(', ')}. Lisa will index them and report what changed.');
      } else if (ref.exists(intakeProvider)) {
        unawaited(ref.read(intakeProvider.notifier).addDocuments(files));
        _session?.note(
          'The lawyer added ${files.length} file(s) to the new matter: ${names.join(', ')}. Lisa is reading them and will fill the form from what she finds.',
        );
      } else {
        throw const VoiceToolFailure('Open the new matter form or a matter first.');
      }
      state = state.copyWith(fileRequest: ask.copyWith(state: FileAsk.done, names: names));
      Timer(const Duration(milliseconds: 1800), () {
        if (state.fileRequest?.state == FileAsk.done) state = state.copyWith(clearFileRequest: true);
      });
    } catch (e) {
      final why = e is ApiError ? e.message : (e is VoiceToolFailure ? e.message : 'unknown error');
      state = state.copyWith(fileRequest: ask.copyWith(state: FileAsk.failed, names: names, error: why));
      _session?.note('Adding the files failed: $why.');
    }
  }

  // ---------------------------------------------------------------- following the session

  void _sync() {
    final s = _session;
    if (s == null) return;
    final wasActive = state.active;
    _lines = s.lines;
    // Gone from a conversation to its end (or an error before it began): the microphone is free.
    if (!s.active && s.status != VoiceStatus.idle) ref.read(micOwnerProvider).release(MicUser.voice);
    // It ended on its own while the lawyer was elsewhere: the pill says why for a few seconds.
    String? parting = state.parting;
    if (wasActive && !s.active && s.error != null && Uri.parse(location).path != AppRoutes.voice) {
      parting = s.error;
      _partingTimer?.cancel();
      _partingTimer = Timer(partingFor, () => state = state.copyWith(clearParting: true));
    }
    state = VoiceState(
      status: s.status,
      lines: _lines,
      activity: s.activity,
      error: s.error,
      micRefused: s.micRefused,
      muted: s.muted,
      route: s.route,
      textReplies: s.textReplies,
      fileRequest: s.active ? state.fileRequest : null,
      notice: state.notice,
      startedAt: s.active ? (wasActive ? state.startedAt : DateTime.now()) : null,
      language: state.language,
      noEchoCancellation: s.noEchoCancellation,
      parting: s.active ? null : parting,
    );
    _keepRecap();
    if (state.live && _contextTimer == null) {
      _lastContext = '';
      _contextTimer = Timer.periodic(const Duration(milliseconds: 1500), (_) => _sendContext());
      _sendContext();
    } else if (!state.live && state.status != VoiceStatus.reconnecting) {
      _contextTimer?.cancel();
      _contextTimer = null;
    }
  }

  /// Level of the microphone or of Lisa's voice, for the orb.
  ValueListenable<double> get micLevel => _session?.micLevel ?? ValueNotifier(0);
  ValueListenable<double> get outLevel => _session?.outLevel ?? ValueNotifier(0);

  void _keepRecap() {
    final said = [
      for (final l in _lines)
        if ((l.role == VoiceLineRole.user || l.role == VoiceLineRole.lisa) && l.text.trim().isNotEmpty) l,
    ];
    if (said.isEmpty) return;
    final recent = said.sublist(said.length > 8 ? said.length - 8 : 0);
    final text = recent.map((l) => '${l.role == VoiceLineRole.user ? 'Lawyer' : 'Lisa'}: ${l.text.trim().length > 300 ? l.text.trim().substring(0, 300) : l.text.trim()}').join('\n');
    _recap = (at: DateTime.now(), page: pageName(location), text: text);
  }

  /// Screen awareness: one compact line of what the lawyer sees, sent silently when it changes.
  void _sendContext() {
    final s = _session;
    if (s == null || !state.live) return;
    final line = screenLine();
    if (line == _lastContext) return;
    _lastContext = line;
    s.context(line);
  }

  @visibleForTesting
  String screenLine() {
    final uri = Uri.parse(location);
    final parts = <String>[];
    final segs = uri.pathSegments;
    if (uri.path == AppRoutes.newMatter) {
      parts.add(form?.snapshot() ?? 'New matter form is loading.');
    } else if (segs.length >= 2 && segs[0] == 'matters') {
      final m = ref.read(shellMattersProvider).all[segs[1]];
      if (m != null) {
        parts.add('Matter ${m.name} (${m.number}), ${uri.queryParameters['tab'] ?? 'overview'} tab. Lisa state: ${m.lisaState.name}.');
      } else {
        parts.add('Page: Matter.');
      }
    } else {
      parts.add('Page: ${pageName(location)}.');
    }
    final pending = pendingApprovals.length;
    if (pending > 0) parts.add('$pending approval(s) waiting.');
    final ask = state.fileRequest;
    if (ask != null) {
      parts.add(ask.state == FileAsk.choosing ? 'File picker open, waiting for the lawyer to choose files for: ${ask.purpose}.' : 'File picker: ${ask.state.name} ${ask.names.length} file(s).');
    }
    return parts.join(' ');
  }

  // ---------------------------------------------------------------- VoiceToolHost

  @override
  String get location {
    try {
      return topLocation(_router);
    } catch (_) {
      return AppRoutes.today;
    }
  }

  @override
  void open(String target) {
    final router = _router;
    // The lawyer should see what Lisa opened: the full-screen view steps aside to the pill.
    if (Uri.parse(location).path == AppRoutes.voice && router.canPop()) router.pop();
    openPath(router, target);
  }

  @override
  List<VoiceMatter> get matters => [
    for (final m in ref.read(shellMattersProvider).live) VoiceMatter(id: m.id, name: m.name, number: m.number),
  ];

  PocketBase get _pb => ref.read(pbProvider);

  static VoiceMatter _matterOf(RecordModel r) {
    final client = r.get<List<RecordModel>>('expand.client', const []);
    return VoiceMatter(
      id: r.id,
      name: r.getStringValue('name'),
      number: r.getStringValue('number'),
      client: client.isEmpty ? '' : client.first.getStringValue('name'),
    );
  }

  @override
  Future<List<VoiceMatter>> searchMatters(String key) async {
    final res = await _pb
        .collection('matters')
        .getList(
          page: 1,
          perPage: 5,
          filter: _pb.filter('status != "closed" && (number = {:k} || name ~ {:k} || client.name ~ {:k})', {'k': key}),
          expand: 'client',
          sort: '-created',
          fields: 'id,name,number,expand.client.name',
        );
    return [for (final r in res.items) _matterOf(r)];
  }

  @override
  Future<VoiceMatter?> matterById(String id) async {
    try {
      return _matterOf(await _pb.collection('matters').getOne(id, expand: 'client', fields: 'id,name,number,expand.client.name'));
    } catch (_) {
      return null;
    }
  }

  @override
  Future<List<VoiceDoc>> documents(String matterId, {required bool documents, required bool workProducts}) async {
    final filter = _pb.filter('matter = {:m}', {'m': matterId});
    final results = await Future.wait([
      documents
          ? _pb.collection('sources').getFullList(filter: filter, fields: 'id,title,filename,created', sort: '-created').catchError((_) => <RecordModel>[])
          : Future.value(<RecordModel>[]),
      workProducts
          ? _pb
                .collection('work_products')
                .getFullList(filter: '$filter && status != "superseded"', fields: 'id,title,created', sort: '-created')
                .catchError((_) => <RecordModel>[])
          : Future.value(<RecordModel>[]),
    ]);
    String titleOf(RecordModel r) {
      final t = r.getStringValue('title');
      return t.isNotEmpty ? t : r.getStringValue('filename');
    }

    return [
      for (final r in results[1]) VoiceDoc(id: r.id, title: titleOf(r), work: true),
      for (final r in results[0]) VoiceDoc(id: r.id, title: titleOf(r), work: false),
    ];
  }

  @override
  List<({String title, String matter})> get pendingApprovals {
    final all = ref.read(shellMattersProvider).all;
    return [for (final a in ref.read(pendingApprovalsProvider)) (title: a.title, matter: all[a.matter]?.name ?? '')];
  }

  @override
  Future<Object?> post(String path, Object body, {Duration? timeout}) => ref.read(osApiProvider).post<Object?>(path, body, timeout: timeout);

  @override
  VoiceForm? get form => NewMatterVoiceForm.isOpen(ref)
      ? NewMatterVoiceForm(
          ref,
          onOpened: (id, name) {
            _lastOpened = VoiceMatter(id: id, name: name);
            _router.go(AppRoutes.matter(id, tab: 'plan'));
          },
          notify: (note) => _session?.note(note),
        )
      : null;

  @override
  Future<VoiceForm?> waitForForm() async {
    final until = DateTime.now().add(const Duration(seconds: 4));
    while (form == null && DateTime.now().isBefore(until)) {
      await Future<void>.delayed(const Duration(milliseconds: 100));
    }
    return form;
  }

  @override
  VoiceMatter? get lastOpened => _lastOpened;

  @override
  void requestDocuments(String purpose, VoiceMatter? matter) {
    state = state.copyWith(fileRequest: VoiceFileRequest(purpose: purpose, matter: matter));
    // The picker is in the full view: bring it back if the pill was showing.
    if (Uri.parse(location).path != AppRoutes.voice) _router.push(AppRoutes.voice);
  }

  @override
  void endConversation() {
    Timer(const Duration(milliseconds: 2500), () {
      unawaited(end());
      if (Uri.parse(location).path == AppRoutes.voice && _router.canPop()) _router.pop();
    });
  }

  @override
  DateTime get lastUserAt => _session?.lastUserAt ?? DateTime.fromMillisecondsSinceEpoch(0);
}

final voiceControllerProvider = NotifierProvider<VoiceController, VoiceState>(VoiceController.new);

/// The page's name as Lisa hears it ("New matter", "Matter", "Today").
String pageName(String location) {
  final path = Uri.parse(location).path;
  if (path.startsWith(AppRoutes.newMatter)) return 'New matter';
  final segs = Uri.parse(location).pathSegments;
  if (segs.length >= 2 && segs[0] == 'matters') return 'Matter';
  final seg = segs.isEmpty || segs.first == 'voice' ? 'today' : segs.first;
  if (seg == 'work') return 'Work product';
  return seg[0].toUpperCase() + seg.substring(1);
}
