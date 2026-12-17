import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/status_dot.dart';
import '../../ui/tone.dart';
import 'browser_socket.dart';
import 'take_over.dart';

/// Lisa's browser, live: the newest frame from the browser service and the page
/// it is on. "Take over" pauses Lisa and lets the lawyer tap, type and scroll
/// on the phone; "Hand back to Lisa" lets her carry on.
class LiveView extends ConsumerStatefulWidget {
  const LiveView({super.key, required this.matterId});

  /// That matter's own browser; null for the lawyer's own.
  final String? matterId;

  @override
  ConsumerState<LiveView> createState() => _LiveViewState();
}

class _LiveViewState extends ConsumerState<LiveView> {
  late LiveBrowserConnection _connection;
  late final AppLifecycleListener _lifecycle;

  /// The app is in the background, or another screen covers this one.
  var _hidden = false;
  var _covered = false;

  @override
  void initState() {
    super.initState();
    _connection = liveBrowserConnection(ref, widget.matterId)..start();
    // Nothing is drawn in the background: close the socket, and reopen it with a new ticket on return.
    // Lambdas, so they always reach the current connection.
    _lifecycle = AppLifecycleListener(
      onHide: () {
        _hidden = true;
        _connection.pause();
      },
      onShow: () {
        _hidden = false;
        if (!_covered) _connection.start();
      },
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // A full screen pushed over this one (not a dialog or a sheet) turns its
    // tickers off: stop watching until it is back on top.
    final covered = !TickerMode.valuesOf(context).enabled;
    if (covered == _covered) return;
    _covered = covered;
    if (covered) {
      _connection.pause();
    } else if (!_hidden) {
      _connection.start();
    }
  }

  @override
  void didUpdateWidget(LiveView old) {
    super.didUpdateWidget(old);
    if (old.matterId != widget.matterId) {
      _connection.dispose();
      _connection = liveBrowserConnection(ref, widget.matterId);
      if (!_hidden && !_covered) _connection.start();
    }
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _connection.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _connection,
      builder: (context, _) => _LiveFrame(connection: _connection),
    );
  }
}

class _LiveFrame extends StatefulWidget {
  const _LiveFrame({required this.connection});

  final LiveBrowserConnection connection;

  @override
  State<_LiveFrame> createState() => _LiveFrameState();
}

class _LiveFrameState extends State<_LiveFrame> {
  final _typing = TextEditingController();
  Offset _dragged = Offset.zero;
  DateTime _lastWheel = DateTime.fromMillisecondsSinceEpoch(0);

  LiveBrowserConnection get c => widget.connection;

  @override
  void dispose() {
    _typing.dispose();
    super.dispose();
  }

  void _tap(Offset local, Size box) {
    final p = framePoint(local, box, frameWidth: c.frameWidth, frameHeight: c.frameHeight);
    if (p == null) return;
    HapticFeedback.selectionClick();
    c.sendAll(tapMessages(p));
  }

  void _dragStart(Offset local, Size box) {
    _dragged = Offset.zero;
    // The wheel scrolls whatever is under the pointer: put it where the finger is.
    final p = framePoint(local, box, frameWidth: c.frameWidth, frameHeight: c.frameHeight);
    if (p != null) c.sendAll([tapMessages(p).first]);
  }

  void _drag(Offset delta, Size box) {
    _dragged += delta;
    final now = DateTime.now();
    if (now.difference(_lastWheel).inMilliseconds < 33) return;
    _lastWheel = now;
    _flushDrag(box);
  }

  void _flushDrag(Size box) {
    if (_dragged == Offset.zero) return;
    c.sendAll([wheelMessage(scrollFor(_dragged, box, frameWidth: c.frameWidth, frameHeight: c.frameHeight))]);
    _dragged = Offset.zero;
  }

