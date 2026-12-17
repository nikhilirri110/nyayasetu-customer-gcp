import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/spacing.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import 'conversation_data.dart';

/// The questions as the sheet shows them: what the record holds and what Lisa
/// just suggested, with the advocate's own marks (asked, dismissed) on top so
/// a slow server never brings a dismissed card back.
class SuggestionBook {
  SuggestionBook([List<ConversationSuggestion> stored = const []]) {
    merge(stored);
  }

  final _order = <String>[];
  final _byId = <String, ConversationSuggestion>{};
  final _marks = <String, SuggestionState>{};

  /// Adds [items] (new ones at the end, known ones updated in place).
  void merge(List<ConversationSuggestion> items) {
    for (final s in items) {
      if (!_byId.containsKey(s.id)) _order.add(s.id);
      final known = _byId[s.id];
      // A fresh suggestion comes back as open; the stored state of a known one wins.
      _byId[s.id] = known != null && s.state == SuggestionState.open ? s.withState(known.state) : s;
    }
  }

  /// The advocate marked [id].
  void mark(String id, SuggestionState state) => _marks[id] = state;

  /// Undo [mark] (the server did not take it).
  void unmark(String id) => _marks.remove(id);

  SuggestionState stateOf(String id) => _marks[id] ?? _byId[id]?.state ?? SuggestionState.open;

  /// The cards to show, in the order they first came.
  List<ConversationSuggestion> get open => [
    for (final id in _order)
      if (stateOf(id) == SuggestionState.open) _byId[id]!,
  ];
}

/// The server has no `/suggest` (an older one): the bar stays out of the way.
final suggestUnsupportedProvider = NotifierProvider<_Unsupported, bool>(_Unsupported.new);

class _Unsupported extends Notifier<bool> {
  @override
  bool build() => false;

  void set() => state = true;
}

/// The frosted bar at the foot of a conversation: "What did I miss?".
class WhatDidIMissBar extends StatelessWidget {
  const WhatDidIMissBar({super.key, required this.onTap, this.bottomInset = 0});

  final VoidCallback onTap;

  /// Room under the button (the home indicator), when nothing else is below.
  final double bottomInset;

  /// The bar's height without [bottomInset], for the list to leave room.
  static const height = 64.0;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final dark = scheme.brightness == Brightness.dark;
    // A floating capsule over the conversation, opaque: a translucent one let
    // the transcript show through its label (the owner's "glass makes text
    // lighter"). Full contrast in light and dark.
    return Padding(
      key: const Key('miss-bar'),
      padding: EdgeInsets.fromLTRB(Space.gutter, Space.x2, Space.gutter, Space.x2 + bottomInset),
      child: Center(
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: dark ? scheme.surfaceContainerHighest : scheme.surfaceContainerLowest,
            borderRadius: BorderRadius.circular(kDecisionButtonHeight / 2),
            border: Border.all(color: status.border, width: 0.5),
            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: dark ? 0.45 : 0.12), blurRadius: 16, offset: const Offset(0, 4))],
          ),
          child: TextButton.icon(
            key: const Key('what-did-i-miss'),
            onPressed: onTap,
            icon: const Icon(Icons.help_outline_rounded, size: 20),
            label: Text('What did I miss?', style: text.body.copyWith(fontSize: 15).weight(600)),
            style: TextButton.styleFrom(
              minimumSize: const Size(200, kDecisionButtonHeight),
              padding: const EdgeInsets.symmetric(horizontal: Space.x5),
              shape: const StadiumBorder(),
              foregroundColor: scheme.onSurface,
            ),
          ),
        ),
      ),
    );
  }
}

/// Opens the questions the advocate may have missed. Drag down to close.
Future<void> showSuggestions(BuildContext context, String conversationId, {List<ConversationSuggestion> stored = const []}) {
  HapticFeedback.selectionClick();
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) => DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.62,
      minChildSize: 0.3,
      maxChildSize: 0.94,
      builder: (context, scroll) => SuggestionsSheet(conversationId: conversationId, stored: stored, scroll: scroll),
    ),
  );
}

