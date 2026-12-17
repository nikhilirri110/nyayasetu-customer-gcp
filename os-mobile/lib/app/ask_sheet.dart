import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/api/api_client.dart';
import '../core/api/api_error.dart';
import '../core/me.dart';
import '../core/mic.dart';
import '../core/site.dart' show sharedPreferencesProvider;
import '../core/terms.dart';
import '../core/ui/adaptive/adaptive.dart';
import '../data/models.dart';
import '../features/approvals/pending_approvals.dart';
import '../features/lisa_thread/lisa_thread_data.dart' show kMaxQuestionLength, postLisaMessage;
import '../features/matters/shell_matters.dart';
import '../features/voice/dictation.dart' show DictateButton, DictationNotice;
import '../features/voice/voice_controller.dart';
import '../features/voice/voice_pill.dart' show voicePillHeldProvider;
import '../features/voice/voice_session.dart' show VoiceStatus;
import '../ui/list_row.dart';
import '../ui/section_title.dart';
import '../ui/sheet.dart';
import '../ui/status_dot.dart';
import '../ui/tone.dart';
import 'account_sheet.dart';
import 'routes.dart';
import 'tab_bar.dart' show fourthTab;
import 'theme/spacing.dart';
import 'theme/theme.dart';
import 'theme/tokens.dart';
import 'theme/typography.dart';

/// A place the search can jump to.
class AskPage {
  const AskPage(this.label, this.icon, this.path);

  final String label;
  final IconData icon;
  final String path;
}

/// Every page the search offers: the tabs (the fourth as the firm has it, so
/// Inbox only with email sorting on), then what the account sheet holds.
List<AskPage> askPages({required Firm? firm}) {
  final fourth = fourthTab(firm?.features);
  return [
    const AskPage('Today', Icons.wb_sunny_outlined, AppRoutes.today),
    AskPage(terms.Matters, Icons.work_outline, AppRoutes.matters),
    AskPage('New ${terms.matter}', Icons.add_circle_outline, AppRoutes.newMatter),
    const AskPage('Approvals', Icons.verified_outlined, AppRoutes.approvals),
    AskPage(fourth.label, fourth.icon, fourth.path),
    for (final d in accountDestinations(firm: firm)) AskPage(d.label, d.icon, d.path),
  ];
}

/// What the sheet says when voice did not start: one quiet line, and the
/// sheet stays in text.
const voiceUnavailableLine = 'Voice is not available right now. Type instead.';
const voiceMicLine = 'Lisa needs the microphone. Allow it in Settings.';

/// How long voice may take to connect before the sheet gives up on it.
const voiceConnectTimeout = Duration(seconds: 10);

/// One question asked from the sheet, kept on the phone so it can be asked again.
@immutable
class RecentQuestion {
  const RecentQuestion(this.question, this.matterId);

  final String question;
  final String matterId;

  Map<String, String> toJson() => {'q': question, 'm': matterId};
}

const _recentKey = 'ask.recent';
const _recentKept = 5;

/// The last questions asked from the sheet, newest first.
final recentQuestionsProvider = NotifierProvider<RecentQuestions, List<RecentQuestion>>(RecentQuestions.new);

class RecentQuestions extends Notifier<List<RecentQuestion>> {
  @override
  List<RecentQuestion> build() {
    try {
      final raw = ref.read(sharedPreferencesProvider).getString(_recentKey);
      if (raw == null) return const [];
      return [
        for (final e in jsonDecode(raw) as List)
          if (e is Map && e['q'] is String && e['m'] is String) RecentQuestion(e['q'] as String, e['m'] as String),
      ];
    } catch (_) {
      return const [];
    }
  }

  void add(RecentQuestion q) {
    state = [
      q,
      for (final r in state)
        if (r.question.toLowerCase() != q.question.toLowerCase()) r,
    ].take(_recentKept).toList();
    try {
      ref.read(sharedPreferencesProvider).setString(_recentKey, jsonEncode([for (final r in state) r.toJson()]));
    } catch (_) {
      // No preferences (tests): kept for this run only.
    }
  }
}

