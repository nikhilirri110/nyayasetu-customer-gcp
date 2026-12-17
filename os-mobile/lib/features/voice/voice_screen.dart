import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../ui/motion.dart';
import '../../ui/sheet.dart';
import '../../ui/tone.dart' show onSolid;
import 'audio_io.dart';
import 'voice_controller.dart';
import 'voice_session.dart';

const voiceStatusLabels = {
  VoiceStatus.idle: 'Tap to talk',
  VoiceStatus.connecting: 'Connecting',
  VoiceStatus.listening: 'Listening',
  VoiceStatus.thinking: 'Working',
  VoiceStatus.speaking: 'Speaking',
  VoiceStatus.reconnecting: 'Reconnecting',
  VoiceStatus.ended: 'Conversation ended',
  VoiceStatus.error: 'Not connected',
};

/// What the status line says: the work in hand, or where the conversation is.
String voiceStatusLine(VoiceState s) {
  if (s.status == VoiceStatus.listening && s.muted) return 'Muted';
  if (s.activity != null && (s.status == VoiceStatus.thinking || s.status == VoiceStatus.reconnecting || s.activity == 'Reconnecting')) return s.activity!;
  return voiceStatusLabels[s.status]!;
}

List<String> get _suggestions => ['Open a new ${terms.matter}', 'What needs my approval?', 'Where do my ${terms.matters} stand?'];

/// `/voice`: talking with Lisa, full screen. Calm on purpose: Lisa's brass
/// diamond breathes with whoever is speaking, the live transcript below it,
/// and four controls: mute, speaker or earpiece, show Lisa a photo, end.
/// Going back keeps the conversation running as the pill above the tab bar.
class VoiceScreen extends ConsumerStatefulWidget {
  const VoiceScreen({super.key});

  @override
  ConsumerState<VoiceScreen> createState() => _VoiceScreenState();
}

class _VoiceScreenState extends ConsumerState<VoiceScreen> {
  final _scroll = ScrollController();

