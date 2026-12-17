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
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/error_state.dart';
import '../../ui/skeleton.dart';
import '../../ui/status_dot.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matter_tabs/tab_kit.dart' show TabPanel, showFailure;
import '../matters/matter_controller.dart' show matterProvider;
import '../matters/matter_ui.dart' show matterRef;
import '../new_matter/intake_fields.dart' show IntakeField;
import '../today/today_common.dart' show TodaySection;
import '../today/today_data.dart' show todayClockProvider;
import 'auto_scroll.dart';
import 'conversation_data.dart';
import 'gaps_panel.dart';
import 'listening_bar.dart';
import 'listening_controller.dart';
import 'listening_outbox.dart';
import 'listening_progress.dart';
import 'stop_sheet.dart' show confirmDiscard;
import 'suggestions_sheet.dart';
import 'transcript_view.dart';

/// `/conversations/:id`: a conversation Lisa listened to. While she listens,
/// the bar, the consent line and the transcript as it grows; then who said
/// what, her summary, the matter it belongs to (or a new one, filled in from
/// the conversation), and what the matter still needs.
class ConversationScreen extends StatelessWidget {
  const ConversationScreen({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context) => DetailScreen(title: 'Conversation', child: ConversationView(id: id));
}

/// After processing: the line under "Lisa is done".
String doneBody(String? matterName) =>
    matterName == null ? 'Review what she found, then open the ${terms.matter}.' : 'Review what she found, then add it to $matterName.';

/// While Lisa works: the lawyer need not wait on this screen.
const processingNote = 'You can leave this screen. Lisa will notify you when she is done.';

/// The screen's body (no app bar), so it can be shown on its own.
class ConversationView extends ConsumerStatefulWidget {
  const ConversationView({super.key, required this.id});

  final String id;

  @override
  ConsumerState<ConversationView> createState() => _ConversationViewState();
}

class _ConversationViewState extends ConsumerState<ConversationView> {
  final _scroll = ScrollController();
  final _lines = NewLinesTracker();
  int _seenLines = -1;

  /// The filing choices once Lisa is done (built from the first ready record).
  ReadyModel? _ready;

  @override
  void initState() {
    super.initState();
    _lines.addListener(_changed);
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _lines.removeListener(_changed);
    _lines.dispose();
    _scroll.dispose();
    _ready?.dispose();
    super.dispose();
  }

  /// New lines while recording: follow them, or show the pill.
  void _onConversation(Conversation c, bool recording) {
    final n = c.segments.length;
    final grew = _seenLines >= 0 && n > _seenLines;
    final first = _seenLines < 0 && n > 0;
    _seenLines = n;
    if (!recording || (!grew && !first)) return;
    if (first || _lines.onNewLines()) _toNewest(animate: !first);
  }

