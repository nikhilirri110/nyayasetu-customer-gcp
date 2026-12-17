import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:scrollable_positioned_list/scrollable_positioned_list.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/files/opener.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart' show SourceStatus;
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import 'evidence_data.dart';

// ---------------------------------------------------------------------------
// The document's text as lines, so only the lines on screen are ever built.
// ---------------------------------------------------------------------------

/// One paragraph-sized piece of a document's text: `text.substring(start, end)`.
/// A [gap] is a run of blank lines, shown as a little space.
class TextChunk {
  const TextChunk(this.start, this.end, {this.gap = false});

  final int start;
  final int end;
  final bool gap;

  @override
  String toString() => 'TextChunk($start, $end${gap ? ', gap' : ''})';
}

/// Cuts [text] into lines (a very long line is cut at a space near [maxChunk]
/// characters). The chunks follow the text in order and never overlap, so a
/// character offset belongs to at most one of them (blank lines before the
/// first words belong to none). Every chunk is built on its
/// own: a contract of a million characters is a list, not one giant `Text`.
List<TextChunk> chunkText(String text, {int maxChunk = 1200}) {
  final out = <TextChunk>[];
  var i = 0;
  final n = text.length;
  while (i < n) {
    var nl = text.indexOf('\n', i);
    if (nl < 0) nl = n;
    var end = nl;
    if (end > i && text.codeUnitAt(end - 1) == 0x0D) end--;
    if (text.substring(i, end).trim().isEmpty) {
      // Blank lines run together into one gap.
      var j = nl + 1;
      while (j < n) {
        var e = text.indexOf('\n', j);
        if (e < 0) e = n;
        if (text.substring(j, e).trim().isNotEmpty) break;
        j = e + 1;
      }
      if (out.isNotEmpty) out.add(TextChunk(i, j > n ? n : j, gap: true));
      i = j;
      continue;
    }
    var from = i;
    while (end - from > maxChunk) {
      // Cut at the last space in the window, if there is one past a third of it.
      var cut = text.lastIndexOf(' ', from + maxChunk);
      if (cut <= from + maxChunk ~/ 3) cut = from + maxChunk;
      out.add(TextChunk(from, cut));
      from = cut;
      while (from < end && text.codeUnitAt(from) == 0x20) {
        from++;
      }
    }
    out.add(TextChunk(from, end));
    i = nl + 1;
  }
  return out;
}