  // Opened by a link rather than the orb, nothing starts by itself: the
  // microphone opens only when the lawyer taps Talk to Lisa.

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _close() {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(AppRoutes.today);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(voiceControllerProvider);
    final c = ref.read(voiceControllerProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    ref.listen(voiceControllerProvider.select((v) => v.lines.length), (_, _) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.animateTo(0, duration: const Duration(milliseconds: 200), curve: Curves.easeOut);
      });
    });
    ref.listen(voiceControllerProvider.select((v) => v.notice), (_, notice) {
      if (notice == null) return;
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(SnackBar(content: Text(notice), duration: const Duration(seconds: 3)));
      c.clearNotice();
    });

    final lines = s.lines;
    final lastDivider = lines.lastIndexWhere((l) => l.role == VoiceLineRole.divider);
    final fresh = !lines.skip(lastDivider + 1).any((l) => l.role == VoiceLineRole.user || l.role == VoiceLineRole.lisa);
    final speaking = s.status == VoiceStatus.speaking;

    return Scaffold(
      backgroundColor: scheme.surface,
      body: SafeArea(
        child: Column(
          children: [
            // ---- top bar
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 4, 8, 0),
              child: Row(
                children: [
                  IconButton(
                    key: const Key('voice-minimise'),
                    tooltip: s.active ? 'Minimise, keep talking' : 'Close',
                    onPressed: _close,
                    icon: Icon(s.active ? Icons.keyboard_arrow_down_rounded : Icons.close_rounded, size: 28),
                  ),
                  Expanded(
                    child: Semantics(header: true, child: Text('Lisa', textAlign: TextAlign.center, style: text.title)),
                  ),
                  _LanguageButton(value: s.language, enabled: s.status != VoiceStatus.connecting),
                ],
              ),
            ),
            Semantics(
              liveRegion: true,
              child: Text(voiceStatusLine(s), key: const Key('voice-status'), style: text.meta.copyWith(color: status.mutedFg)),
            ),
            const SizedBox(height: 20),
            // ---- the diamond
            _BreathingDiamond(level: speaking ? c.outLevel : c.micLevel, active: s.live, dim: s.finished || (s.muted && !speaking)),
            const SizedBox(height: 16),
            // ---- transcript
            Expanded(
              child: lines.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 32),
                        child: Text(
                          s.status == VoiceStatus.connecting ? 'Connecting to Lisa' : 'Say what you need.',
                          textAlign: TextAlign.center,
                          style: text.meta,
                        ),
                      ),
                    )
                  : ListView.builder(
                      key: const Key('voice-transcript'),
                      controller: _scroll,
                      reverse: true,
                      padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
                      itemCount: lines.length,
                      itemBuilder: (context, i) => _Line(line: lines[lines.length - 1 - i]),
                    ),
            ),
            // ---- what needs the lawyer
            if (s.error != null) _ErrorPanel(state: s),
            if (s.active && s.noEchoCancellation && s.route == AudioRoute.speaker)
              Padding(
                padding: const EdgeInsets.fromLTRB(24, 4, 24, 4),
                child: Text(
                  'This phone cannot cancel Lisa’s voice on the loudspeaker. Headphones or the earpiece work better.',
                  key: const Key('voice-no-echo'),
                  textAlign: TextAlign.center,
                  style: text.meta.copyWith(fontSize: 12.5),
                ),
              ),
            if (s.fileRequest != null) _FileRequestCard(request: s.fileRequest!),
            if (s.live && fresh && s.fileRequest == null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
                child: Wrap(
                  alignment: WrapAlignment.center,
                  spacing: 8,
                  runSpacing: 8,
                  children: [for (final t in _suggestions) ActionChip(label: Text(t), onPressed: () => c.say(t))],
                ),
              ),
            const SizedBox(height: 8),
            // ---- controls
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
              child: s.finished || s.status == VoiceStatus.idle
                  ? Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: kDecisionButtonHeight,
                            child: OutlinedButton(onPressed: _close, child: const Text('Close')),
                          ),
                        ),
                        // Also after Settings: the lawyer comes back and tries again from here.
                        const SizedBox(width: 12),
                        Expanded(
                          child: SizedBox(
                            height: kDecisionButtonHeight,
                            child: FilledButton(
                              key: const Key('voice-talk-again'),
                              onPressed: c.start,
                              child: Text(switch (s.status) {
                                VoiceStatus.error => 'Try again',
                                VoiceStatus.idle => 'Talk to Lisa',
                                _ => 'Talk again',
                              }),
                            ),
                          ),
                        ),
                      ],
                    )
                  : Row(
                      mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                      children: [
                        _RoundControl(
                          key: const Key('voice-mute'),
                          icon: s.muted ? Icons.mic_off_rounded : Icons.mic_none_rounded,
                          label: s.muted ? 'Unmute' : 'Mute',
                          selected: s.muted,
                          onPressed: s.live ? () => c.setMuted(!s.muted) : null,
                        ),
                        _RoundControl(
                          key: const Key('voice-route'),
                          icon: switch (s.route) {
                            AudioRoute.bluetooth => Icons.bluetooth_audio_rounded,
                            AudioRoute.headphones => Icons.headphones_rounded,
                            AudioRoute.receiver => Icons.phone_in_talk_outlined,
                            _ => Icons.volume_up_outlined,
                          },
                          label: switch (s.route) {
                            AudioRoute.bluetooth => 'Bluetooth',
                            AudioRoute.headphones => 'Headphones',
                            AudioRoute.receiver => 'Earpiece',
                            _ => 'Speaker',
                          },
                          onPressed: s.active ? c.toggleSpeaker : null,
                        ),
                        _RoundControl(
                          key: const Key('voice-photo'),
                          icon: Icons.photo_camera_outlined,
                          label: 'Show Lisa',
                          onPressed: s.live ? () => _photo(context, c) : null,
                        ),
                        _RoundControl(
                          key: const Key('voice-end'),
                          icon: Icons.call_end_rounded,
                          label: 'End',
                          danger: true,
                          onPressed: () {
                            c.end();
                          },
                        ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _photo(BuildContext context, VoiceController c) async {
    final pick = await showAdaptiveMenu(
      context,
      actions: const [
        SheetAction('camera', Icons.photo_camera_outlined, 'Take a photo', symbol: 'camera'),
        SheetAction('library', Icons.photo_library_outlined, 'Choose from photos', symbol: 'photo.on.rectangle'),
      ],
      fallback: () async {
        final camera = await showModalBottomSheet<bool>(
          context: context,
          showDragHandle: true,
          builder: (context) => SafeArea(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ListTile(leading: const Icon(Icons.photo_camera_outlined), title: const Text('Take a photo'), onTap: () => Navigator.of(context).pop(true)),
                ListTile(leading: const Icon(Icons.photo_library_outlined), title: const Text('Choose from photos'), onTap: () => Navigator.of(context).pop(false)),
              ],
            ),
          ),
        );
        return camera == null ? null : (camera ? 'camera' : 'library');
      },
    );
    final camera = pick == null ? null : pick == 'camera';
    if (camera != null) await c.showPhoto(camera: camera);
  }
}