/// Lisa's front door, from the Lisa button and a matter's header: type a
/// question (or tap the microphone to talk), pick up a suggestion or a recent
/// question, or search for a matter or a page. A question belongs to a matter:
/// inside one it is that matter's, elsewhere the one chosen in the sheet.
abstract final class AskSheet {
  /// [voice]: start talking to Lisa straight away (the Lisa button's long press).
  static Future<void> show(BuildContext context, {bool voice = false}) {
    final router = GoRouter.of(context);
    // The page on top (a pushed matter screen is not in the router's own
    // location): inside a matter, the question is that matter's.
    final here = RegExp(r'^/matters/([^/?]+)').firstMatch(Uri.parse(topLocation(router)).path)?.group(1);
    return AppSheet.show<void>(
      context,
      useRootNavigator: true,
      // No title: the field says "Ask Lisa", the way a search sheet starts
      // with its field.
      child: AskContent(router: router, currentMatterId: here == 'new' ? null : here, startVoice: voice),
    );
  }
}

class AskContent extends ConsumerStatefulWidget {
  const AskContent({super.key, required this.router, this.currentMatterId, this.startVoice = false});

  final GoRouter router;

  /// The matter on screen when the sheet opened, if any: the scope of a question.
  final String? currentMatterId;

  /// Start talking at once.
  final bool startVoice;

  @override
  ConsumerState<AskContent> createState() => _AskContentState();
}

enum _Voice { off, connecting, failed }

class _AskContentState extends ConsumerState<AskContent> {
  final _field = TextEditingController();
  final _focus = FocusNode();
  String? _matterId;
  bool _busy = false;
  bool _searching = false;
  String? _error;
  _Voice _voice = _Voice.off;
  String? _voiceLine;
  Timer? _voiceTimeout;

  @override
  void initState() {
    super.initState();
    _matterId = widget.currentMatterId;
    _field.addListener(() => setState(() {}));
    if (widget.startVoice) WidgetsBinding.instance.addPostFrameCallback((_) => _talk());
  }