  void _toNewest({bool animate = true}) {
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted || !_scroll.hasClients) return;
      final end = _scroll.position.maxScrollExtent;
      if (animate) {
        await _scroll.animateTo(end, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
        // Words kept arriving while it moved: the rest of the way at once.
        if (mounted && _scroll.hasClients && _scroll.position.maxScrollExtent > _scroll.offset) _scroll.jumpTo(_scroll.position.maxScrollExtent);
      } else {
        _scroll.jumpTo(end);
      }
    });
  }

  void _jumpToNewest() {
    _lines.jumped();
    _toNewest();
  }

  void _leave() {
    final router = GoRouter.maybeOf(context);
    if (router == null) return;
    router.canPop() ? router.pop() : router.go(AppRoutes.today);
  }

  Future<void> _discardReady(Conversation c) async {
    if (!await confirmDiscard(context) || !mounted) return;
    try {
      await ref.read(conversationApiProvider).discard(c.id);
      if (!mounted) return;
      AppToast.show(context, 'Moved to Recently discarded');
      _leave();
    } catch (e) {
      if (mounted) showFailure(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final id = widget.id;
    final conv = ref.watch(conversationProvider(id));
    final listening = ref.watch(listeningProvider);
    final entry = ref.watch(outboxEntryProvider(id));
    final live = listening.isLive(id);
    final c = conv.value;
    final recording = live || c?.status == ConversationStatus.recording;
    ref.listen(conversationProvider(id), (_, next) {
      final v = next.value;
      if (v != null) _onConversation(v, live || v.status == ConversationStatus.recording);
    });
    if (c != null && _seenLines < 0) _onConversation(c, recording);
    if (c != null && c.status == ConversationStatus.ready && _ready == null) _ready = ReadyModel(c)..addListener(_changed);

    final unsupported = ref.watch(suggestUnsupportedProvider);
    final glass = c != null && c.isFeature && !unsupported && (recording || c.status == ConversationStatus.ready) && _ready?.filedTo == null;

    Widget body;
    Widget? pinned;
    if (c != null && !c.isFeature) {
      // The collection also holds Lisa's call memory; that is not a conversation to show.
      body = ErrorState.noAccess(message: 'This conversation is not on a ${terms.matter} you are on.');
    } else if (c != null) {
      final ready = _ready;
      final filedTo = ready?.filedTo ?? (c.status == ConversationStatus.filed && c.matter.isNotEmpty ? c.matter : null);
      if (filedTo != null) {
        pinned = _PinnedBar(
          primary: _PinnedAction(key: const Key('open-filed-matter'), label: 'Open matter', run: () async => GoRouter.maybeOf(context)?.push(AppRoutes.matter(filedTo))),
        );
      } else if (c.status == ConversationStatus.ready && ready != null) {
        pinned = _ReadyBar(model: ready, conversation: c, onNotNow: _leave);
      } else if (c.status == ConversationStatus.failed) {
        pinned = _PinnedBar(
          primary: _PinnedAction(
            key: const Key('conversation-try-again'),
            label: 'Try again',
            run: () async {
              try {
                await ref.read(conversationApiProvider).process(c.id);
              } catch (e) {
                if (context.mounted) showFailure(context, e, 'Lisa could not start reading it. Try again.');
              }
            },
          ),
        );
      }
      final bottomRoom = glass ? WhatDidIMissBar.height + 16 : 32.0;
      body = NewLinesListener(
        tracker: _lines,
        child: ListView(
          controller: _scroll,
          padding: EdgeInsets.fromLTRB(16, 8, 16, bottomRoom),
          children: [
            const _OutboxNotice(),
            SendingBanner(conversationId: c.id),
            if (filedTo != null)
              _FiledBanner(matterId: filedTo)
            else if (c.status == ConversationStatus.ready && ready != null)
              _DoneBanner(model: ready, conversation: c)
            else if (!live)
              _StatusLine(conversation: c, sending: entry != null && entry.sending && entry.busy),
            if (!live && entry == null) StuckPanel(conversation: c),
            if (filedTo == null && c.status == ConversationStatus.ready && ready != null)
              _Ready(model: ready, conversation: c, onDiscard: () => _discardReady(c)),
            if (filedTo != null) _Filed(conversation: c, matterId: filedTo),
            if (c.status == ConversationStatus.failed) _Failed(conversation: c),
            TodaySection(
              title: recording ? 'What Lisa hears' : 'Who said what',
              topGap: recording ? 8 : 28,
              child: TranscriptView(conversation: c, live: recording, editable: !recording && c.status != ConversationStatus.processing),
            ),
          ],
        ),
      );
    } else if (conv.hasError) {
      final e = conv.error;
      body = e is ApiError && (e.isForbidden || e.isNotFound)
          ? ErrorState.noAccess(message: 'This conversation is not on a ${terms.matter} you are on.')
          : ErrorState(
              title: "Couldn't open this conversation",
              message: e is ApiError ? e.message : null,
              onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
            );
    } else {
      body = const Padding(
        padding: EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Skeleton(width: 160, height: 14), SizedBox(height: Space.stack), Skeleton(height: 60)]),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const ConnectivityBanner(),
        if (live) const ListeningBar(),
        if (!live) ListeningProgressBar(conversation: c),
        if (recording) const ConsentBanner(),
        Expanded(
          child: Stack(
            children: [
              Positioned.fill(child: body),
              if (_lines.showPill && recording)
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: (glass ? WhatDidIMissBar.height : 0) + 16,
                  child: Center(child: NewLinesPill(onTap: _jumpToNewest)),
                ),
              if (glass)
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 0,
                  child: WhatDidIMissBar(onTap: () => showSuggestions(context, id, stored: c.suggestions)),
                ),
            ],
          ),
        ),
        ?pinned,
      ],
    );
  }
}

/// A button on the pinned bar.
class _PinnedAction {
  const _PinnedAction({required this.key, required this.label, required this.run});

  final Key key;
  final String label;
  final Future<void> Function() run;
}

/// The next step, always in view at the foot of the screen: the primary
/// action, and a quiet text button beside it.
class _PinnedBar extends StatefulWidget {
  const _PinnedBar({required this.primary, this.secondary});

  final _PinnedAction primary;
  final _PinnedAction? secondary;

  @override
  State<_PinnedBar> createState() => _PinnedBarState();
}

class _PinnedBarState extends State<_PinnedBar> {
  var _busy = false;