/// Lisa's diamond in brass, breathing gently with the voice level. No glow:
/// it grows a few percent with speech and settles when the room is quiet.
/// Still when Reduce Motion is on.
class _BreathingDiamond extends StatelessWidget {
  const _BreathingDiamond({required this.level, required this.active, required this.dim});

  final ValueListenable<double> level;
  final bool active;
  final bool dim;

  static const double size = 132;

  @override
  Widget build(BuildContext context) {
    final accent = StatusColors.of(context).lisaAccent;
    final still = reduceMotion(context);
    final diamond = Opacity(
      opacity: dim ? 0.45 : 1,
      child: CustomPaint(size: const Size.square(size * 0.62), painter: _DiamondPainter(accent)),
    );
    return Semantics(
      label: 'Lisa',
      image: true,
      excludeSemantics: true,
      child: SizedBox.square(
        dimension: size,
        child: Center(
          child: still || !active
              ? diamond
              : ValueListenableBuilder<double>(
                  valueListenable: level,
                  builder: (context, v, child) => AnimatedScale(scale: 1 + 0.16 * v.clamp(0, 1), duration: const Duration(milliseconds: 140), curve: Curves.easeOut, child: child),
                  child: diamond,
                ),
        ),
      ),
    );
  }
}

class _DiamondPainter extends CustomPainter {
  _DiamondPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final path = Path()
      ..moveTo(w / 2, 0)
      ..lineTo(w, h / 2)
      ..lineTo(w / 2, h)
      ..lineTo(0, h / 2)
      ..close();
    canvas.drawPath(path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_DiamondPainter old) => old.color != color;
}

class _Line extends StatelessWidget {
  const _Line({required this.line});
  final VoiceLine line;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    switch (line.role) {
      case VoiceLineRole.divider:
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Text(line.text, textAlign: TextAlign.center, style: text.meta.copyWith(fontSize: 12, color: status.mutedFg)),
        );
      case VoiceLineRole.tool:
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(
            children: [
              Icon(Icons.check_rounded, size: 14, color: status.mutedFg),
              const SizedBox(width: 6),
              Expanded(child: Text(line.text, style: text.meta.copyWith(fontSize: 12.5, color: status.mutedFg))),
            ],
          ),
        );
      case VoiceLineRole.user:
        return Padding(
          padding: const EdgeInsets.only(top: 10, bottom: 2, left: 48),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text('You', style: text.meta.copyWith(fontSize: 11.5)),
              Text(line.text.trim(), textAlign: TextAlign.right, style: text.body.copyWith(color: status.mutedFg)),
            ],
          ),
        );
      case VoiceLineRole.lisa:
        return Padding(
          padding: const EdgeInsets.only(top: 10, bottom: 2, right: 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Lisa', style: text.meta.copyWith(fontSize: 11.5)),
              Text(line.text.trim(), style: text.body),
            ],
          ),
        );
    }
  }
}

class _RoundControl extends StatelessWidget {
  const _RoundControl({super.key, required this.icon, required this.label, required this.onPressed, this.selected = false, this.danger = false});

  final IconData icon;
  final String label;
  final VoidCallback? onPressed;
  final bool selected;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final bg = danger ? status.blocked : (selected ? scheme.onSurface : scheme.surfaceContainerHigh);
    final fg = danger ? onSolid(context) : (selected ? scheme.surface : scheme.onSurface);
    return Semantics(
      button: true,
      enabled: onPressed != null,
      label: label,
      excludeSemantics: true,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox.square(
            dimension: 60,
            child: Material(
              color: onPressed == null ? bg.withValues(alpha: 0.4) : bg,
              shape: const CircleBorder(),
              child: InkWell(
                customBorder: const CircleBorder(),
                onTap: onPressed == null
                    ? null
                    : () {
                        HapticFeedback.selectionClick();
                        onPressed!();
                      },
                child: Icon(icon, color: fg, size: 26),
              ),
            ),
          ),
          const SizedBox(height: 6),
          Text(label, style: text.meta.copyWith(fontSize: 12)),
        ],
      ),
    );
  }
}

