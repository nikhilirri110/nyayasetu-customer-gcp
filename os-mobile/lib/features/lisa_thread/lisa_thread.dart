import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart' show UploadFile;
import '../../core/api/api_error.dart';
import '../../core/files/pickers.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/push/push_service.dart' show OpenThreads, openThreadsProvider;
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/error_state.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/status_dot.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import '../documents/document_actions.dart' show AddSource, chooseAddSource;
import '../documents/document_detail.dart';
import '../matters/matter_controller.dart';
import '../matters/matter_ui.dart' show lisaStateView;
import '../matters/objective_sheet.dart' show ObjectiveSent;
import '../today/today_data.dart' show Part;
import 'composer.dart';
import 'lisa_thread_data.dart';
import 'message_views.dart';

/// Questions that work for any practice area (the web's `SUGGESTED`).
List<String> get lisaSuggestedQuestions => [
  'Where does this ${terms.matter} stand?',
  'What is blocking progress?',
  'Which deadlines are coming up?',
  'What changed since yesterday?',
];

/// The matter's conversation with Lisa: the thread, newest at the bottom, and
/// the composer pinned under it. Answers come with passage chips that open the
/// exact span in the source, and with the next steps Lisa suggests.
class LisaThread extends ConsumerStatefulWidget {
  const LisaThread({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<LisaThread> createState() => _LisaThreadState();
}

class _LisaThreadState extends ConsumerState<LisaThread> {
  /// Further than this from the newest message offers "Jump to latest".
  static const double _awayAt = 160;

  final _scroll = ScrollController();
  late final TextEditingController _text;
  final _focus = FocusNode();

  /// Scrolled up, away from the newest message.
  final _away = ValueNotifier<bool>(false);

  /// Something new arrived while scrolled away.
  final _unseen = ValueNotifier<bool>(false);

  /// Each row's key, so the newest can be measured to bring the start of a long answer into view when it lands.
  final _rowKeys = <String, GlobalKey>{};
  String? _newestRow;

  /// Why the last question, retry or file did not go; shown over the composer.
  String? _notice;

  String get _id => widget.matterId;

  void _say(String? notice) {
    if (mounted && notice != _notice) setState(() => _notice = notice);
  }

  @override
  void initState() {
    super.initState();
    _text = TextEditingController(text: ref.read(lisaDraftProvider(_id)).text);
    _scroll.addListener(_onScroll);
    _focus.addListener(_onFocus);
    // A reply from Lisa that lands here while it is in front pops no banner.
    _threads = ref.read(openThreadsProvider)
      ..enter(this, matter: () => widget.matterId, showing: () => mounted && (ModalRoute.of(context)?.isCurrent ?? true));
  }

  late final OpenThreads _threads;

  @override
  void dispose() {
    _threads.leave(this);
    _scroll
      ..removeListener(_onScroll)
      ..dispose();
    _focus
      ..removeListener(_onFocus)
      ..dispose();
    _text.dispose();
    _away.dispose();
    _unseen.dispose();
    super.dispose();
  }

  bool get _reduceMotion => MediaQuery.maybeDisableAnimationsOf(context) ?? false;

  void _onScroll() {
    if (!_scroll.hasClients) return;
    final away = _scroll.offset > _awayAt;
    _away.value = away;
    if (!away) _unseen.value = false;
  }

  /// Writing: the matter header folds away so the thread keeps its room above the keyboard.
  void _onFocus() {
    if (!_focus.hasFocus) return;
    final outer = context.findAncestorStateOfType<NestedScrollViewState>()?.outerController;
    if (outer == null || !outer.hasClients) return;
    final max = outer.position.maxScrollExtent;
    if (outer.offset >= max) return;
    if (_reduceMotion) {
      outer.jumpTo(max);
    } else {
      unawaited(outer.animateTo(max, duration: const Duration(milliseconds: 250), curve: Curves.easeOutCubic));
    }
  }

  void _toLatest() {
    _unseen.value = false;
    if (!_scroll.hasClients || _scroll.offset == 0) return;
    if (_reduceMotion) {
      _scroll.jumpTo(0);
    } else {
      unawaited(_scroll.animateTo(0, duration: const Duration(milliseconds: 300), curve: Curves.easeOutCubic));
    }
  }

  /// The thread moved: a new row, or the newest reply landing. At the bottom a
  /// long answer is brought in from its start; scrolled away, the pill says so.
  void _onMessages(Part<List<Message>>? prev, Part<List<Message>> next) {
    final before = prev?.data.firstOrNull;
    final now = next.data.firstOrNull;
    if (now == null || prev == null || prev.loading) return;
    final isNew = before?.id != now.id;
    final landed = now.role == MessageRole.lisa && !now.status.isInFlight && (isNew || before!.status.isInFlight);
    if (!isNew && !landed) return;
    if (_away.value) {
      // Your own question brings you down to it; anything else waits for you.
      final mine = now.role == MessageRole.user && now.user == ref.read(meProvider)?.id;
      if (!mine) _unseen.value = true;
      return;
    }
    if (landed && now.status == MessageStatus.complete) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _showStartOfNewest());
    }
  }

