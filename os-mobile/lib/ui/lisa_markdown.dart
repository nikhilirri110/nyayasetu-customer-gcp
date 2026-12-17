import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:markdown/markdown.dart' as md;

import '../app/platform_only_screen.dart' show webLauncherProvider;
import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';
import '../core/site.dart';
import '../data/citations.dart';
import '../features/evidence/evidence_sheet.dart';
import '../features/evidence/source_viewer.dart';
import 'external_link.dart';

/// Lisa's writing (memos, matrices, chat answers) as it reads on the web
/// (`components/os/lisa-markdown.tsx`): headings, lists, tables, code, links,
/// with each `[[E:<evidenceId>]]` turned into a numbered [CitationChip] that
/// opens the evidence, and each chat `[P1]` into a chip that opens the source at
/// that passage.
///
/// Rendered with `flutter_markdown_plus`, the maintained fork of Flutter's
/// markdown package: it builds on the Dart `markdown` parser, so the two
/// citation marks are real inline syntax (they work inside bold, lists and
/// table cells), and a custom builder can return a chip that flows with the
/// text. Tables scroll sideways, code blocks too, and remote images are never
/// fetched (a document can carry a tracking address).
class LisaMarkdown extends ConsumerWidget {
  const LisaMarkdown(this.content, {super.key, this.passages = const [], this.dense = false, this.onOpenEvidence, this.onOpenPassage});

  final String content;

  /// The passages a chat answer points at with `[P1]`. A mark with no passage is left as written.
  final List<PassageRef> passages;

  /// Smaller type and quiet headings, for a summary shown inside a card.
  final bool dense;

  /// Called with the evidence id when a chip is tapped. Defaults to the evidence sheet.
  final void Function(String evidenceId)? onOpenEvidence;

  /// Called when a passage chip is tapped. Defaults to the source viewer at that passage.
  final void Function(PassageRef passage)? onOpenPassage;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final cleaned = cleanLisaMarkdown(content);
    final numbers = citationNumbers(cleaned);
    final byKey = {for (final p in passages) p.key: p};
    final site = ref.watch(siteProvider);
    final launch = ref.read(webLauncherProvider);

    void evidence(String id) => onOpenEvidence != null ? onOpenEvidence!(id) : EvidenceSheet.show(context, id);
    void passage(PassageRef p) => onOpenPassage != null
        ? onOpenPassage!(p)
        : SourceViewer.show(context, sourceId: p.source, start: p.start, end: p.end, label: p.label);

    return LayoutBuilder(
      builder: (context, box) {
        final style = lisaMarkdownStyle(context, dense: dense, tableColumns: _widestTable(cleaned), width: box.maxWidth);
        return _InChipScope(
          child: _ChipScope(
            child: MarkdownBody(
              data: cleaned,
              styleSheet: style,
              fitContent: false,
              extensionSet: md.ExtensionSet.gitHubFlavored,
              inlineSyntaxes: [_EvidenceSyntax(numbers), if (byKey.isNotEmpty) _PassageSyntax(byKey.keys)],
              builders: {
                'cite': _CiteBuilder(onTap: evidence),
                'passage': _PassageBuilder(byKey, onTap: passage),
              },
              imageBuilder: (uri, title, alt) => alt == null || alt.isEmpty ? const SizedBox.shrink() : Text(alt, style: style.p),
              onTapLink: (text, href, title) => openExternalLink(context, href, siteBase: site.baseUrl, launch: launch),
            ),
          ),
        );
      },
    );
  }
}

// ---------------------------------------------------------------- the chip

/// The small numbered mark after a sentence that opens its evidence.
///
/// It sits in the line of text, so it cannot be 44 points tall without pushing
/// the lines apart. It is drawn about 26 by 22 points, but takes taps in a 44
/// by 44 area around its centre (see [_ChipHitArea]); where two chips are close,
/// a tap goes to the nearer one.
class CitationChip extends StatelessWidget {
  const CitationChip({super.key, required this.label, required this.onTap, this.semanticLabel});