/// "Questions you may have missed": a card for each, swipe one away to
/// dismiss it, Asked when it was asked; pull down to ask Lisa again.
class SuggestionsSheet extends ConsumerStatefulWidget {
  const SuggestionsSheet({super.key, required this.conversationId, this.stored = const [], this.scroll});

  final String conversationId;

  /// What the record already holds, shown at once.
  final List<ConversationSuggestion> stored;
  final ScrollController? scroll;

  @override
  ConsumerState<SuggestionsSheet> createState() => _SuggestionsSheetState();
}

class _SuggestionsSheetState extends ConsumerState<SuggestionsSheet> {
  late final SuggestionBook _book = SuggestionBook(widget.stored);
  var _loading = false;
  String? _problem;

  @override
  void initState() {
    super.initState();
    unawaited(_ask());
  }

  Future<void> _ask() async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _problem = null;
    });
    try {
      final fresh = await ref.read(conversationApiProvider).suggest(widget.conversationId);
      if (!mounted) return;
      setState(() => _book.merge(fresh));
    } catch (e) {
      if (!mounted) return;
      if (e is ApiError && e.isNotFound) {
        // An older server: quietly nothing (and the bar goes).
        ref.read(suggestUnsupportedProvider.notifier).set();
      } else {
        setState(() => _problem = 'Lisa could not look just now. Pull down to try again.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _mark(ConversationSuggestion s, SuggestionState state) async {
    HapticFeedback.selectionClick();
    setState(() => _book.mark(s.id, state));
    try {
      await ref.read(conversationApiProvider).markSuggestion(widget.conversationId, s.id, state);
    } catch (e) {
      // An older server keeps no marks: the card stays gone for this sheet.
      if (e is ApiError && e.isNotFound) return;
      if (mounted) setState(() => _book.unmark(s.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final open = _book.open;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: Semantics(header: true, child: Text('Questions you may have missed', style: text.title)),
        ),
        SizedBox(height: 2, child: _loading ? const LinearProgressIndicator(minHeight: 2) : null),
        Expanded(
          child: RefreshIndicator.adaptive(
            onRefresh: _ask,
            child: ListView(
              controller: widget.scroll,
              physics: const AlwaysScrollableScrollPhysics(),
              padding: EdgeInsets.fromLTRB(16, 8, 16, 24 + MediaQuery.paddingOf(context).bottom),
              children: [
                if (_problem != null)
                  Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(_problem!, style: text.meta.copyWith(fontSize: 13))),
                if (open.isEmpty && !_loading)
                  Padding(
                    padding: const EdgeInsets.only(top: 16),
                    child: Text('Nothing obvious is missing yet.', key: const Key('suggestions-empty'), style: text.meta),
                  ),
                for (final s in open) _SuggestionCard(suggestion: s, onDismiss: () => _mark(s, SuggestionState.dismissed), onAsked: () => _mark(s, SuggestionState.asked)),
                if (open.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text('Swipe a question away if it does not matter.', style: text.meta.copyWith(fontSize: 12.5)),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _SuggestionCard extends StatelessWidget {
  const _SuggestionCard({required this.suggestion, required this.onDismiss, required this.onAsked});

  final ConversationSuggestion suggestion;
  final VoidCallback onDismiss;
  final VoidCallback onAsked;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Dismissible(
        key: ValueKey('suggestion-${suggestion.id}'),
        onDismissed: (_) => onDismiss(),
        background: const SizedBox.shrink(),
        child: Container(
          decoration: BoxDecoration(
            color: scheme.surfaceContainerLowest,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: status.border),
          ),
          padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: Text(dedash(suggestion.question), style: text.body.copyWith(fontSize: 15.5, height: 1.35).weight(500)),
              ),
              if (suggestion.why.trim().isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4, right: 8),
                  child: Text(dedash(suggestion.why), style: text.meta.copyWith(fontSize: 13, height: 1.35)),
                ),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  key: Key('suggestion-asked-${suggestion.id}'),
                  style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                  onPressed: onAsked,
                  icon: const Icon(Icons.check_rounded, size: 18),
                  label: const Text('Asked'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