  @override
  void dispose() {
    _voiceTimeout?.cancel();
    if (_voice == _Voice.connecting) {
      // Closed while connecting: no conversation behind the lawyer's back.
      final c = ref.read(voiceControllerProvider.notifier);
      final held = ref.read(voicePillHeldProvider.notifier);
      Future.microtask(() {
        unawaited(c.end());
        c.dismissParting();
        held.set(false);
      });
    }
    _field.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _open(String path) {
    Navigator.of(context).pop();
    openPath(widget.router, path);
  }

  Future<void> _ask(Matter matter, [String? text]) async {
    final question = (text ?? _field.text).trim();
    if (question.isEmpty || _busy) return;
    if (text != null) _field.text = text;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await postLisaMessage(ref.read(osApiProvider), matter.id, question);
      if (!mounted) return;
      ref.read(recentQuestionsProvider.notifier).add(RecentQuestion(question, matter.id));
      HapticFeedback.lightImpact();
      _open(AppRoutes.matter(matter.id, tab: 'lisa'));
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.message;
        });
      }
    }
  }

  // ------------------------------------------------------------------ voice

  /// Talks to Lisa. The sheet stays until she is really listening; if voice
  /// cannot start, it says so in one line and the sheet stays in text.
  Future<void> _talk() async {
    if (_voice == _Voice.connecting) return;
    final controller = ref.read(voiceControllerProvider.notifier);
    if (ref.read(voiceControllerProvider).active) {
      _goToVoice();
      return;
    }
    _focus.unfocus();
    setState(() {
      _voice = _Voice.connecting;
      _voiceLine = null;
    });
    // The pill would say "connecting" over the sheet that already does.
    ref.read(voicePillHeldProvider.notifier).set(true);
    _voiceTimeout?.cancel();
    _voiceTimeout = Timer(voiceConnectTimeout, () {
      if (_voice != _Voice.connecting || !mounted) return;
      unawaited(controller.end());
      _voiceFailed(voiceUnavailableLine);
    });
    unawaited(controller.start());
  }

  void _onVoice(VoiceState? before, VoiceState now) {
    if (_voice != _Voice.connecting) return;
    if (now.live) {
      _goToVoice();
      return;
    }
    if (now.status == VoiceStatus.error || now.status == VoiceStatus.ended) {
      final busy = ref.read(micOwnerProvider).busyMessage(MicUser.voice);
      _voiceFailed(now.micRefused ? voiceMicLine : (busy != null && now.error == busy ? busy : voiceUnavailableLine));
    }
  }

  void _voiceFailed(String line) {
    _voiceTimeout?.cancel();
    // First, so the notices below do not come back here.
    _voice = _Voice.failed;
    final c = ref.read(voiceControllerProvider.notifier);
    // No "Could not reach Lisa" pill afterwards: the sheet says it, once.
    c.dismissParting();
    ref.read(voicePillHeldProvider.notifier).set(false);
    HapticFeedback.lightImpact();
    setState(() => _voiceLine = line);
    _focus.requestFocus();
  }

  void _goToVoice() {
    _voiceTimeout?.cancel();
    _voice = _Voice.off;
    ref.read(voicePillHeldProvider.notifier).set(false);
    Navigator.of(context).pop();
    widget.router.push(AppRoutes.voice);
  }

  // ------------------------------------------------------------------ scope

  Future<void> _chooseMatter(BuildContext anchor, List<Matter> live, Matter? chosen) async {
    final id = await showAdaptiveMenu(
      anchor,
      title: 'Ask in',
      actions: [for (final m in live.take(12)) SheetAction(m.id, Icons.check_rounded, m.name, checked: m.id == chosen?.id, subtitle: m.number.isEmpty ? null : m.number)],
    );
    if (id != null && mounted) setState(() => _matterId = id);
  }

  void _search() {
    setState(() => _searching = true);
    _focus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<VoiceState>(voiceControllerProvider, _onVoice);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final firm = ref.watch(firmProvider);
    final matters = ref.watch(shellMattersProvider);
    final approvals = ref.watch(pendingApprovalsProvider);
    final recent = ref.watch(recentQuestionsProvider);
    final voiceOn = firm?.features.voiceAgent ?? false;
    final q = _field.text.trim();
    final ql = q.toLowerCase();
    bool match(String s) => ql.isEmpty || s.toLowerCase().contains(ql);

    Matter? chosen;
    for (final m in matters.live) {
      if (m.id == _matterId) chosen = m;
    }
    chosen ??= matters.live.isEmpty ? null : matters.live.first;
    final inMatter = widget.currentMatterId != null && chosen?.id == widget.currentMatterId;
    String matterName(String id) => matters.live.where((m) => m.id == id).firstOrNull?.name ?? '';

    final showResults = q.isNotEmpty || _searching;
    final approvalHits = q.isEmpty
        ? const <Approval>[]
        : [
            for (final a in approvals)
              if (match('${a.title} ${matterName(a.matter)}')) a,
          ].take(3).toList();
    final matterHits = [
      for (final m in matters.live)
        if (match('${m.name} ${m.number}')) m,
    ].take(_searching && q.isEmpty ? 8 : 4).toList();
    final pageHits = q.isEmpty
        ? const <AskPage>[]
        : [
            for (final p in askPages(firm: firm))
              if (match(p.label)) p,
          ].take(4).toList();

    final calendarOn = firm?.features.calendar ?? false;
    final suggestions = <(String, IconData, VoidCallback?)>[
      if (inMatter && chosen != null) ...[
        ('Summarise this ${terms.matter}', Icons.notes_rounded, () => _ask(chosen!, 'Summarise this ${terms.matter}')),
        ('What is missing?', Icons.help_outline_rounded, () => _ask(chosen!, 'What is missing?')),
        ('Draft a reply', Icons.edit_outlined, () => _ask(chosen!, 'Draft a reply')),
      ] else ...[
        ('What is due this week?', Icons.event_outlined, calendarOn ? () => _open(AppRoutes.calendar) : (chosen == null ? null : () => _ask(chosen!, 'What is due this week?'))),
        ('Open a new ${terms.matter}', Icons.add_rounded, () => _open(AppRoutes.newMatter)),
        ('Find a ${terms.matter}', Icons.search_rounded, _search),
      ],
    ];

    final canSend = q.isNotEmpty && chosen != null && !_busy;
    final connecting = _voice == _Voice.connecting;

    final field = Container(
      constraints: const BoxConstraints(minHeight: 52),
      decoration: BoxDecoration(color: scheme.surfaceContainerHighest, borderRadius: BorderRadius.circular(26)),
      padding: const EdgeInsetsDirectional.only(start: 18, end: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: TextField(
                key: const Key('ask-field'),
                controller: _field,
                focusNode: _focus,
                autofocus: !widget.startVoice,
                minLines: 1,
                maxLines: 4,
                textInputAction: TextInputAction.send,
                textCapitalization: TextCapitalization.sentences,
                inputFormatters: [LengthLimitingTextInputFormatter(kMaxQuestionLength)],
                style: text.body,
                decoration: InputDecoration(
                  hintText: _searching ? 'Search ${terms.matters}' : 'Ask Lisa',
                  filled: false,
                  border: InputBorder.none,
                  enabledBorder: InputBorder.none,
                  focusedBorder: InputBorder.none,
                  contentPadding: const EdgeInsets.symmetric(vertical: 10),
                  isDense: true,
                ),
                onSubmitted: (_) {
                  if (canSend) _ask(chosen!);
                },
              ),
            ),
          ),
          if (q.isEmpty && voiceOn)
            SizedBox(
              width: kMinTouchTarget,
              height: kMinTouchTarget + 4,
              child: IconButton(
                key: const Key('ask-voice'),
                tooltip: 'Talk to Lisa',
                onPressed: connecting ? null : _talk,
                icon: connecting ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : Icon(Icons.mic_none_rounded, size: 24, color: status.mutedFg),
              ),
            )
          else if (q.isEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 2),
              child: DictateButton(controller: _field),
            )
          else
            SizedBox(
              width: kMinTouchTarget,
              height: kMinTouchTarget + 4,
              child: IconButton(
                key: const Key('ask-send'),
                tooltip: 'Ask Lisa',
                onPressed: canSend ? () => _ask(chosen!) : null,
                icon: _busy
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : Icon(Icons.arrow_upward_rounded, size: 20, color: canSend ? scheme.onPrimary : status.mutedFg),
                style: IconButton.styleFrom(
                  backgroundColor: canSend ? scheme.primary : scheme.surfaceContainerLowest,
                  minimumSize: const Size(34, 34),
                  fixedSize: const Size(34, 34),
                  padding: EdgeInsets.zero,
                ),
              ),
            ),
        ],
      ),
    );

    String? line;
    Color? lineColor;
    if (_error != null) {
      line = _error;
      lineColor = status.blocked;
    } else if (connecting) {
      line = 'Connecting to Lisa';
    } else if (_voiceLine != null) {
      line = _voiceLine;
    } else if (q.isNotEmpty && chosen == null) {
      line = 'Open a ${terms.matter} first, then ask';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Where the question goes: the matter on screen, or one to choose.
        if (chosen != null)
          Builder(
            builder: (anchor) => Semantics(
              button: matters.live.length > 1,
              label: 'Asking in ${chosen!.name}',
              excludeSemantics: true,
              child: InkWell(
                key: const Key('ask-scope'),
                borderRadius: BorderRadius.circular(8),
                onTap: matters.live.length > 1 ? () => _chooseMatter(anchor, matters.live, chosen) : null,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                  child: Row(
                    children: [
                      Text('In ', style: text.meta.copyWith(fontSize: 14)),
                      Flexible(
                        child: Text(chosen.name, style: text.body.copyWith(fontSize: 14).weight(500), maxLines: 1, overflow: TextOverflow.ellipsis),
                      ),
                      if (matters.live.length > 1) Icon(Icons.expand_more_rounded, size: 18, color: status.mutedFg),
                    ],
                  ),
                ),
              ),
            ),
          ),
        field,
        DictationNotice(controller: _field),
        if (line != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, Space.x2, 4, 0),
            child: Semantics(
              liveRegion: true,
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      line,
                      key: const Key('ask-line'),
                      style: text.meta.copyWith(fontSize: 14, color: lineColor),
                    ),
                  ),
                  if (_voiceLine == voiceMicLine && _error == null)
                    TextButton(
                      key: const Key('ask-open-settings'),
                      style: trailingTextButton(),
                      onPressed: () => ref.read(voiceControllerProvider.notifier).openSettings(),
                      child: const Text('Settings'),
                    ),
                ],
              ),
            ),
          ),
        if (!showResults) ...[
          const SizedBox(height: Space.x4),
          for (final (label, icon, onTap) in suggestions) _AskRow(label: label, icon: icon, onTap: _busy ? null : onTap),
          if (recent.isNotEmpty) ...[
            const SectionTitle('Recent', padding: EdgeInsets.only(top: Space.x2)),
            for (final r in recent.take(3))
              _AskRow(
                label: r.question,
                icon: Icons.history_rounded,
                onTap: () {
                  _field.text = r.question;
                  _field.selection = TextSelection.collapsed(offset: r.question.length);
                  setState(() => _matterId = matters.live.any((m) => m.id == r.matterId) ? r.matterId : _matterId);
                  _focus.requestFocus();
                },
              ),
          ],
        ],
        if (showResults) ...[
          if (approvalHits.isNotEmpty) ...[
            const SectionTitle('Waiting for approval', padding: EdgeInsets.only(top: Space.x2)),
            for (final a in approvalHits)
              ListRow(
                title: a.title,
                subtitle: matterName(a.matter).isEmpty ? null : matterName(a.matter),
                padding: const EdgeInsets.symmetric(vertical: 8),
                onTap: () => _open(AppRoutes.approval(a.id)),
              ),
          ],
          if (matterHits.isNotEmpty) ...[
            SectionTitle(terms.Matters, padding: const EdgeInsets.only(top: Space.x2)),
            for (final m in matterHits)
              ListRow(
                title: m.name,
                subtitle: m.number.isEmpty ? null : m.number,
                leading: StatusDot(
                  tone: switch (m.lisaState) {
                    LisaState.running || LisaState.planning => Tone.run,
                    LisaState.waiting => Tone.judgment,
                    LisaState.blocked => Tone.blocked,
                    _ => Tone.muted,
                  },
                  pulse: m.lisaState == LisaState.running || m.lisaState == LisaState.planning,
                ),
                padding: const EdgeInsets.symmetric(vertical: 8),
                onTap: () => _open(AppRoutes.matter(m.id)),
              ),
          ],
          if (pageHits.isNotEmpty) ...[
            const SectionTitle('Go to', padding: EdgeInsets.only(top: Space.x2)),
            for (final p in pageHits)
              ListRow(
                title: p.label,
                leading: Icon(p.icon, size: 22, color: status.mutedFg),
                padding: const EdgeInsets.symmetric(vertical: 8),
                onTap: () => _open(p.path),
              ),
          ],
        ],
      ],
    );
  }
}

/// A suggestion or a recent question: an icon and one line.
class _AskRow extends StatelessWidget {
  const _AskRow({required this.label, required this.icon, required this.onTap});

  final String label;
  final IconData icon;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    return Semantics(
      button: true,
      enabled: onTap != null,
      label: label,
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget + 4),
          child: Row(
            children: [
              SizedBox(width: 28, child: Icon(icon, size: 20, color: onTap == null ? status.mutedFg : scheme.primary)),
              const SizedBox(width: Space.x3),
              Expanded(
                child: Text(
                  label,
                  style: text.body.copyWith(color: onTap == null ? status.mutedFg : null),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