  void _showStartOfNewest() {
    if (!mounted || !_scroll.hasClients) return;
    final box = _rowKeys[_newestRow]?.currentContext?.findRenderObject();
    if (box is! RenderBox || !box.hasSize) return;
    final viewport = _scroll.position.viewportDimension;
    // The list is drawn from the bottom: the newest row's top sits its height (plus padding) above offset 0.
    final target = math.min(box.size.height + 28 - viewport, _scroll.position.maxScrollExtent);
    if (target <= _scroll.offset) return;
    if (_reduceMotion) {
      _scroll.jumpTo(target);
    } else {
      unawaited(_scroll.animateTo(target, duration: const Duration(milliseconds: 350), curve: Curves.easeOutCubic));
    }
  }

  // ---- actions ----

  /// Puts [question] in the composer. A question already being written is
  /// never lost: the person chooses to replace it or add this after it.
  Future<void> _prefill(String question) async {
    final current = _text.text.trim();
    var next = question;
    if (current.isNotEmpty && current != question.trim()) {
      final choice = await showAdaptiveActionSheet(
        context,
        title: 'You have a question in progress',
        actions: const [
          SheetAction('replace', Icons.swap_horiz_rounded, 'Replace it with this one'),
          SheetAction('add', Icons.playlist_add_rounded, 'Add this after what you wrote'),
        ],
      );
      if (!mounted || choice == null) return;
      if (choice == 'add') next = '${_text.text.trimRight()}\n\n$question';
    }
    _text.value = TextEditingValue(text: next, selection: TextSelection.collapsed(offset: next.length));
    ref.read(lisaDraftProvider(_id).notifier).setText(next);
    _focus.requestFocus();
  }

  Future<void> _send() async {
    _say(null);
    final error = await ref.read(lisaDraftProvider(_id).notifier).send();
    if (!mounted) return;
    if (error != null) {
      _say(error);
      return;
    }
    HapticFeedback.lightImpact();
    _toLatest();
  }

  Future<void> _attach() async {
    final choice = await chooseAddSource(context, drive: false, title: 'Attach to your question');
    if (choice == null || !mounted) return;
    _say(null);
    final pickers = ref.read(pickersProvider);
    final List<UploadFile> files;
    try {
      files = switch (choice) {
        AddSource.files => await pickers.files(),
        AddSource.photos => await pickers.photos(),
        AddSource.camera => await pickers.camera(),
        _ => await pickers.scan(),
      };
    } on PickerFailure catch (e) {
      _say(e.message);
      return;
    }
    if (files.isEmpty) return;
    final outcome = await ref.read(lisaDraftProvider(_id).notifier).attach(files);
    if (!mounted) return;
    _say(outcome.message);
  }

  Future<void> _retry(Message question) async {
    _say(null);
    final error = await ref.read(lisaDraftProvider(_id).notifier).retry(question);
    if (!mounted) return;
    if (error != null) {
      _say(error);
    } else {
      HapticFeedback.lightImpact();
      _toLatest();
    }
  }

