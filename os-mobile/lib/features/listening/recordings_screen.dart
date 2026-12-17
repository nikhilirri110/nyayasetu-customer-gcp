import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/lifecycle.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/status_dot.dart';
import '../today/today_common.dart' show TodayCard;
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../matter_tabs/tab_kit.dart' show showFailure;
import '../matters/matter_controller.dart' show matterProvider;
import '../today/today_data.dart' show todayClockProvider;
import 'conversation_data.dart';
import 'listening_progress.dart' show recordingLength, recordingWhen;

/// The first line of what was said, or empty.
String firstLine(Conversation c) {
  for (final s in c.segments) {
    final t = dedash(s.text).trim();
    if (t.isNotEmpty) return t.split('\n').first;
  }
  return '';
}

/// What a recording's row names it by: the client (as Lisa heard the name),
/// else the first thing said, else [fallback].
String recordingTitle(Conversation c, {String fallback = 'No transcript yet'}) {
  final client = c.extraction.clientName.trim();
  if (client.isNotEmpty) return client;
  for (final s in c.speakers) {
    if (s.role == SpeakerRole.client && s.nameShown) return s.name.trim();
  }
  final line = firstLine(c);
  return line.isNotEmpty ? line : fallback;
}

/// The status chip's words and colour. [matterName] for a filed one.
(String, Tone) recordingStatus(Conversation c, {String matterName = ''}) => switch (c.status) {
  ConversationStatus.recording => ('Listening', Tone.blocked),
  ConversationStatus.processing => ('Lisa is working', Tone.run),
  ConversationStatus.ready => ('Ready to file', Tone.judgment),
  ConversationStatus.filed => (matterName.isEmpty ? 'Filed' : 'Filed to $matterName', Tone.ok),
  ConversationStatus.failed => ('Failed', Tone.blocked),
  ConversationStatus.discarded => ('Discarded', Tone.muted),
  ConversationStatus.unknown => ('', Tone.muted),
};

