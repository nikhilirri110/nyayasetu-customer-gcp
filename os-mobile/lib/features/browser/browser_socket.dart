import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_error.dart';
import '../../core/site.dart';
import 'browser_data.dart';

/// One open connection to the browser service: text messages in, text out.
abstract interface class BrowserSocket {
  Stream<Object?> get messages;
  void send(String message);
  Future<void> close();
}

typedef BrowserSocketConnector = Future<BrowserSocket> Function(Uri url);

class _IoBrowserSocket implements BrowserSocket {
  _IoBrowserSocket(this._ws);

  final WebSocket _ws;

  /// Sends no Origin header, which the browser service's ticket check allows.
  /// A socket that opens only after the time limit is closed at once, and an
  /// open one is pinged so a dead link is noticed.
  static Future<BrowserSocket> connect(Uri url) async {
    final opening = WebSocket.connect(url.toString());
    final WebSocket ws;
    try {
      ws = await opening.timeout(const Duration(seconds: 15));
    } on TimeoutException {
      unawaited(opening.then((late) => late.close(), onError: (Object _) {}));
      rethrow;
    }
    ws.pingInterval = const Duration(seconds: 20);
    return _IoBrowserSocket(ws);
  }

  @override
  Stream<Object?> get messages => _ws;

  @override
  void send(String message) => _ws.add(message);

  @override
  Future<void> close() => _ws.close();
}

/// Opens the live view's socket. Replaced in tests.
final browserSocketConnectorProvider = Provider<BrowserSocketConnector>((ref) => _IoBrowserSocket.connect);

/// What the live view can show about its connection.
enum LiveStatus {
  connecting,
  live,

  /// The socket closed; a new ticket is on its way.
  reconnecting,

  /// The ticket could not be had and trying again later may help.
  failed,

  /// The lawyer may not watch this browser, or the site does not run one: no retry.
  refused,
}

/// What the browser service says about its browser.
@immutable
class LiveBrowserState {
  const LiveBrowserState({this.humanControl = false, this.note = '', this.url = '', this.open = false});

  /// Someone at a computer has taken over.
  final bool humanControl;
  final String note;

  /// The page the browser is on.
  final String url;
  final bool open;
}

/// The live view of one browser (a matter's, or the lawyer's own): asks for a
/// ticket, opens the socket, keeps only the newest frame, and reconnects with a
/// fresh ticket when the socket drops. It only watches until the lawyer takes
/// over ([take]); then taps, typing and scrolling go to the page ([send]) until
/// they hand back ([giveBack]).
class LiveBrowserConnection extends ChangeNotifier {
  LiveBrowserConnection({
    required this.matterId,
    required this.api,
    required this.connector,
    required this.siteBase,
    this.retryAfterClose = const Duration(seconds: 3),
    this.retryAfterError = const Duration(seconds: 5),
  });

  final String? matterId;
  final BrowserApi api;
  final BrowserSocketConnector connector;
  final String siteBase;
  final Duration retryAfterClose;
  final Duration retryAfterError;

  LiveStatus status = LiveStatus.connecting;
  LiveBrowserState state = const LiveBrowserState();

  /// Plain words for a failure or a message from the browser service.
  String? message;

  /// The newest frame, decoded (JPEG bytes). Null until the first arrives.
  Uint8List? frame;
  int frameWidth = 1280;
  int frameHeight = 800;

  BrowserSocket? _socket;
  StreamSubscription<Object?>? _sub;
  Timer? _retry;
  var _disposed = false;
  var _paused = false;
  int _generation = 0;

  /// The newest frame not yet drawn, and whether a decode is already booked.
  String? _pendingFrame;
  int? _pendingW;
  int? _pendingH;
  var _frameBooked = false;

  /// How many frames have been decoded (tests check that bursts are coalesced).
  @visibleForTesting
  int decodedFrames = 0;

  /// This phone asked to drive (and has not handed back since).
  bool takenHere = false;

  /// Sends one message to the browser service; false when the socket is not open.
  bool send(Map<String, Object?> message) {
    final s = _socket;
    if (s == null || _disposed || status != LiveStatus.live) return false;
    try {
      s.send(jsonEncode(message));
      return true;
    } catch (_) {
      return false;
    }
  }

  /// Pauses Lisa and hands the page to the lawyer.
  bool take() {
    final ok = send({'type': 'take'});
    if (ok) {
      takenHere = true;
      notifyListeners();
    }
    return ok;
  }

  /// Hands the page back to Lisa.
  bool giveBack() {
    final ok = send({'type': 'return'});
    if (ok) {
      takenHere = false;
      notifyListeners();
    }
    return ok;
  }

  /// Sends [messages] in order, only while someone has control.
  void sendAll(List<Map<String, Object?>> messages) {
    if (!state.humanControl) return;
    for (final m in messages) {
      send(m);
    }
  }