  Future<void> _runObjective(MessageAction action) async {
    final objective = action.objective.trim().isNotEmpty ? action.objective.trim() : action.label.trim();
    if (objective.isEmpty) return;
    // While the objective is on its way the sheet stays up, so the plan id
    // (and the "drafting" note) is never lost to a stray swipe.
    final busy = ValueNotifier<bool>(false);
    final ObjectiveSent? sent;
    try {
      sent = await AppSheet.show<ObjectiveSent>(
        context,
        useRootNavigator: true,
        title: 'Run this as a plan',
        hold: busy,
        child: _ObjectiveConfirm(matterId: _id, objective: objective, busy: busy),
      );
    } finally {
      busy.dispose();
    }
    if (sent == null || !mounted) return;
    ref.read(pendingObjectivesProvider.notifier).add(_id, PendingObjective(planId: sent.planId, objective: sent.objective));
    AppToast.show(context, 'Lisa is drafting a plan. You approve it before anything runs.', tone: ToastTone.success);
  }

  Future<void> _copy(String content) async {
    final choice = await showAdaptiveMenu(context, actions: const [SheetAction('copy', Icons.copy_rounded, 'Copy text', symbol: 'doc.on.doc')]);
    if (choice != 'copy' || !mounted) return;
    await Clipboard.setData(ClipboardData(text: plainMessageText(content)));
    if (mounted) AppToast.show(context, 'Copied');
  }

  void _openDocument(String sourceId) => DocumentDetail.show(context, matterId: _id, sourceId: sourceId);

  // ---- build ----

  @override
  Widget build(BuildContext context) {
    ref.listen<String>(lisaDraftProvider(_id).select((d) => d.text), (_, next) {
      if (_text.text != next) _text.value = TextEditingValue(text: next, selection: TextSelection.collapsed(offset: next.length));
      // Typing again puts the last problem away.
      _say(null);
    });
    ref.listen<Part<List<Message>>>(matterMessagesProvider(_id), _onMessages);

    final part = ref.watch(matterMessagesProvider(_id));
    final messages = part.data;

    final Widget thread;
    if (part.loading && messages.isEmpty) {
      thread = const _ThreadSkeleton();
    } else if (part.failed && messages.isEmpty) {
      final e = part.error;
      thread = ListView(
        primary: false,
        children: [
          if (e is ApiError && e.isForbidden)
            const ErrorState.noAccess()
          else
            ErrorState(
              title: "Couldn't load the conversation",
              message: e is ApiError ? e.message : null,
              onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
            ),
        ],
      );
    } else if (messages.isEmpty) {
      thread = _EmptyThread(matterId: _id, onPick: _prefill);
    } else {
      thread = _threadList(messages);
    }

    return Column(
      children: [
        // What Lisa is doing on this matter, live (the header no longer says it).
        LisaStatusLine(matterId: _id),
        Expanded(
          child: Stack(
            children: [
              Positioned.fill(child: thread),
              Positioned(
                left: 0,
                right: 0,
                bottom: 12,
                child: Center(child: _JumpToLatest(away: _away, unseen: _unseen, onTap: _toLatest)),
              ),
            ],
          ),
        ),
        LisaComposer(
          matterId: _id,
          controller: _text,
          focus: _focus,
          onAttach: _attach,
          onSend: _send,
          notice: _notice,
          onDismissNotice: () => _say(null),
        ),
      ],
    );
  }

