import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../app/theme/spacing.dart';

import '../app/theme/theme.dart';
import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';
import '../core/ui/adaptive/adaptive.dart';
import 'motion.dart';
import 'sheet.dart';

/// One tab. [id] is what [SegmentedTabs.onSelect] reports.
@immutable
class TabSpec {
  const TabSpec({required this.id, required this.label, this.count});

  final String id;
  final String label;

  /// Optional number shown after the label (open approvals and the like).
  final int? count;
}

/// A row of tabs in the web's segmented style. Shows the first [visible] tabs
/// and puts the rest behind "More", which opens a sheet. The visible tabs scroll
/// sideways if they do not fit; the selected one is scrolled into view, and a
/// soft fade on the clipped edge shows there is more. "More" stays pinned.
class SegmentedTabs extends StatefulWidget {
  const SegmentedTabs({
    super.key,
    required this.tabs,
    this.visible = 4,
    required this.current,
    required this.onSelect,
    this.dense = false,
  });

  final List<TabSpec> tabs;
  final int visible;
  final String current;
  final ValueChanged<String> onSelect;

  /// Tighter segments and smaller counts, for a row that must fit four tabs
  /// with counts beside "More" on a 390pt phone (the matter screen).
  final bool dense;

  @override
  State<SegmentedTabs> createState() => _SegmentedTabsState();
}

class _SegmentedTabsState extends State<SegmentedTabs> {
  static const double _fadeWidth = 20;

  final _controller = ScrollController();
  final _selectedKey = GlobalKey();
  // Keeps the scroll position when the fade wraps or unwraps the scroll view.
  final _scrollKey = GlobalKey();
  bool _fadeStart = false;
  bool _fadeEnd = false;

  @override
  void initState() {
    super.initState();
    _revealSelected(animate: false);
  }