  Future<void> _go(_PinnedAction a) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await a.run();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final secondary = widget.secondary;
    return Container(
      key: const Key('conversation-actions'),
      padding: EdgeInsets.fromLTRB(16, 10, 16, 10 + MediaQuery.paddingOf(context).bottom),
      decoration: BoxDecoration(color: scheme.surface, border: Border(top: BorderSide(color: status.border))),
      child: Row(
        children: [
          if (secondary != null) ...[
            TextButton(
              key: secondary.key,
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kDecisionButtonHeight)),
              onPressed: _busy ? null : () => _go(secondary),
              child: Text(secondary.label),
            ),
            const SizedBox(width: 8),
          ],
          Expanded(
            child: SizedBox(
              height: kDecisionButtonHeight,
              child: FilledButton(
                key: widget.primary.key,
                onPressed: _busy ? null : () => _go(widget.primary),
                child: _busy
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(widget.primary.label, maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// What the outbox could not do, in plain words, until closed.
class _OutboxNotice extends ConsumerWidget {
  const _OutboxNotice();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notice = ref.watch(listeningOutboxProvider.select((s) => s.notice));
    final start = ref.watch(listeningProvider.select((s) => s.notice));
    final words = start ?? notice;
    if (words == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: TabPanel(
        tone: Tone.blocked,
        padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
        child: Row(
          children: [
            Expanded(child: Text(words, style: text.body.copyWith(fontSize: 14, color: status.blocked))),
            IconButton(tooltip: 'Close', onPressed: ref.read(listeningProvider.notifier).dismissNotice, icon: const Icon(Icons.close_rounded, size: 20)),
          ],
        ),
      ),
    );
  }
}

/// Where the conversation is, when Lisa is not listening on this phone and
/// it is not ready or filed (those have their own banner).
class _StatusLine extends ConsumerWidget {
  const _StatusLine({required this.conversation, required this.sending});

  final Conversation conversation;
  final bool sending;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = conversation;
    final (String label, Tone tone, bool pulse) = switch (c.status) {
      _ when sending => ('Sending the recording to Lisa', Tone.run, true),
      ConversationStatus.recording => ('Recording', Tone.blocked, true),
      ConversationStatus.processing => (processingNote, Tone.run, false),
      ConversationStatus.failed => ('Lisa could not read the conversation', Tone.blocked, false),
      ConversationStatus.discarded => ('Discarded. Nothing was filed; the recording and transcript are kept.', Tone.muted, false),
      ConversationStatus.ready || ConversationStatus.filed || ConversationStatus.unknown => ('', Tone.muted, false),
    };
    if (label.isEmpty) return const SizedBox.shrink();
    final now = ref.watch(todayClockProvider)();
    final left = c.status == ConversationStatus.discarded ? restorableFor(c.discardedAt, now) : null;
    return Padding(
      padding: const EdgeInsets.only(top: 8, bottom: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              StatusDot(tone: tone, pulse: pulse),
              const SizedBox(width: 8),
              Expanded(child: Text(label, style: text.body.copyWith(fontSize: 14.5, color: tone == Tone.muted ? status.mutedFg : null).weight(500))),
            ],
          ),
          if (left != null) _RestoreRow(conversation: c, left: left),
        ],
      ),
    );
  }
}

/// On a discarded conversation still in its window: Restore.
class _RestoreRow extends ConsumerStatefulWidget {
  const _RestoreRow({required this.conversation, required this.left});

  final Conversation conversation;
  final Duration left;

  @override
  ConsumerState<_RestoreRow> createState() => _RestoreRowState();
}

class _RestoreRowState extends ConsumerState<_RestoreRow> {
  var _busy = false;

  Future<void> _restore() async {
    setState(() => _busy = true);
    try {
      await ref.read(conversationApiProvider).restore(widget.conversation.id);
      if (mounted) AppToast.show(context, 'Recording restored', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e, 'Not restored. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(
        children: [
          Expanded(child: Text(restorableLabel(widget.left), style: text.meta.copyWith(fontSize: 13))),
          OutlinedButton(
            key: const Key('conversation-restore'),
            style: OutlinedButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
            onPressed: _busy ? null : _restore,
            child: const Text('Restore'),
          ),
        ],
      ),
    );
  }
}

/// "Lisa is done": what to do next, at the top.
class _DoneBanner extends ConsumerWidget {
  const _DoneBanner({required this.model, required this.conversation});