  void _sendText() {
    final t = _typing.text;
    if (t.isEmpty) return;
    c.sendAll([textMessage(t)]);
    _typing.clear();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final live = c.status == LiveStatus.live;
    final human = c.state.humanControl;
    final driving = live && human;
    final address = switch (c.status) {
      LiveStatus.live => c.state.url.isEmpty ? 'about:blank' : c.state.url,
      LiveStatus.connecting => "Opening Lisa's browser",
      LiveStatus.reconnecting => 'Reconnecting',
      LiveStatus.failed || LiveStatus.refused => c.message ?? 'Could not open the browser.',
    };
    final frame = c.frame;
    final aspect = c.frameHeight > 0 ? c.frameWidth / c.frameHeight : 1.6;

    Widget? overlay;
    if (c.status == LiveStatus.refused) {
      overlay = _Overlay(icon: Icons.lock_outline, label: c.message ?? "You don't have access to this");
    } else if (!live) {
      overlay = _Overlay(
        busy: c.status != LiveStatus.failed,
        icon: Icons.wifi_off_rounded,
        label: switch (c.status) {
          LiveStatus.connecting => "Opening Lisa's browser",
          LiveStatus.failed => 'Could not open the browser. Trying again.',
          _ => 'Reconnecting',
        },
      );
    } else if (frame == null) {
      overlay = const _Overlay(busy: true, icon: Icons.public, label: 'Waiting for the first picture');
    }

    final note = driving ? 'You are driving. Tap to click, drag to scroll, and type below. Lisa waits until you hand back.' : c.state.note;

    return DecoratedBox(
      decoration: BoxDecoration(
        color: scheme.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: driving ? status.judgment : status.border, width: driving ? 2 : 1),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(11),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              constraints: const BoxConstraints(minHeight: 44),
              padding: const EdgeInsets.fromLTRB(12, 0, 4, 0),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
              child: Row(
                children: [
                  StatusDot(tone: live ? (human ? Tone.judgment : Tone.ok) : Tone.muted, pulse: live && !human),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Semantics(
                      label: live ? 'Page: $address' : address,
                      excludeSemantics: true,
                      child: Text(address, style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                  ),
                  if (live)
                    TextButton.icon(
                      key: Key(human ? 'live-hand-back' : 'live-take-over'),
                      style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: const EdgeInsets.symmetric(horizontal: 10)),
                      onPressed: () => human ? c.giveBack() : c.take(),
                      icon: Icon(human ? Icons.smart_toy_outlined : Icons.pan_tool_alt_outlined, size: 18),
                      label: Text(human ? 'Hand back to Lisa' : 'Take over'),
                    ),
                ],
              ),
            ),
            AspectRatio(
              aspectRatio: aspect.isFinite && aspect > 0.3 ? aspect : 1.6,
              child: LayoutBuilder(
                builder: (context, box) {
                  final size = box.biggest;
                  return GestureDetector(
                    key: const Key('live-frame'),
                    behavior: HitTestBehavior.opaque,
                    onTapUp: driving ? (d) => _tap(d.localPosition, size) : null,
                    onPanStart: driving ? (d) => _dragStart(d.localPosition, size) : null,
                    onPanUpdate: driving ? (d) => _drag(d.delta, size) : null,
                    onPanEnd: driving ? (_) => _flushDrag(size) : null,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        ColoredBox(color: status.muted),
                        if (frame != null)
                          Semantics(
                            image: true,
                            label: driving ? "Lisa's browser. You are driving." : (human ? "Lisa's browser. Someone has taken over." : "Lisa's browser, live"),
                            child: Image.memory(
                              frame,
                              // A new frame replaces the old one only once it is decoded: no flicker.
                              gaplessPlayback: true,
                              fit: BoxFit.contain,
                              excludeFromSemantics: true,
                              errorBuilder: (_, _, _) => const SizedBox.shrink(),
                            ),
                          ),
                        ?overlay,
                      ],
                    ),
                  );
                },
              ),
            ),
            if (driving)
              Container(
                padding: const EdgeInsets.fromLTRB(8, 8, 8, 4),
                decoration: BoxDecoration(border: Border(top: BorderSide(color: status.border))),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            key: const Key('live-type'),
                            controller: _typing,
                            autocorrect: false,
                            enableSuggestions: false,
                            textInputAction: TextInputAction.send,
                            onSubmitted: (_) => _sendText(),
                            decoration: const InputDecoration(hintText: 'Type into the page', isDense: true),
                          ),
                        ),
                        IconButton(key: const Key('live-send'), tooltip: 'Send the text', onPressed: _sendText, icon: const Icon(Icons.send_rounded)),
                      ],
                    ),
                    Wrap(
                      spacing: 4,
                      children: [
                        for (final k in const ['Enter', 'Backspace', 'Tab'])
                          TextButton(
                            key: Key('live-key-$k'),
                            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                            onPressed: () => c.sendAll(keyMessages(k)),
                            child: Text(k),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            if (live && note.isNotEmpty)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(border: Border(top: BorderSide(color: status.border))),
                child: Text(note, style: text.meta),
              ),
          ],
        ),
      ),
    );
  }
}

class _Overlay extends StatelessWidget {
  const _Overlay({required this.icon, required this.label, this.busy = false});

  final IconData icon;
  final String label;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return ColoredBox(
      color: status.muted.withValues(alpha: 0.85),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Semantics(
            liveRegion: true,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (busy)
                  SizedBox.square(dimension: 16, child: CircularProgressIndicator.adaptive(strokeWidth: 2, valueColor: AlwaysStoppedAnimation(status.mutedFg)))
                else
                  Icon(icon, size: 18, color: status.mutedFg),
                const SizedBox(width: 8),
                Flexible(child: Text(label, style: text.meta, textAlign: TextAlign.center)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