  Widget _threadList(List<Message> messages) {
    final entries = threadEntries(messages);
    final offset = entries.length - messages.length;
    final me = ref.watch(meProvider)?.id;
    final busy = ref.watch(lisaDraftProvider(_id).select((d) => d.busy));
    final documents = readableDocuments(ref.watch(matterSourcesProvider(_id)).data);
    final keys = {for (var i = 0; i < entries.length; i++) entries[i].key: i};
    _newestRow = entries.firstOrNull?.key;
    _rowKeys.removeWhere((k, _) => !keys.containsKey(k));

    Widget row(int index) {
      final entry = entries[index];
      final Widget child = switch (entry) {
        AwaitingReplyEntry(:final question) => LisaReplyView(
          message: null,
          question: question,
          documents: documents,
          latest: true,
          busy: busy,
        ),
        MessageEntry(:final message) when message.role == MessageRole.user => QuestionBubble(
          message: message,
          mine: message.user.isEmpty || message.user == me,
          onOpenAttachment: _openDocument,
          onLongPress: () => _copy(message.content),
        ),
        MessageEntry(:final message) => Builder(
          builder: (context) {
            final question = questionBefore(messages, index - offset);
            return LisaReplyView(
              message: message,
              question: question,
              documents: documents,
              latest: index == 0,
              busy: busy,
              onRetry: question == null ? null : () => _retry(question),
              onEdit: question == null ? null : () => _prefill(question.content),
              onAsk: _prefill,
              onObjective: _runObjective,
              onLongPress: () => _copy(message.content),
            );
          },
        ),
      };
      return KeyedSubtree(
        key: ValueKey(entry.key),
        child: Padding(
          key: _rowKeys.putIfAbsent(entry.key, GlobalKey.new),
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: child,
        ),
      );
    }

    return ListView.builder(
      controller: _scroll,
      reverse: true,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
      itemCount: entries.length + 1,
      findChildIndexCallback: (key) => key is ValueKey<String> ? keys[key.value] : null,
      itemBuilder: (context, i) => i == entries.length ? _ThreadNote(matterId: _id, cut: messages.length >= 200) : row(i),
    );
  }
}

/// The line at the top of the thread: where Lisa's answers come from.
class _ThreadNote extends ConsumerWidget {
  const _ThreadNote({required this.matterId, required this.cut});

  final String matterId;