  final ReadyModel model;
  final Conversation conversation;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    return ListenableBuilder(
      listenable: model,
      builder: (context, _) {
        final proposal = model.proposal(conversation);
        final name = proposal == null ? null : proposalName(ref, proposal);
        return Padding(
          padding: const EdgeInsets.only(top: 8),
          child: TabPanel(
            key: const Key('done-banner'),
            tone: Tone.ok,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Lisa is done', style: text.title.copyWith(fontSize: 18)),
                const SizedBox(height: 4),
                Text(doneBody(name), style: text.body.copyWith(fontSize: 14.5, height: 1.4)),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// The matter a proposal names: its name and first case number when the
/// matter is readable, else what Lisa called it.
String proposalName(WidgetRef ref, ConversationMatch match) {
  final matter = ref.watch(matterProvider(match.matter)).value;
  if (matter != null) return matter.name;
  return match.title.isNotEmpty ? match.title : 'the ${terms.matter}';
}

/// The pinned bar while ready: Add to the matter (strong match) or Open
/// matter (the new-matter form), and Not now.
class _ReadyBar extends ConsumerWidget {
  const _ReadyBar({required this.model, required this.conversation, required this.onNotNow});

  final ReadyModel model;
  final Conversation conversation;
  final VoidCallback onNotNow;

  Future<void> _file(BuildContext context, Future<String> Function() send, String done) async {
    model.busy = true;
    try {
      final matter = await send();
      HapticFeedback.lightImpact();
      model.filedTo = matter;
      if (context.mounted) AppToast.show(context, done, tone: ToastTone.success);
    } catch (e) {
      if (context.mounted) showFailure(context, e, 'Not filed. Try again.');
    } finally {
      model.busy = false;
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return ListenableBuilder(
      listenable: model,
      builder: (context, _) {
        final api = ref.read(conversationApiProvider);
        final c = conversation;
        final proposal = model.proposal(c);
        final notNow = _PinnedAction(key: const Key('not-now'), label: 'Not now', run: () async => onNotNow());
        if (proposal != null) {
          return _PinnedBar(
            secondary: notNow,
            primary: _PinnedAction(
              key: const Key('match-add'),
              label: 'Add to ${proposalName(ref, proposal)}',
              run: () => _file(context, () => api.fileToMatter(c.id, proposal.matter), 'Added to the ${terms.matter}'),
            ),
          );
        }
        return _PinnedBar(
          secondary: notNow,
          primary: _PinnedAction(
            key: const Key('open-matter'),
            label: 'Open ${terms.matter}',
            run: () async {
              final missing = model.firstMissing;
              if (missing != null) {
                // Show the field that needs a value and put the cursor in it.
                final target = missing.key.currentContext;
                if (target != null) await Scrollable.ensureVisible(target, duration: const Duration(milliseconds: 250), alignment: 0.2);
                missing.focus.requestFocus();
                return;
              }
              await _file(context, () => api.fileAsNewMatter(c.id, model.values()), '${terms.Matter} opened');
            },
          ),
        );
      },
    );
  }
}

class _Failed extends StatelessWidget {
  const _Failed({required this.conversation});

  final Conversation conversation;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final why = dedash(conversation.error).trim();
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Text(why.isNotEmpty ? why : 'Something went wrong while Lisa was reading it. Nothing recorded is lost.', style: text.meta),
    );
  }
}

// ---------------------------------------------------------------- ready: file it

/// One field of the new matter: what Lisa filled and the words it came from.
class MatterDraft {
  MatterDraft(this.wire, this.label, String value, this.quote, {this.hint = ''}) : controller = TextEditingController(text: value);

  final String wire;
  final String label;
  final String quote;

  /// Under the field: what happens when it is left empty.
  final String hint;
  final TextEditingController controller;
  final focus = FocusNode();
  final key = GlobalKey();

  void dispose() {
    controller.dispose();
    focus.dispose();
  }
}

/// The filing choices once Lisa is done, shared by the form in the page and
/// the pinned bar: the match (or "Not this matter"), the new matter's fields,
/// and where it was filed from here.
class ReadyModel extends ChangeNotifier {
  ReadyModel(Conversation c) : _fields = _build(c.extraction), _court = _courtOf(c.extraction), _language = _languageOf(c.extraction) {
    for (final f in _fields) {
      f.controller.addListener(notifyListeners);
    }
  }

  final List<MatterDraft> _fields;
  CourtCode _court;
  String _language;
  bool _notThis = false;
  bool _busy = false;
  String? _filedTo;

  List<MatterDraft> get fields => _fields;
  CourtCode get court => _court;
  set court(CourtCode v) {
    _court = v;
    notifyListeners();
  }

  String get language => _language;
  set language(String v) {
    _language = v;
    notifyListeners();
  }

  /// "Not this matter" was tapped: the new-matter form is the offer.
  bool get notThis => _notThis;
  set notThis(bool v) {
    _notThis = v;
    notifyListeners();
  }

  bool get busy => _busy;
  set busy(bool v) {
    _busy = v;
    notifyListeners();
  }

  /// Filed from here; the screen moves on before the record says so.
  String? get filedTo => _filedTo;
  set filedTo(String? v) {
    _filedTo = v;
    notifyListeners();
  }

  /// The matter to add it to: the one it was started in, else Lisa's strong
  /// match; null once "Not this matter" was tapped or with neither.
  ConversationMatch? proposal(Conversation c) {
    if (_notThis) return null;
    final started = c.matter.isNotEmpty;
    final match = started ? ConversationMatch(matter: c.matter, score: 1) : c.match;
    return match != null && match.strong ? match : null;
  }

  /// The first required field still empty.
  MatterDraft? get firstMissing {
    for (final f in _fields) {
      if ((f.wire == 'client_name' || f.wire == 'matter_name') && f.controller.text.trim().isEmpty) return f;
    }
    return null;
  }

  bool get formReady => firstMissing == null;

  static CourtCode _courtOf(ConversationExtraction x) {
    final code = CourtCode.fromWire(x.courtCode);
    return code != CourtCode.none ? code : courtFromWords(x.court);
  }

  static String _languageOf(ConversationExtraction x) {
    final said = x.clientLanguage.isNotEmpty ? x.clientLanguage : x.fields.where((f) => f.field == 'client_language').firstOrNull?.value ?? '';
    return clientLanguages.containsKey(said) ? said : '';
  }

  static List<MatterDraft> _build(ConversationExtraction x) {
    final out = <MatterDraft>[];
    final seen = <String>{};
    for (final v in x.fields) {
      if (_hidden.contains(v.field) || seen.contains(v.field) || v.value.trim().isEmpty) continue;
      seen.add(v.field);
      final label = IntakeField.fromWire(v.field)?.shortLabel ?? _extraLabels[v.field] ?? v.field.replaceAll('_', ' ');
      out.add(MatterDraft(v.field, label, v.value, v.quote));
    }
    void extra(String wire, String label, String value, String quote) {
      if (value.trim().isEmpty || seen.contains(wire)) return;
      seen.add(wire);
      out.add(MatterDraft(wire, label, value, quote));
    }

    // The client and the matter as Lisa named them, when the intake fields did not.
    extra('client_name', IntakeField.fromWire('client_name')!.shortLabel, x.clientName, x.quoteFor('client_name'));
    extra('matter_name', IntakeField.fromWire('matter_name')!.shortLabel, x.matterName, x.quoteFor('matter_name'));
    // The kind of case ("writ petition") is the matter type.
    extra('matter_type', IntakeField.matterType.shortLabel, x.caseType, x.quoteFor('case_type'));
    extra('case_numbers', _extraLabels['case_numbers']!, x.caseNumbers.join(', '), x.quoteFor('case_numbers'));
    extra('cnr', _extraLabels['cnr']!, x.cnr, x.quoteFor('cnr'));
    extra('client_phone', _extraLabels['client_phone']!, x.clientPhone, x.quoteFor('client_phone'));
    // A matter needs a name and a client, even when nobody said them.
    for (final f in const ['client_name', 'matter_name']) {
      if (!seen.contains(f)) out.insert(0, MatterDraft(f, IntakeField.fromWire(f)!.shortLabel, '', ''));
    }
    // Always offered, never required.
    final number = out.indexWhere((d) => d.wire == 'matter_number');
    final label = IntakeField.fromWire('matter_number')?.shortLabel ?? terms.firmNumber;
    if (number < 0) {
      out.add(MatterDraft('matter_number', label, '', '', hint: matterNumberHint));
    } else {
      final d = out[number];
      out[number] = MatterDraft(d.wire, d.label, d.controller.text, d.quote, hint: matterNumberHint);
      d.dispose();
    }
    out.sort((a, b) => _rank(a.wire).compareTo(_rank(b.wire)));
    return out;
  }

  static int _rank(String wire) => switch (wire) {
    'client_name' => 0,
    'matter_name' => 1,
    'matter_number' => 2,
    _ => 3,
  };

  /// Sent as one flat object keyed by intake field name, plus `court_code`,
  /// `case_numbers`, `client_phone` and `client_language`.
  Map<String, Object> values() {
    final out = <String, Object>{};
    for (final f in _fields) {
      final v = f.controller.text.trim();
      if (v.isEmpty) continue;
      out[f.wire] = switch (f.wire) {
        'case_numbers' => [
          for (final n in v.split(RegExp(r'[,;\n]')))
            if (n.trim().isNotEmpty) normalizeCaseNumber(n),
        ],
        'client_phone' => normalizePhone(v) ?? v,
        _ => v,
      };
    }
    if (_court != CourtCode.none) out['court_code'] = _court.wire;
    if (_language.isNotEmpty) out['client_language'] = _language;
    return out;
  }

  @override
  void dispose() {
    for (final f in _fields) {
      f.dispose();
    }
    super.dispose();
  }
}

/// Lisa's reading: the summary, then the matter it sounds like or a new
/// matter filled in from it. The buttons that file it are on the pinned bar.
class _Ready extends ConsumerWidget {
  const _Ready({required this.model, required this.conversation, required this.onDiscard});

  final ReadyModel model;
  final Conversation conversation;
  final VoidCallback onDiscard;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = conversation;
    final text = AppText.of(context);
    final api = ref.read(conversationApiProvider);
    final summary = dedash(c.summary.isNotEmpty ? c.summary : c.extraction.summary).trim();
    return ListenableBuilder(
      listenable: model,
      builder: (context, _) {
        final proposal = model.proposal(c);
        final candidates = proposal == null && !model.notThis ? [for (final m in c.extraction.candidates.take(3)) if (m.matter.isNotEmpty) m] : const <ConversationMatch>[];
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (summary.isNotEmpty)
              TodaySection(
                title: 'Summary',
                topGap: 20,
                child: TabPanel(child: Text(summary, style: text.body.copyWith(height: 1.5))),
              ),
            if (c.extraction.facts.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final f in c.extraction.facts.take(8))
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [Text('·  ', style: text.meta), Expanded(child: Text(dedash(f), style: text.body.copyWith(fontSize: 14.5)))],
                        ),
                      ),
                  ],
                ),
              ),
            if (proposal != null)
              _MatchCard(match: proposal, started: c.matter.isNotEmpty, busy: model.busy, onNotThis: () => model.notThis = true)
            else ...[
              if (candidates.isNotEmpty)
                _Candidates(
                  candidates: candidates,
                  busy: model.busy,
                  onAdd: (m) async {
                    model.busy = true;
                    try {
                      model.filedTo = await api.fileToMatter(c.id, m.matter);
                      HapticFeedback.lightImpact();
                      if (context.mounted) AppToast.show(context, 'Added to the ${terms.matter}', tone: ToastTone.success);
                    } catch (e) {
                      if (context.mounted) showFailure(context, e, 'Not filed. Try again.');
                    } finally {
                      model.busy = false;
                    }
                  },
                ),
              _NewMatterForm(model: model, conversation: c),
            ],
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                key: const Key('conversation-discard'),
                style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                onPressed: model.busy ? null : onDiscard,
                child: Text('Not for a ${terms.matter}: discard it'),
              ),
            ),
          ],
        );
      },
    );
  }
}