  /// The number (or letter) in the chip.
  final String label;
  final VoidCallback onTap;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final primary = Theme.of(context).colorScheme.primary;
    // The hit area is outermost: a box above it would refuse a tap outside its own bounds.
    return _ChipHitArea(
      onTap: onTap,
      delegated: context.getInheritedWidgetOfExactType<_InChipScope>() != null,
      child: Semantics(
        button: true,
        label: semanticLabel ?? 'Show the source for citation $label',
        excludeSemantics: true,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 1),
          child: Container(
            constraints: const BoxConstraints(minWidth: 22, minHeight: 20),
            padding: const EdgeInsets.symmetric(horizontal: 5),
            decoration: BoxDecoration(
              color: primary.withValues(alpha: 0.06),
              borderRadius: BorderRadius.circular(5),
              border: Border.all(color: primary.withValues(alpha: 0.28)),
            ),
            // Shrink to the number (an alignment on the box itself would fill the line), centred once the box is its minimum.
            child: Align(
              widthFactor: 1,
              heightFactor: 1,
              child: Text(label, style: text.mono.copyWith(fontSize: 11, height: 1.1, color: primary).weight(500)),
            ),
          ),
        ),
      ),
    );
  }
}

/// The smallest area a tap on a chip lands in, as everywhere in the app.
const double kMinTouchArea = 44;

/// Marks the chips below it as handled by a [_ChipScope].
class _InChipScope extends InheritedWidget {
  const _InChipScope({required super.child});

  @override
  bool updateShouldNotify(_InChipScope old) => false;
}

/// Gives every chip below it a 44 by 44 point area to be tapped in, without
/// changing the size of the chip (so the lines of text are not pushed apart).
///
/// This has to sit above the text: a paragraph answers a tap on any letter
/// itself and never asks its inline widgets, so a chip cannot claim the slack
/// around it from inside. Here the nearest chip whose area holds the tap is
/// added to the hit-test path first, which also makes it win over a link beside it.
class _ChipScope extends SingleChildRenderObjectWidget {
  const _ChipScope({super.child});

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderChipScope();
}

class _RenderChipScope extends RenderProxyBox {
  @override
  bool hitTest(BoxHitTestResult result, {required Offset position}) {
    if (!size.contains(position)) return false;
    final chip = _chipAt(position);
    if (chip != null) {
      final local = MatrixUtils.transformPoint(getTransformTo(chip), position);
      result.add(BoxHitTestEntry(chip, local));
    }
    final below = super.hitTest(result, position: position);
    return chip != null || below;
  }

  /// The chip whose centre is nearest to [position], among those with the position in their 44 point area.
  _RenderChipHitArea? _chipAt(Offset position) {
    _RenderChipHitArea? best;
    var bestDistance = double.infinity;
    void visit(RenderObject node) {
      if (node is _RenderChipHitArea && node.hasSize && node.attached) {
        final box = MatrixUtils.transformRect(node.getTransformTo(this), Offset.zero & node.size);
        final area = Rect.fromCenter(
          center: box.center,
          width: math.max(box.width, kMinTouchArea),
          height: math.max(box.height, kMinTouchArea),
        );
        if (area.contains(position)) {
          final d = (position - box.center).distanceSquared;
          if (d < bestDistance) {
            best = node;
            bestDistance = d;
          }
        }
        return;
      }
      node.visitChildren(visit);
    }

    visit(this);
    return best;
  }
}

/// A chip's tap. Inside a [_ChipScope] the scope finds it; on its own it takes
/// taps in the 44 point square itself (where the text around it allows).
class _ChipHitArea extends SingleChildRenderObjectWidget {
  const _ChipHitArea({required this.onTap, required this.delegated, super.child});

  final VoidCallback onTap;

  /// A [_ChipScope] above does the hit testing.
  final bool delegated;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderChipHitArea(onTap, delegated);

  @override
  void updateRenderObject(BuildContext context, _RenderChipHitArea renderObject) {
    renderObject
      ..onTap = onTap
      ..delegated = delegated;
  }
}