  @override
  void didUpdateWidget(SegmentedTabs old) {
    super.didUpdateWidget(old);
    if (old.current != widget.current) _revealSelected(animate: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  /// Scrolls the row (and only the row) so the selected tab sits in the middle.
  /// `Scrollable.ensureVisible` would also scroll every scrollable above this
  /// widget, so a page that embeds the tabs would jump when a tab is chosen.
  void _revealSelected({required bool animate}) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final target = _selectedKey.currentContext?.findRenderObject();
      final row = _scrollKey.currentContext?.findRenderObject();
      if (!mounted || !_controller.hasClients) return;
      if (target is! RenderBox || row is! RenderBox || !target.attached || !row.attached) return;
      final position = _controller.position;
      final left = target.localToGlobal(Offset.zero, ancestor: row).dx;
      final centred = position.pixels + left + target.size.width / 2 - position.viewportDimension / 2;
      final to = centred.clamp(position.minScrollExtent, position.maxScrollExtent);
      if (to == position.pixels) return;
      if (animate && !reduceMotion(context)) {
        _controller.animateTo(to, duration: const Duration(milliseconds: 200), curve: Curves.easeOut);
      } else {
        _controller.jumpTo(to);
      }
    });
  }

  bool _onScroll(ScrollMetrics m) {
    final start = m.pixels > 1;
    final end = m.pixels < m.maxScrollExtent - 1;
    if (start != _fadeStart || end != _fadeEnd) {
      setState(() {
        _fadeStart = start;
        _fadeEnd = end;
      });
    }
    return false;
  }

  Widget _fade(Widget child) {
    if (!_fadeStart && !_fadeEnd) return child;
    return ShaderMask(
      key: const ValueKey('tabs-edge-fade'),
      blendMode: BlendMode.dstIn,
      shaderCallback: (rect) {
        final edge = (_fadeWidth / rect.width).clamp(0.0, 0.5);
        return LinearGradient(
          stops: [0, edge, 1 - edge, 1],
          colors: [
            _fadeStart ? Colors.transparent : Colors.black,
            Colors.black,
            Colors.black,
            _fadeEnd ? Colors.transparent : Colors.black,
          ],
        ).createShader(rect);
      },
      child: child,
    );
  }

  /// Re-reads the scroll position after layout, so the fade also follows changes
  /// that scroll notifications do not report (tabs added or removed, text size).
  void _syncFadeAfterLayout() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _controller.hasClients) _onScroll(_controller.position);
    });
  }

  @override
  Widget build(BuildContext context) {
    _syncFadeAfterLayout();
    final shown = widget.tabs.take(widget.visible).toList();
    final overflow = widget.tabs.skip(widget.visible).toList();
    final inOverflow = overflow.any((t) => t.id == widget.current);
    final status = StatusColors.of(context);
    return SizedBox(
      height: kMinTouchTarget + 8,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: Space.gutter),
        // A capsule track (iOS 26 segmented control shape) on every platform,
        // the full width between the gutters.
        child: Center(
          child: SizedBox(
            width: double.infinity,
            // A tinted capsule, opaque on every platform: shader glass here
            // made the unselected labels lighter than the page's text.
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.06),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Padding(
                padding: const EdgeInsets.all(2),
                // The visible tabs scroll sideways if they do not fit; "More" stays
                // pinned at the end so it is always reachable.
                child: Row(
                  children: [
                    Expanded(
                      child: NotificationListener<ScrollMetricsNotification>(
                        onNotification: (n) => _onScroll(n.metrics),
                        child: NotificationListener<ScrollNotification>(
                          onNotification: (n) => _onScroll(n.metrics),
                          // Equal segments that fill the track when they fit (each at
                          // least its share); wider than the track, they scroll, and
                          // the selected one is kept in view.
                          child: _fade(
                            LayoutBuilder(
                              builder: (context, box) => SingleChildScrollView(
                                key: _scrollKey,
                                controller: _controller,
                                scrollDirection: Axis.horizontal,
                                child: ConstrainedBox(
                                  constraints: BoxConstraints(minWidth: box.maxWidth),
                                  child: Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      for (final (i, w) in _widths(context, shown, box.maxWidth).indexed)
                                        _Segment(
                                          key: shown[i].id == widget.current ? _selectedKey : null,
                                          label: shown[i].label,
                                          count: shown[i].count,
                                          selected: shown[i].id == widget.current,
                                          dense: widget.dense,
                                          minWidth: w,
                                          onTap: () => widget.onSelect(shown[i].id),
                                        ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    if (overflow.isNotEmpty)
                      Builder(
                        builder: (more) => _Segment(
                          label: 'More',
                          selected: inOverflow,
                          dense: widget.dense,
                          trailing: Icon(Icons.expand_more_rounded, size: widget.dense ? 14 : 16, color: status.mutedFg),
                          onTap: () => _openMore(more, overflow),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  /// How wide each segment is: equal shares of [available] when every label
  /// fits its share; otherwise each its own width plus an equal part of what
  /// is left; wider than [available] in all, each its own width (the row
  /// scrolls). Each is measured in the weight it is drawn in.
  List<double> _widths(BuildContext context, List<TabSpec> tabs, double available) {
    if (tabs.isEmpty) return const [];
    final text = AppText.of(context);
    final scaler = MediaQuery.textScalerOf(context);
    final pad = widget.dense ? 6.0 : 12.0;
    double measure(String s, double size, bool selected) {
      final p = TextPainter(text: TextSpan(text: s, style: text.meta.copyWith(fontSize: size).weight(selected ? 500 : 400)), textDirection: TextDirection.ltr, textScaler: scaler, maxLines: 1)
        ..layout();
      final w = p.width;
      p.dispose();
      return w;
    }

    final natural = [
      for (final t in tabs)
        math.max(
          kMinTouchTarget,
          measure(t.label, 13.5, t.id == widget.current) +
              (t.count == null ? 0 : (widget.dense ? 4 : 6) + measure('${t.count}', widget.dense ? 12 : 13.5, t.id == widget.current)) +
              2 * pad +
              2,
        ),
    ];
    final sum = natural.fold<double>(0, (a, b) => a + b);
    final room = available - 0.5;
    if (sum > room) return natural;
    final share = room / tabs.length;
    if (natural.every((w) => w <= share)) return [for (final _ in tabs) share];
    final extra = (room - sum) / tabs.length;
    return [for (final w in natural) w + extra];
  }

  /// The tabs behind "More": a native menu on iOS (counts as a second line,
  /// a checkmark on the current tab), a sheet elsewhere.
  Future<void> _openMore(BuildContext anchor, List<TabSpec> overflow) async {
    final picked = await showAdaptiveMenu(
      anchor,
      actions: [
        for (final tab in overflow)
          SheetAction(tab.id, Icons.tab_rounded, tab.label, checked: tab.id == widget.current, subtitle: tab.count == null ? null : '${tab.count}'),
      ],
      fallback: () => AppSheet.show<String>(
        anchor,
        title: 'More',
        child: Column(
          children: [
            for (final tab in overflow) _MoreRow(tab: tab, selected: tab.id == widget.current),
          ],
        ),
      ),
    );
    if (picked != null) widget.onSelect(picked);
  }
}

class _Segment extends StatelessWidget {
  const _Segment({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.count,
    this.trailing,
    this.dense = false,
    this.minWidth = kMinTouchTarget,
  });

  final String label;
  final bool selected;
  final bool dense;

  /// At least this wide: the segment's share of the track.
  final double minWidth;
  final VoidCallback onTap;
  final int? count;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final style = text.meta
        .copyWith(color: selected ? scheme.onSurface : status.mutedFg, fontSize: 13.5)
        .weight(selected ? 500 : 400);
    // iOS: a lifted thumb with a soft shadow, no outline. Elsewhere the
    // outlined segment Material uses.
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      button: true,
      selected: selected,
      label: count == null ? label : '$label, $count',
      onTap: onTap,
      excludeSemantics: true,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: ConstrainedBox(
          constraints: BoxConstraints(
            minHeight: kMinTouchTarget - 4,
            minWidth: minWidth,
          ),
          child: AnimatedContainer(
            duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 180),
            curve: Curves.easeOut,
            alignment: Alignment.center,
            padding: EdgeInsets.symmetric(horizontal: dense ? 6 : 12),
            margin: const EdgeInsets.symmetric(vertical: 2),
            decoration: BoxDecoration(
              color: selected ? (ios && dark ? scheme.surfaceContainerHighest : scheme.surfaceContainerLowest) : scheme.surfaceContainerLowest.withValues(alpha: 0),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: selected && !ios ? status.border : status.border.withValues(alpha: 0)),
              boxShadow: selected && ios
                  ? [BoxShadow(color: Colors.black.withValues(alpha: dark ? 0.3 : 0.08), blurRadius: 6, offset: const Offset(0, 1))]
                  : const [],
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(label, style: style),
                if (count != null) ...[
                  SizedBox(width: dense ? 4 : 6),
                  Text('$count', style: style.copyWith(color: status.mutedFg, fontSize: dense ? 12 : null)),
                ],
                if (trailing != null) ...[const SizedBox(width: 2), trailing!],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _MoreRow extends StatelessWidget {
  const _MoreRow({required this.tab, required this.selected});

  final TabSpec tab;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    return InkWell(
      onTap: () => Navigator.of(context).pop(tab.id),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(
            children: [
              Expanded(child: Text(tab.label, style: text.body.weight(selected ? 500 : 400))),
              if (tab.count != null) Text('${tab.count}', style: text.meta),
              if (selected) ...[
                const SizedBox(width: 8),
                Icon(Icons.check_rounded, size: 18, color: scheme.primary),
              ],
            ],
          ),
        ),
      ),
    ).withBorderBottom(status.border);
  }
}

extension on Widget {
  Widget withBorderBottom(Color color) => DecoratedBox(
    decoration: BoxDecoration(
      border: Border(bottom: BorderSide(color: color)),
    ),
    child: this,
  );
}