/// Recordings: every conversation the person started (not discarded), newest
/// first, with Recently discarded on top when there are any.
class RecordingsScreen extends ConsumerWidget {
  const RecordingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rows = ref.watch(myRecordingsProvider);
    final now = minuteOf(ref.watch(todayClockProvider)());
    final discarded = ref.watch(myDiscardedProvider(now)).value ?? const <Conversation>[];
    final bottom = MediaQuery.paddingOf(context).bottom;
    final text = AppText.of(context);
    final list = rows.value;
    return DetailScreen(
      title: 'Recordings',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: RefreshIndicator.adaptive(
              onRefresh: () async => ref.read(liveRefreshProvider.notifier).refreshAll(),
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: EdgeInsets.fromLTRB(16, 8, 16, bottom + 32),
                children: [
                  if (discarded.isNotEmpty)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                        key: const Key('recordings-discarded'),
                        style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                        onPressed: () => GoRouter.of(context).push(AppRoutes.discardedConversations),
                        icon: const Icon(Icons.delete_outline_rounded, size: 18),
                        label: Text('Recently discarded (${discarded.length})'),
                      ),
                    ),
                  if (list == null && !rows.hasError)
                    const Padding(padding: EdgeInsets.only(top: 12), child: Skeleton(height: 64))
                  else if (list == null || list.isEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 24),
                      child: Text('No recordings yet. Tap Listen on Today.', style: text.meta),
                    )
                  else
                    TodayCard(children: [for (final c in list) _RecordingRow(conversation: c)]),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RecordingRow extends ConsumerWidget {
  const _RecordingRow({required this.conversation});

  final Conversation conversation;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = conversation;
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final matter = c.status == ConversationStatus.filed && c.matter.isNotEmpty ? ref.watch(matterProvider(c.matter)).value : null;
    // The state in a word or two on the right; where it was filed goes in
    // the line of facts, so the row stays one shape.
    final (label, tone) = recordingStatus(c);
    final meta = [recordingWhen(c.created), recordingLength(c.lengthSeconds), ?matter?.name].where((s) => s.isNotEmpty).join(' · ');
    final color = tone == Tone.muted ? status.mutedFg : ToneColors.of(context, tone).foreground;
    return InkWell(
      key: Key('recording-${c.id}'),
      onTap: () => GoRouter.of(context).push(AppRoutes.conversation(c.id)),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 64),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 11, 16, 11),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(recordingTitle(c), style: text.body.copyWith(fontSize: 16).weight(600), maxLines: 1, overflow: TextOverflow.ellipsis),
                    if (meta.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(meta, style: text.meta.copyWith(fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ],
                  ],
                ),
              ),
              if (label.isNotEmpty) ...[
                const SizedBox(width: 12),
                StatusDot(tone: tone, pulse: c.status == ConversationStatus.recording || c.status == ConversationStatus.processing),
                const SizedBox(width: 6),
                Text(label, style: text.meta.copyWith(fontSize: 14, color: color).weight(500)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Recently discarded: the person's recordings discarded in the last 24
/// hours, each restorable until its time runs out. After that it leaves the
/// list (the server keeps its data).
class DiscardedScreen extends ConsumerStatefulWidget {
  const DiscardedScreen({super.key});

  @override
  ConsumerState<DiscardedScreen> createState() => _DiscardedScreenState();
}

class _DiscardedScreenState extends ConsumerState<DiscardedScreen> {
  Timer? _tick;

  /// Restored from here; hidden at once while the list catches up.
  final _restored = <String>{};
  final _busy = <String>{};

  @override
  void initState() {
    super.initState();
    // "Restorable for N h" counts down, and an item leaves when its time is up.
    _tick = Timer.periodic(const Duration(minutes: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _restore(Conversation c) async {
    setState(() => _busy.add(c.id));
    try {
      await ref.read(conversationApiProvider).restore(c.id);
      if (!mounted) return;
      HapticFeedback.lightImpact();
      setState(() => _restored.add(c.id));
      AppToast.show(context, 'Recording restored', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e, 'Not restored. Try again.');
    } finally {
      if (mounted) setState(() => _busy.remove(c.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final now = ref.watch(todayClockProvider)();
    final rows = ref.watch(myDiscardedProvider(minuteOf(now)));
    final text = AppText.of(context);
    final bottom = MediaQuery.paddingOf(context).bottom;
    final list = [
      for (final c in rows.value ?? const <Conversation>[])
        if (!_restored.contains(c.id) && restorableFor(c.discardedAt, now) != null) c,
    ];
    return DetailScreen(
      title: 'Recently discarded',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 8, 16, bottom + 32),
              children: [
                Text('Discarded recordings can be restored for 24 hours.', style: text.meta.copyWith(fontSize: 13.5)),
                const SizedBox(height: 8),
                if (rows.isLoading && !rows.hasValue)
                  const Skeleton(height: 64)
                else if (list.isEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 16),
                    child: Text('Nothing discarded in the last 24 hours.', key: const Key('discarded-empty'), style: text.meta),
                  )
                else
                  for (final c in list) _DiscardedRow(conversation: c, now: now, busy: _busy.contains(c.id), onRestore: () => _restore(c)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _DiscardedRow extends StatelessWidget {
  const _DiscardedRow({required this.conversation, required this.now, required this.busy, required this.onRestore});

  final Conversation conversation;
  final DateTime now;
  final bool busy;
  final VoidCallback onRestore;

  @override
  Widget build(BuildContext context) {
    final c = conversation;
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final left = restorableFor(c.discardedAt, now);
    final meta = [recordingWhen(c.created), recordingLength(c.lengthSeconds)].where((s) => s.isNotEmpty).join(' · ');
    final line = firstLine(c);
    return Container(
      key: Key('discarded-${c.id}'),
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (meta.isNotEmpty) Text(meta, style: text.meta.copyWith(fontSize: 13)),
                const SizedBox(height: 2),
                Text(line.isEmpty ? 'No transcript yet' : line, style: text.body.copyWith(fontSize: 15), maxLines: 2, overflow: TextOverflow.ellipsis),
                if (left != null) ...[
                  const SizedBox(height: 2),
                  Text(restorableLabel(left), style: text.meta.copyWith(fontSize: 12.5, color: status.mutedFg)),
                ],
              ],
            ),
          ),
          const SizedBox(width: 8),
          OutlinedButton(
            key: Key('restore-${c.id}'),
            style: OutlinedButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
            onPressed: busy ? null : onRestore,
            child: busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Restore'),
          ),
        ],
      ),
    );
  }
}