  /// Older messages were left out (the phone reads the latest 200).
  final bool cut;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final name = ref.watch(matterProvider(matterId).select((m) => m.value?.name)) ?? '';
    return Padding(
      key: const ValueKey('thread-note'),
      padding: const EdgeInsets.only(top: 8, bottom: 8),
      child: Column(
        children: [
          if (cut)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Text('Earlier messages are on the web.', style: text.meta.copyWith(fontSize: 12), textAlign: TextAlign.center),
            ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(padding: const EdgeInsets.only(top: 1), child: Icon(Icons.verified_user_outlined, size: 15, color: status.mutedFg)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Answers come from the ${name.isEmpty ? terms.matter : name} record only. Quotes open their source; her own analysis is labelled as hers.',
                  style: text.meta.copyWith(fontSize: 12.5),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _EmptyThread extends StatelessWidget {
  const _EmptyThread({required this.matterId, required this.onPick});

  final String matterId;
  final void Function(String question) onPick;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return ListView(
      primary: false,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
      children: [
        const Center(child: LisaMark(size: 34)),
        const SizedBox(height: 14),
        Text('Ask Lisa about this ${terms.matter}.', textAlign: TextAlign.center, style: text.title),
        const SizedBox(height: 6),
        Text('She has read the ${terms.matter} record. Attach files to ask about them too.', textAlign: TextAlign.center, style: text.meta.copyWith(fontSize: 14)),
        const SizedBox(height: 20),
        for (final q in lisaSuggestedQuestions)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Material(
              color: scheme.surfaceContainerLowest,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: status.border)),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => onPick(q),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: kMinTouchTarget + 4),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(
                      children: [
                        Expanded(child: Text(q, style: text.body.copyWith(fontSize: 14.5))),
                        Icon(Icons.north_east_rounded, size: 16, color: status.mutedFg),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        const SizedBox(height: 8),
        _ThreadNote(matterId: matterId, cut: false),
      ],
    );
  }
}

class _ThreadSkeleton extends StatelessWidget {
  const _ThreadSkeleton();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading',
      liveRegion: true,
      child: const Padding(
        padding: EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Skeleton(width: 220, height: 40, radius: 18),
            SizedBox(height: 20),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Skeleton.circle(size: 24),
                SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Skeleton(height: 12),
                      SizedBox(height: 8),
                      Skeleton(height: 12),
                      SizedBox(height: 8),
                      Skeleton(width: 160, height: 12),
                    ],
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// "Jump to latest", over the bottom of the thread while scrolled away;
/// "New reply" when something arrived meanwhile.
class _JumpToLatest extends StatelessWidget {
  const _JumpToLatest({required this.away, required this.unseen, required this.onTap});

  final ValueNotifier<bool> away;
  final ValueNotifier<bool> unseen;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final scheme = Theme.of(context).colorScheme;
    return ListenableBuilder(
      listenable: Listenable.merge([away, unseen]),
      builder: (context, _) {
        final show = away.value;
        final label = unseen.value ? 'New reply' : 'Jump to latest';
        return IgnorePointer(
          ignoring: !show,
          child: AnimatedOpacity(
            opacity: show ? 1 : 0,
            duration: const Duration(milliseconds: 150),
            child: Material(
              color: scheme.inverseSurface,
              shape: const StadiumBorder(),
              elevation: 3,
              child: InkWell(
                onTap: onTap,
                customBorder: const StadiumBorder(),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.arrow_downward_rounded, size: 16, color: scheme.onInverseSurface),
                        const SizedBox(width: 6),
                        Text(label, style: text.body.weight(500).copyWith(fontSize: 14, color: scheme.onInverseSurface)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Confirms an objective Lisa suggested and gives it to her.
class _ObjectiveConfirm extends ConsumerStatefulWidget {
  const _ObjectiveConfirm({required this.matterId, required this.objective, required this.busy});

  final String matterId;
  final String objective;

  /// True while the objective is on its way; the sheet cannot be dismissed meanwhile.
  final ValueNotifier<bool> busy;

  @override
  ConsumerState<_ObjectiveConfirm> createState() => _ObjectiveConfirmState();
}

class _ObjectiveConfirmState extends ConsumerState<_ObjectiveConfirm> {
  String? _error;

  bool get _busy => widget.busy.value;

  set _busy(bool v) => widget.busy.value = v;

  Future<void> _plan() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final planId = await sendObjective(ref, widget.matterId, widget.objective);
      if (!mounted) return;
      HapticFeedback.lightImpact();
      _busy = false;
      Navigator.of(context).pop(ObjectiveSent(planId: planId, objective: widget.objective));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e is ApiError ? e.message : 'That did not work. Try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: status.paper, borderRadius: BorderRadius.circular(12), border: Border.all(color: status.border)),
          child: Text(widget.objective, style: text.body.copyWith(fontFamily: AppText.serifFamily, fontSize: 17, height: 1.35)),
        ),
        const SizedBox(height: Space.stack),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(padding: EdgeInsets.only(top: 1), child: LisaMark(size: 20)),
            const SizedBox(width: 10),
            Expanded(child: Text('Lisa drafts a plan for this objective. Nothing runs until you approve it.', style: text.meta.copyWith(fontSize: 14))),
          ],
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Semantics(liveRegion: true, child: Text(_error!, style: text.meta.copyWith(color: status.blocked, fontSize: 14))),
          ),
        const SizedBox(height: 16),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            onPressed: _busy ? null : _plan,
            child: _busy
                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary))
                : const Text('Plan it'),
          ),
        ),
        const SizedBox(height: 4),
        SizedBox(
          height: kMinTouchTarget,
          child: TextButton(onPressed: _busy ? null : () => Navigator.of(context).pop(), child: const Text('Cancel')),
        ),
      ],
    );
  }
}


/// One quiet line at the top of the Lisa tab: her state (live) and her note.
class LisaStatusLine extends ConsumerWidget {
  const LisaStatusLine({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final matter = ref.watch(matterProvider(matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final lisa = lisaStateView(matter.lisaState);
    final note = dedash(matter.lisaNote).trim();
    return Semantics(
      container: true,
      liveRegion: true,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(Space.gutter, Space.x2, Space.gutter, Space.x2),
        child: Row(
          children: [
            StatusDot(tone: lisa.tone, pulse: lisa.pulse, size: 7),
            const SizedBox(width: Space.x2),
            Text('Lisa · ${lisa.label}', style: text.body.copyWith(fontSize: 14).weight(500)),
            if (note.isNotEmpty) ...[
              const SizedBox(width: Space.x2),
              Expanded(child: Text(note, style: text.meta.copyWith(fontSize: 13.5, color: status.mutedFg), maxLines: 1, overflow: TextOverflow.ellipsis)),
            ],
          ],
        ),
      ),
    );
  }
}