class _ErrorPanel extends ConsumerWidget {
  const _ErrorPanel({required this.state});
  final VoiceState state;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final quiet = state.status == VoiceStatus.ended && !state.micRefused;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
      child: Semantics(
        liveRegion: true,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
          decoration: BoxDecoration(color: quiet ? status.muted : status.blockedSoft, borderRadius: BorderRadius.circular(12)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(state.error!, key: const Key('voice-error'), style: text.meta.copyWith(color: quiet ? status.mutedFg : status.blocked, fontSize: 13.5)),
              if (state.micRefused) ...[
                const SizedBox(height: 8),
                SizedBox(
                  height: kMinTouchTarget,
                  child: FilledButton.tonal(
                    key: const Key('voice-open-settings'),
                    onPressed: () => ref.read(voiceControllerProvider.notifier).openSettings(),
                    child: const Text('Open Settings'),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _FileRequestCard extends ConsumerWidget {
  const _FileRequestCard({required this.request});
  final VoiceFileRequest request;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = ref.read(voiceControllerProvider.notifier);
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final names = request.names.take(3).join(', ') + (request.names.length > 3 ? ' and ${request.names.length - 3} more' : '');
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(border: Border.all(color: status.border), borderRadius: BorderRadius.circular(14)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(request.purpose, style: text.body.weight(600)),
            const SizedBox(height: 2),
            Text(
              '${request.matter != null ? 'Adds to ${request.matter!.name}' : 'Lisa reads them and fills the form'}. PDF, Word, email, text or images.',
              style: text.meta.copyWith(fontSize: 12.5),
            ),
            const SizedBox(height: 8),
            switch (request.state) {
              FileAsk.choosing => Wrap(
                spacing: 8,
                children: [
                  FilledButton.icon(onPressed: c.chooseFiles, icon: const Icon(Icons.upload_file_rounded, size: 18), label: const Text('Choose files')),
                  TextButton(onPressed: c.dismissFileRequest, child: const Text('Not now')),
                ],
              ),
              FileAsk.sending => Text('Adding $names', style: text.meta),
              FileAsk.done => Text('Added $names', style: text.meta),
              FileAsk.failed => Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Not added: ${request.error ?? 'unknown error'}', style: text.meta.copyWith(color: status.blocked)),
                  TextButton(onPressed: c.dismissFileRequest, child: const Text('Dismiss')),
                ],
              ),
            },
          ],
        ),
      ),
    );
  }
}

/// The language Lisa speaks. Changing it mid-conversation restarts her in that language.
class _LanguageButton extends ConsumerWidget {
  const _LanguageButton({required this.value, required this.enabled});
  final String value;
  final bool enabled;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final site = ref.watch(siteProvider);
    final text = AppText.of(context);
    final label = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(voiceLanguages[value] ?? 'Auto', style: text.meta),
        const Icon(Icons.arrow_drop_down_rounded, size: 20),
      ],
    );
    if (NativeUi.useNative(context)) {
      // iOS: the system pull-down, with a checkmark on the current language.
      return Semantics(
        button: true,
        enabled: enabled,
        label: 'Language Lisa speaks, ${voiceLanguages[value] ?? 'Auto'}',
        excludeSemantics: true,
        child: InkWell(
          key: const Key('voice-language'),
          borderRadius: BorderRadius.circular(8),
          onTap: !enabled
              ? null
              : () async {
                  final picked = await showAdaptiveMenu(
                    context,
                    title: 'Language Lisa speaks',
                    actions: [for (final k in voiceLanguagesFor(site)) SheetAction(k, Icons.translate_rounded, voiceLanguages[k]!, checked: k == value)],
                  );
                  if (picked != null && picked != value) ref.read(voiceControllerProvider.notifier).setLanguage(picked);
                },
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: kMinTouchTarget, minWidth: kMinTouchTarget),
            child: Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: label),
          ),
        ),
      );
    }
    return PopupMenuButton<String>(
      key: const Key('voice-language'),
      enabled: enabled,
      tooltip: 'Language Lisa speaks',
      initialValue: value,
      onSelected: (v) => ref.read(voiceControllerProvider.notifier).setLanguage(v),
      itemBuilder: (context) => [for (final k in voiceLanguagesFor(site)) PopupMenuItem(value: k, child: Text(voiceLanguages[k]!))],
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: kMinTouchTarget, minWidth: kMinTouchTarget),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: label,
        ),
      ),
    );
  }
}