class _RenderChipHitArea extends RenderProxyBox {
  _RenderChipHitArea(this.onTap, this.delegated);

  VoidCallback onTap;
  bool delegated;
  late final TapGestureRecognizer _tap = TapGestureRecognizer(debugOwner: this)..onTap = () => onTap();

  @override
  void dispose() {
    _tap.dispose();
    super.dispose();
  }

  @override
  bool hitTest(BoxHitTestResult result, {required Offset position}) {
    if (delegated) return false;
    final area = Rect.fromCenter(
      center: size.center(Offset.zero),
      width: math.max(size.width, kMinTouchArea),
      height: math.max(size.height, kMinTouchArea),
    );
    if (!area.contains(position)) return false;
    result.add(BoxHitTestEntry(this, position));
    return true;
  }

  @override
  void handleEvent(PointerEvent event, BoxHitTestEntry entry) {
    if (event is PointerDownEvent) _tap.addPointer(event);
  }
}

// ---------------------------------------------------------------- syntax

/// `[[E:id]]`. The id is lowercase letters and digits only, as on the web.
class _EvidenceSyntax extends md.InlineSyntax {
  _EvidenceSyntax(this.numbers) : super(r'\[\[E:([a-z0-9]+)\]\]');

  final Map<String, int> numbers;

  @override
  bool onMatch(md.InlineParser parser, Match match) {
    final id = match[1]!;
    parser.addNode(
      md.Element.text('cite', id)
        ..attributes['id'] = id
        ..attributes['n'] = '${numbers[id] ?? 1}',
    );
    return true;
  }
}

/// `[P1]` for a passage the message carries; any other `[P2]` is plain text.
/// The pattern names only the keys that exist: the markdown parser loops forever
/// if a syntax claims a match and then declines it.
class _PassageSyntax extends md.InlineSyntax {
  _PassageSyntax(Iterable<String> keys) : super('\\[(${keys.map(RegExp.escape).join('|')})\\]');

  @override
  bool onMatch(md.InlineParser parser, Match match) {
    final key = match[1]!;
    parser.addNode(md.Element.text('passage', key)..attributes['key'] = key);
    return true;
  }
}

/// A widget that is a piece of a line of text. The markdown builder merges a
/// `Text` into the paragraph around it, so a chip returned this way flows with
/// the words; any other widget would split the paragraph.
Widget _inline(Widget child) => Text.rich(WidgetSpan(alignment: PlaceholderAlignment.middle, child: child));

class _CiteBuilder extends MarkdownElementBuilder {
  _CiteBuilder({required this.onTap});

  final void Function(String id) onTap;

  @override
  Widget? visitElementAfterWithContext(BuildContext context, md.Element element, TextStyle? preferredStyle, TextStyle? parentStyle) {
    final id = element.attributes['id'] ?? '';
    final n = element.attributes['n'] ?? '1';
    return _inline(CitationChip(label: n, onTap: () => onTap(id)));
  }
}

class _PassageBuilder extends MarkdownElementBuilder {
  _PassageBuilder(this.passages, {required this.onTap});

  final Map<String, PassageRef> passages;
  final void Function(PassageRef p) onTap;

  @override
  Widget? visitElementAfterWithContext(BuildContext context, md.Element element, TextStyle? preferredStyle, TextStyle? parentStyle) {
    final p = passages[element.attributes['key']];
    if (p == null) return null;
    return _inline(
      CitationChip(
        label: p.key.substring(1),
        semanticLabel: p.label.isEmpty ? 'Show passage ${p.key.substring(1)} in the document' : 'Show ${p.label} in the document',
        onTap: () => onTap(p),
      ),
    );
  }
}

// ---------------------------------------------------------------- tables

final RegExp _separatorRow = RegExp(r'^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$|^\s*\|\s*:?-{1,}:?\s*\|\s*$');

/// The most columns in any table of [markdown], found from the `|---|---|` rows.
int _widestTable(String markdown) {
  var widest = 0;
  for (final line in markdown.split('\n')) {
    if (!line.contains('-') || !line.contains('|') || !_separatorRow.hasMatch(line)) continue;
    final cells = line.trim().replaceAll(RegExp(r'^\||\|$'), '').split('|').length;
    if (cells > widest) widest = cells;
  }
  return widest;
}