/// The first chunk that holds any of [start, end), or -1.
int chunkAt(List<TextChunk> chunks, int start, int end) {
  for (var i = 0; i < chunks.length; i++) {
    final c = chunks[i];
    if (!c.gap && c.end > start && c.start < end) return i;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------

/// A document's text, opened at a passage with the passage highlighted. The
/// web's `SourceExcerpt`, as a reading screen: the whole document scrolls, only
/// what is on screen is built, and the cited words are marked in place.
///
/// [start] and [end] are character offsets into the document's text (both
/// negative, or equal, when the passage could not be placed: the document
/// opens at the top). [tone] colours the highlight: green when the quote was
/// verified word for word, amber when it was not.
class SourceViewer extends ConsumerStatefulWidget {
  const SourceViewer({
    super.key,
    required this.sourceId,
    this.start = -1,
    this.end = -1,
    this.label = '',
    this.status = '',
    this.tone = Tone.primary,
  });

  final String sourceId;
  final int start;
  final int end;

  /// Where in the document, for example `§11.2(a)`.
  final String label;

  /// One line on how the quote was checked.
  final String status;
  final Tone tone;

  /// Opens the viewer over everything, tab bar included.
  static Future<void> show(
    BuildContext context, {
    required String sourceId,
    int start = -1,
    int end = -1,
    String label = '',
    String status = '',
    Tone tone = Tone.primary,
  }) {
    // The screen reads the same providers as the place it was opened from.
    final scope = ProviderScope.containerOf(context);
    return Navigator.of(context, rootNavigator: true).push(
      MaterialPageRoute<void>(
        builder: (_) => UncontrolledProviderScope(
          container: scope,
          child: SourceViewer(sourceId: sourceId, start: start, end: end, label: label, status: status, tone: tone),
        ),
      ),
    );
  }

  @override
  ConsumerState<SourceViewer> createState() => _SourceViewerState();
}

class _SourceViewerState extends ConsumerState<SourceViewer> {
  var _opening = false;

  Future<void> _openOriginal() async {
    if (_opening) return;
    setState(() => _opening = true);
    try {
      final outcome = await ref.read(fileOpenerProvider).openSource(widget.sourceId);
      if (!mounted) return;
      switch (outcome) {
        case OpenOutcome.opened:
          break;
        case OpenOutcome.noFile:
          AppToast.show(context, 'This document has no original file. The text is all there is.');
        case OpenOutcome.noApp:
          AppToast.show(context, 'Nothing on this phone can open that kind of file.', tone: ToastTone.error);
      }
    } on ApiError catch (e) {
      if (mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    } catch (_) {
      if (mounted) AppToast.show(context, 'Could not open the original file.', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final source = ref.watch(sourceRecordProvider(widget.sourceId)).value;
    final name = dedash(source?.displayName ?? '').trim();
    final body = ref.watch(sourceTextProvider(widget.sourceId));
    final hasFile = source != null && source.file.isNotEmpty;
    return Scaffold(
      appBar: AppBar(
        centerTitle: Theme.of(context).platform == TargetPlatform.iOS,
        title: Text(
          name.isEmpty ? 'Document' : name,
          style: text.title.copyWith(fontSize: 17),
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          if (hasFile)
            _opening
                ? const SizedBox(
                    width: kMinTouchTarget,
                    height: kMinTouchTarget,
                    child: Center(child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))),
                  )
                : TextButton(
                    onPressed: _openOriginal,
                    style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                    child: const Text('Open original'),
                  ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const ConnectivityBanner(),
            Expanded(
              child: body.when(
                loading: () => const _ReaderSkeleton(),
                error: (e, _) => ErrorState(
                  title: e is ApiError && e.isForbidden ? "You don't have access to this" : 'Could not load the document',
                  message: e is ApiError ? e.message : null,
                  onRetry: () => ref.invalidate(sourceTextProvider(widget.sourceId)),
                ),
                data: (doc) => doc == null || doc.text.trim().isEmpty
                    ? EmptyState(
                        icon: Icons.description_outlined,
                        title: 'No text to show yet',
                        body: source == null || source.status == SourceStatus.failed
                            ? 'This document could not be read, so its text cannot be shown.'
                            : 'This document is not indexed yet, so its text cannot be shown. Check back shortly.',
                        action: hasFile ? OutlinedButton(onPressed: _openOriginal, child: const Text('Open original')) : null,
                      )
                    : _Reader(
                        text: doc.text,
                        start: widget.start,
                        end: widget.end,
                        label: widget.label,
                        status: widget.status,
                        tone: widget.tone,
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ReaderSkeleton extends StatelessWidget {
  const _ReaderSkeleton();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading the document',
      liveRegion: true,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final w in const [1.0, 0.96, 0.9, 1.0, 0.7, 0.0, 1.0, 0.94, 0.98, 0.6])
              w == 0
                  ? const SizedBox(height: 18)
                  : Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: FractionallySizedBox(widthFactor: w, child: const Skeleton(height: 11)),
                    ),
          ],
        ),
      ),
    );
  }
}

class _Reader extends StatefulWidget {
  const _Reader({
    required this.text,
    required this.start,
    required this.end,
    required this.label,
    required this.status,
    required this.tone,
  });

  final String text;
  final int start;
  final int end;
  final String label;
  final String status;
  final Tone tone;

  @override
  State<_Reader> createState() => _ReaderState();
}

class _ReaderState extends State<_Reader> {
  late List<TextChunk> _chunks;
  late int _from;
  late int _to;
  late int _target;
  final _scroll = ItemScrollController();
  final _positions = ItemPositionsListener.create();
  var _targetVisible = true;

  bool get _hasPassage => _target >= 0;

  @override
  void initState() {
    super.initState();
    _prepare();
    _positions.itemPositions.addListener(_watchTarget);
  }

  @override
  void didUpdateWidget(_Reader old) {
    super.didUpdateWidget(old);
    if (old.text != widget.text || old.start != widget.start || old.end != widget.end) _prepare();
  }

  @override
  void dispose() {
    _positions.itemPositions.removeListener(_watchTarget);
    super.dispose();
  }

  void _prepare() {
    final len = widget.text.length;
    final placed = widget.start >= 0 && widget.end > widget.start && widget.start < len;
    _from = placed ? widget.start : -1;
    _to = placed ? widget.end.clamp(0, len) : -1;
    _chunks = chunkText(widget.text);
    _target = placed ? chunkAt(_chunks, _from, _to) : -1;
    _targetVisible = true;
  }

  void _watchTarget() {
    if (!_hasPassage) return;
    final shown = _positions.itemPositions.value.any((p) => p.index == _target && p.itemTrailingEdge > 0 && p.itemLeadingEdge < 1);
    if (shown != _targetVisible && mounted) setState(() => _targetVisible = shown);
  }

  void _goToPassage() {
    final calm = MediaQuery.disableAnimationsOf(context);
    _scroll.scrollTo(
      index: _target,
      alignment: 0.2,
      duration: calm ? Duration.zero : const Duration(milliseconds: 320),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final mark = ToneColors.of(context, widget.tone);
    final reading = text.title.copyWith(fontSize: 15.5, height: 1.65, color: text.body.color?.withValues(alpha: 0.88));
    final bottom = MediaQuery.paddingOf(context).bottom;
    final marked = reading.copyWith(
      backgroundColor: mark.background,
      color: text.body.color,
      decoration: TextDecoration.underline,
      decorationColor: mark.solid.withValues(alpha: 0.6),
      decorationThickness: 1.4,
    );
    final span = _to - _from;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.label.isNotEmpty || widget.status.isNotEmpty)
          Container(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: status.border)),
            ),
            child: Wrap(
              spacing: 10,
              runSpacing: 2,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (widget.label.isNotEmpty)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                    decoration: BoxDecoration(color: status.muted, borderRadius: BorderRadius.circular(4)),
                    child: Text(dedash(widget.label), style: text.mono.copyWith(fontSize: 12)),
                  ),
                if (widget.status.isNotEmpty) Text(widget.status, style: text.meta.copyWith(fontSize: 13).weight(500)),
              ],
            ),
          ),
        Expanded(
          // Selectable, so a lawyer can copy a clause (selection runs across the lines on screen).
          child: SelectionArea(
            child: Semantics(
              label: 'Document text',
              child: ScrollablePositionedList.builder(
                itemCount: _chunks.length,
                itemScrollController: _scroll,
                itemPositionsListener: _positions,
                initialScrollIndex: _hasPassage ? _target : 0,
                initialAlignment: _hasPassage ? 0.2 : 0,
                padding: EdgeInsets.fromLTRB(20, 16, 20, 24 + bottom),
                itemBuilder: (context, i) {
                  final c = _chunks[i];
                  if (c.gap) return const SizedBox(height: Space.x3);
                  final overlaps = _hasPassage && c.end > _from && c.start < _to;
                  final piece = widget.text;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: overlaps
                        ? Text.rich(
                            TextSpan(
                              style: reading,
                              children: [
                                if (_from > c.start) TextSpan(text: piece.substring(c.start, _from.clamp(c.start, c.end))),
                                TextSpan(text: piece.substring(_from.clamp(c.start, c.end), _to.clamp(c.start, c.end)), style: marked),
                                if (_to < c.end) TextSpan(text: piece.substring(_to.clamp(c.start, c.end), c.end)),
                              ],
                            ),
                          )
                        : Text(piece.substring(c.start, c.end), style: reading),
                  );
                },
              ),
            ),
          ),
        ),
        if (_hasPassage)
          Container(
            padding: const EdgeInsets.fromLTRB(20, 4, 12, 4),
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.surfaceContainerLowest,
              border: Border(top: BorderSide(color: status.border)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text('${_count(span)} highlighted', style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
                ),
                if (!_targetVisible)
                  TextButton(
                    onPressed: _goToPassage,
                    style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                    child: const Text('Go to passage'),
                  ),
              ],
            ),
          ),
      ],
    );
  }

  String _count(int n) => '${_group(n)} ${n == 1 ? 'character' : 'characters'}';

  static String _group(int n) => n.toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (m) => ',');
}