/// "This sounds like Reddy v. State, WP 1234/2026. Add this conversation to it?"
/// The Add is on the pinned bar.
class _MatchCard extends ConsumerWidget {
  const _MatchCard({required this.match, required this.busy, required this.onNotThis, this.started = false});

  final ConversationMatch match;

  /// Listening was started from this matter: "Add this conversation to ...?"
  final bool started;
  final bool busy;
  final VoidCallback onNotThis;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final matter = ref.watch(matterProvider(match.matter)).value;
    final scheme = Theme.of(context).colorScheme;
    final name = matter != null
        ? [matter.name, if (matter.caseNumbers.isNotEmpty) matter.caseNumbers.first else if (matter.number.isNotEmpty) matterRef(matter.number)].join(', ')
        : match.title.isNotEmpty
        ? match.title
        : 'a ${terms.matter} you have';
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: TabPanel(
        key: const Key('match-card'),
        tone: Tone.primary,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text.rich(
              TextSpan(
                children: [
                  TextSpan(text: started ? 'Add this conversation to ' : 'This sounds like '),
                  TextSpan(text: name, style: const TextStyle(fontStyle: FontStyle.italic)),
                  TextSpan(text: started ? '?' : '. Add this conversation to it?'),
                ],
              ),
              style: text.title.copyWith(fontSize: 18, height: 1.35, color: scheme.onSurface),
            ),
            if (match.reasons.isNotEmpty) ...[
              const SizedBox(height: 8),
              for (final r in match.reasons.take(4)) Text('·  ${dedash(r)}', style: text.meta.copyWith(fontSize: 13.5)),
            ],
            const SizedBox(height: Space.x3),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton(
                key: const Key('match-not-this'),
                style: OutlinedButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kDecisionButtonHeight)),
                onPressed: busy ? null : onNotThis,
                child: Text('Not this ${terms.matter}'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// When a conversation looks stuck (the same rule as the web,
/// lib/os/conversation-stuck.ts): recording with no piece reaching the server
/// for 3 minutes, or processing for more than 10.
const recordingStall = Duration(minutes: 3);
const processingStale = Duration(minutes: 10);

enum Stuck { recordingStalled, processingStale }

Stuck? stuckState(Conversation c, DateTime now) {
  final updated = c.updated;
  if (updated == null) return null;
  final age = now.difference(updated);
  if (c.status == ConversationStatus.recording && age > recordingStall) return Stuck.recordingStalled;
  if (c.status == ConversationStatus.processing && age > processingStale) return Stuck.processingStale;
  return null;
}

/// "Stop and process": Lisa reads what reached her. Shown only when this phone
/// is not the one recording.
class StuckPanel extends ConsumerStatefulWidget {
  const StuckPanel({super.key, required this.conversation, this.now});

  final Conversation conversation;

  /// For tests: the clock.
  final DateTime Function()? now;

  @override
  ConsumerState<StuckPanel> createState() => _StuckPanelState();
}

class _StuckPanelState extends ConsumerState<StuckPanel> {
  Timer? _tick;
  var _busy = false;

  @override
  void initState() {
    super.initState();
    // Time passing can make a conversation stuck without the record changing.
    _tick = Timer.periodic(const Duration(seconds: 15), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _process() async {
    setState(() => _busy = true);
    try {
      await ref.read(conversationApiProvider).process(widget.conversation.id);
    } catch (e) {
      if (mounted) showFailure(context, e, 'Lisa could not start reading it. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final stuck = stuckState(widget.conversation, (widget.now ?? DateTime.now)());
    if (stuck == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    final (String title, String body) = switch (stuck) {
      Stuck.recordingStalled => (
        'No new audio has reached Lisa for a few minutes',
        'If the recording has stopped, Lisa can read what she has. Everything recorded so far is kept.',
      ),
      Stuck.processingStale => (
        'Lisa is taking longer than she should',
        'The reading was probably interrupted. Lisa can start it again; nothing recorded is lost.',
      ),
    };
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: TabPanel(
        key: const Key('conversation-stuck'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: text.body.weight(600)),
            const SizedBox(height: 4),
            Text(body, style: text.meta.copyWith(fontSize: 13.5, height: 1.4)),
            const SizedBox(height: Space.x3),
            SizedBox(
              height: kDecisionButtonHeight,
              child: FilledButton(
                key: const Key('stop-and-process'),
                onPressed: _busy ? null : _process,
                child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Stop and process'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Lisa was not sure (no strong match, or two matters too close to call): the
/// near ones, each one tap to file to.
class _Candidates extends StatelessWidget {
  const _Candidates({required this.candidates, required this.busy, required this.onAdd});

  final List<ConversationMatch> candidates;
  final bool busy;
  final void Function(ConversationMatch m) onAdd;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return TodaySection(
      title: 'It could be one of these',
      topGap: 24,
      child: TabPanel(
        key: const Key('match-candidates'),
        padding: EdgeInsets.zero,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (n, m) in candidates.indexed) ...[
              if (n > 0) const Divider(height: 1),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(m.title.isNotEmpty ? m.title : 'A ${terms.matter}', style: text.body.copyWith(fontSize: 15.5).weight(500)),
                    if (m.reasons.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(m.reasons.take(2).map(dedash).join('; '), style: text.meta.copyWith(fontSize: 13)),
                      ),
                    TextButton(
                      key: Key('candidate-add-${m.matter}'),
                      style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
                      onPressed: busy ? null : () => onAdd(m),
                      child: Text('Add to this ${terms.matter}'),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// The matter number is optional here: the server gives the firm's next one.
String get matterNumberHint => "Optional. Leave it empty and the ${terms.matter} gets your firm's next number.";

/// Labels for the fields only the conversation fills.
const _extraLabels = {
  'case_numbers': 'Case numbers',
  'client_phone': "Client's phone",
  'cnr': 'CNR',
};

/// The fields the conversation form never shows (the firm's own settings, and
/// the court and language, which have their own choices).
const _hidden = {'region', 'classification', 'playbook', 'team', 'responsible_partner', 'residency', 'court', 'court_code', 'case_type', 'client_language'};

/// The court Lisa heard, as one of the cause-list courts.
CourtCode courtFromWords(String words) {
  final w = words.toLowerCase();
  if (w.isEmpty) return CourtCode.none;
  if (w.contains('tshc') || w.contains('telangana')) return CourtCode.tshc;
  if (w.contains('aphc') || w.contains('andhra')) return CourtCode.aphc;
  return CourtCode.other;
}

/// "Open a new matter with this?": every value with the quote it came from,
/// each editable. Open matter is on the pinned bar.
class _NewMatterForm extends StatelessWidget {
  const _NewMatterForm({required this.model, required this.conversation});

  final ReadyModel model;
  final Conversation conversation;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final x = conversation.extraction;
    final courtWords = x.quoteFor('court').isNotEmpty ? x.quoteFor('court') : x.court;
    return TodaySection(
      title: 'Open a new ${terms.matter} with this?',
      topGap: 24,
      child: TabPanel(
        key: const Key('new-matter-form'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Lisa filled this in from the conversation. Change anything first.', style: text.meta.copyWith(fontSize: 13.5)),
            for (final f in model.fields)
              Padding(
                key: f.key,
                padding: const EdgeInsets.only(top: 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextField(
                      key: Key('field-${f.wire}'),
                      controller: f.controller,
                      focusNode: f.focus,
                      minLines: 1,
                      maxLines: f.wire == 'objective' ? 4 : 2,
                      keyboardType: f.wire == 'client_phone' ? TextInputType.phone : TextInputType.text,
                      decoration: InputDecoration(labelText: f.label),
                    ),
                    if (f.quote.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4, left: 2),
                        child: Text('“${dedash(f.quote)}”', style: text.meta.copyWith(fontSize: 12.5, fontStyle: FontStyle.italic)),
                      ),
                    if (f.hint.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4, left: 2),
                        child: Text(f.hint, style: text.meta.copyWith(fontSize: 12.5)),
                      ),
                  ],
                ),
              ),
            const SizedBox(height: 16),
            Text('Court', style: text.meta),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final c in const [CourtCode.tshc, CourtCode.aphc, CourtCode.other])
                  ChoiceChip(
                    key: Key('court-${c.wire}'),
                    label: Text(c == CourtCode.other ? 'Other court' : c.short),
                    selected: model.court == c,
                    onSelected: (on) => model.court = on ? c : CourtCode.none,
                  ),
              ],
            ),
            if (courtWords.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4, left: 2),
                child: Text('“${dedash(courtWords)}”', style: text.meta.copyWith(fontSize: 12.5, fontStyle: FontStyle.italic)),
              ),
            const SizedBox(height: 16),
            Text("Client's language, for Lisa's calls", style: text.meta),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final e in {...clientLanguages, '': 'Not sure'}.entries)
                  ChoiceChip(
                    key: Key('new-language-${e.key.isEmpty ? 'any' : e.key}'),
                    label: Text(e.value),
                    selected: model.language == e.key,
                    onSelected: (_) => model.language = e.key,
                  ),
              ],
            ),
            if (!model.formReady)
              Padding(
                padding: const EdgeInsets.only(top: 14),
                child: Text('Add the client and the ${terms.matter} name to open it.', style: text.meta.copyWith(fontSize: 12.5)),
              ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------- filed

/// "Filed to" and the matter, at the top. Open matter is on the pinned bar.
class _FiledBanner extends ConsumerWidget {
  const _FiledBanner({required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final matter = ref.watch(matterProvider(matterId)).value;
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: TabPanel(
        key: const Key('filed-card'),
        tone: Tone.ok,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Filed to ${matter?.name ?? 'the matter'}', style: text.title.copyWith(fontSize: 18)),
            const SizedBox(height: 4),
            Text('The recording and transcript are kept on the ${terms.matter}.', style: text.meta.copyWith(fontSize: 13.5)),
          ],
        ),
      ),
    );
  }
}

/// Filed: the summary and what the matter still needs (with Call client).
class _Filed extends StatelessWidget {
  const _Filed({required this.conversation, required this.matterId});

  final Conversation conversation;
  final String matterId;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final summary = dedash(conversation.summary.isNotEmpty ? conversation.summary : conversation.extraction.summary).trim();
    final reading = conversation.status != ConversationStatus.filed;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (summary.isNotEmpty && !reading)
          TodaySection(title: 'Summary', topGap: 20, child: Text(summary, style: text.body.copyWith(height: 1.5))),
        TodaySection(
          title: 'What the ${terms.matter} still needs',
          topGap: 24,
          child: reading && conversation.gaps.isEmpty
              ? Row(
                  children: [
                    const StatusDot(tone: Tone.run, pulse: true),
                    const SizedBox(width: 8),
                    Expanded(child: Text('Lisa is checking what is missing.', style: text.meta)),
                  ],
                )
              : GapsPanel(conversationId: conversation.id, matterId: matterId, gaps: conversation.gaps, suggestedPhone: conversation.extraction.clientPhone),
        ),
      ],
    );
  }
}