// ---------------------------------------------------------------- style

/// Lisa's writing in the app's type and colours: the web's `prose-os` on a phone.
MarkdownStyleSheet lisaMarkdownStyle(BuildContext context, {bool dense = false, int tableColumns = 0, double width = 360}) {
  final text = AppText.of(context);
  final status = StatusColors.of(context);
  final scheme = Theme.of(context).colorScheme;
  final base = text.body.copyWith(fontSize: dense ? 14 : 15, height: 1.5);
  final gap = dense ? 8.0 : 10.0;
  final heading = text.body
      .copyWith(fontSize: dense ? 12.5 : 16, height: 1.3, color: dense ? status.mutedFg : scheme.onSurface)
      .weight(600);
  // Tables scroll sideways. Every column is one width, wide enough to read a
  // sentence in; a table that fits is shared out across the screen.
  final fair = tableColumns <= 0 ? 160.0 : (width - 2) / tableColumns;
  final column = fair.clamp(132.0, 240.0);
  return MarkdownStyleSheet(
    p: base,
    pPadding: EdgeInsets.only(bottom: gap),
    a: base.copyWith(color: scheme.primary, decoration: TextDecoration.underline, decorationColor: scheme.primary.withValues(alpha: 0.5)),
    h1: text.title.copyWith(fontSize: dense ? 20 : 24, height: 1.25),
    h1Padding: EdgeInsets.only(top: gap, bottom: gap),
    h2: heading,
    h2Padding: EdgeInsets.only(top: dense ? 6 : 14, bottom: 4),
    h3: base.weight(600),
    h3Padding: const EdgeInsets.only(top: 10, bottom: 2),
    h4: base.weight(600),
    h4Padding: const EdgeInsets.only(top: 8, bottom: 2),
    h5: base.weight(600),
    h6: base.weight(600).copyWith(color: status.mutedFg),
    strong: base.weight(600),
    em: base.copyWith(fontStyle: FontStyle.italic, color: status.mutedFg),
    del: base.copyWith(decoration: TextDecoration.lineThrough, color: status.mutedFg),
    code: text.mono.copyWith(fontSize: (base.fontSize ?? 15) * 0.88, backgroundColor: status.muted),
    codeblockPadding: const EdgeInsets.all(12),
    codeblockDecoration: BoxDecoration(color: status.muted, borderRadius: BorderRadius.circular(8)),
    blockquote: text.title.copyWith(fontSize: dense ? 15 : 16.5, height: 1.4, color: status.mutedFg),
    blockquotePadding: const EdgeInsets.only(left: 14, top: 2, bottom: 2),
    blockquoteDecoration: BoxDecoration(
      border: Border(left: BorderSide(color: status.border, width: 2)),
    ),
    listBullet: base.copyWith(color: status.mutedFg),
    listIndent: 20,
    listBulletPadding: const EdgeInsets.only(right: 6),
    blockSpacing: gap,
    horizontalRuleDecoration: BoxDecoration(
      border: Border(top: BorderSide(color: status.border)),
    ),
    tableHead: base.copyWith(fontSize: (base.fontSize ?? 15) - 1).weight(600),
    tableBody: base.copyWith(fontSize: (base.fontSize ?? 15) - 1, height: 1.4),
    tableHeadAlign: TextAlign.left,
    tableColumnWidth: FixedColumnWidth(column),
    tableCellsPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
    tableCellsDecoration: BoxDecoration(color: scheme.surfaceContainerLowest),
    tableBorder: TableBorder.all(color: status.border, borderRadius: BorderRadius.circular(8)),
    tableVerticalAlignment: TableCellVerticalAlignment.top,
    tablePadding: EdgeInsets.only(bottom: gap),
    tableScrollbarThumbVisibility: false,
    textScaler: MediaQuery.textScalerOf(context),
  );
}