  void start() {
    if (_disposed) return;
    _paused = false;
    unawaited(_connect());
  }

  /// The app went to the background: close the socket (frames are not drawn
  /// anyway) until [start] is called again.
  void pause() {
    _paused = true;
    _generation++;
    _retry?.cancel();
    _closeSocket();
  }

  Future<void> _connect() async {
    _retry?.cancel();
    _closeSocket();
    final gen = ++_generation;
    _set(status == LiveStatus.live || status == LiveStatus.reconnecting ? LiveStatus.reconnecting : LiveStatus.connecting);
    try {
      final t = await api.ticket(matterId: matterId);
      if (_stale(gen)) return;
      final socket = await connector(browserSocketUri(siteBase: siteBase, url: t.url, ticket: t.ticket));
      if (_stale(gen)) {
        unawaited(socket.close());
        return;
      }
      _socket = socket;
      message = null;
      _set(LiveStatus.live);
      _sub = socket.messages.listen(
        _onMessage,
        onDone: () => _dropped(gen),
        onError: (Object _) => _dropped(gen),
        cancelOnError: true,
      );
    } on ApiError catch (e) {
      if (_stale(gen)) return;
      message = e.message;
      if (e.isForbidden || e.isNotFound) {
        _set(LiveStatus.refused);
      } else {
        _set(LiveStatus.failed);
        _retry = Timer(retryAfterError, () => unawaited(_connect()));
      }
    } catch (_) {
      if (_stale(gen)) return;
      message = 'Could not open the browser.';
      _set(LiveStatus.failed);
      _retry = Timer(retryAfterError, () => unawaited(_connect()));
    }
  }

  bool _stale(int gen) => _disposed || _paused || gen != _generation;

  void _dropped(int gen) {
    if (_stale(gen)) return;
    _socket = null;
    _sub = null;
    _set(LiveStatus.reconnecting);
    _retry = Timer(retryAfterClose, () => unawaited(_connect()));
  }

  void _onMessage(Object? raw) {
    if (_disposed || raw is! String) return;
    Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } catch (_) {
      return;
    }
    if (decoded is! Map) return;
    switch (decoded['type']) {
      case 'frame':
        final data = decoded['data'];
        if (data is! String || data.isEmpty) return;
        _pendingFrame = data;
        _pendingW = _int(decoded['w']);
        _pendingH = _int(decoded['h']);
        _bookFrame();
      case 'state':
        if (decoded['control'] != 'human') takenHere = false;
        state = LiveBrowserState(
          humanControl: decoded['control'] == 'human',
          note: '${decoded['note'] ?? ''}'.trim(),
          url: '${decoded['url'] ?? ''}'.trim(),
          open: decoded['open'] == true,
        );
        notifyListeners();
      case 'error':
        message = '${decoded['message'] ?? 'Browser error'}';
        notifyListeners();
    }
  }

  /// Frames can arrive faster than the screen draws. Only the newest one is
  /// decoded, once per drawn frame; older ones in the same burst are dropped.
  void _bookFrame() {
    if (_frameBooked) return;
    _frameBooked = true;
    SchedulerBinding.instance.addPostFrameCallback((_) => _drawPending());
    SchedulerBinding.instance.scheduleFrame();
  }

  void _drawPending() {
    _frameBooked = false;
    final data = _pendingFrame;
    _pendingFrame = null;
    if (_disposed || data == null) return;
    final Uint8List next;
    try {
      next = base64Decode(data);
    } on FormatException {
      return;
    }
    // Each frame is its own image; drop the one before from the image cache so
    // a long watch holds one or two frames, not dozens.
    _evict(frame);
    frame = next;
    decodedFrames++;
    frameWidth = _pendingW ?? frameWidth;
    frameHeight = _pendingH ?? frameHeight;
    notifyListeners();
  }

  static void _evict(Uint8List? bytes) {
    if (bytes != null) PaintingBinding.instance.imageCache.evict(MemoryImage(bytes));
  }

  static int? _int(Object? v) => v is num && v > 0 ? v.toInt() : null;

  void _set(LiveStatus s) {
    status = s;
    if (!_disposed) notifyListeners();
  }

  void _closeSocket() {
    unawaited(_sub?.cancel());
    _sub = null;
    final s = _socket;
    _socket = null;
    if (s != null) unawaited(s.close().catchError((Object _) {}));
  }

  @override
  void dispose() {
    _evict(frame);
    _disposed = true;
    _generation++;
    _retry?.cancel();
    _closeSocket();
    super.dispose();
  }
}

/// A connection for [matterId]'s browser (null: the lawyer's own), with this
/// app's API, socket and site.
LiveBrowserConnection liveBrowserConnection(WidgetRef ref, String? matterId) => LiveBrowserConnection(
  matterId: matterId,
  api: ref.read(browserApiProvider),
  connector: ref.read(browserSocketConnectorProvider),
  siteBase: ref.read(siteProvider).baseUrl,
);
