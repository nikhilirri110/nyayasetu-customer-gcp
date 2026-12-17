import 'package:flutter/material.dart';

import '../../app/theme/typography.dart';

/// Follows the newest line of a live transcript: while the lawyer is at the
/// bottom, new lines scroll into view; once they have scrolled up to read,
/// nothing moves and a "New lines" pill offers the way down.
class NewLinesTracker extends ChangeNotifier {
  /// Within this many pixels of the end counts as at the bottom.
  static const slack = 56.0;

  bool _following = true;
  bool _pill = false;

  /// New lines scroll into view.
  bool get following => _following;

  /// Show the "New lines" pill.
  bool get showPill => _pill;

  /// A scroll happened. [byUser]: the lawyer's finger started or moved it
  /// (our own scroll to the newest line is not theirs); [ended]: it came to
  /// rest. Returns nothing; [showPill] and [following] follow.
  void onScroll(ScrollMetrics m, {required bool byUser, required bool ended}) {
    final atBottom = m.extentAfter <= slack;
    var next = _following;
    if (byUser && !atBottom) next = false;
    if (ended || (byUser && atBottom)) next = atBottom;
    final pill = next ? false : _pill;
    if (next == _following && pill == _pill) return;
    _following = next;
    _pill = pill;
    notifyListeners();
  }

  /// Lines were added. True when the view should scroll to the newest one;
  /// otherwise the pill shows.
  bool onNewLines() {
    if (_following) return true;
    if (!_pill) {
      _pill = true;
      notifyListeners();
    }
    return false;
  }

  /// The pill was tapped: back to following.
  void jumped() {
    _following = true;
    _pill = false;
    notifyListeners();
  }
}

/// Feeds [tracker] from a scroll view's notifications.
class NewLinesListener extends StatelessWidget {
  const NewLinesListener({super.key, required this.tracker, required this.child});

  final NewLinesTracker tracker;
  final Widget child;

  @override
  Widget build(BuildContext context) => NotificationListener<ScrollNotification>(
    onNotification: (n) {
      if (n.depth != 0) return false;
      switch (n) {
        case ScrollStartNotification(:final dragDetails):
          if (dragDetails != null) tracker.onScroll(n.metrics, byUser: true, ended: false);
        case ScrollUpdateNotification(:final dragDetails):
          if (dragDetails != null) tracker.onScroll(n.metrics, byUser: true, ended: false);
        case ScrollEndNotification():
          tracker.onScroll(n.metrics, byUser: false, ended: true);
        default:
          break;
      }
      return false;
    },
    child: child,
  );
}

/// The small "New lines" pill over the transcript.
class NewLinesPill extends StatelessWidget {
  const NewLinesPill({super.key, required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = AppText.of(context);
    return Material(
      color: scheme.primary,
      shape: const StadiumBorder(),
      elevation: 3,
      child: InkWell(
        key: const Key('new-lines-pill'),
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.arrow_downward_rounded, size: 16, color: scheme.onPrimary),
              const SizedBox(width: 6),
              Text('New lines', style: text.body.copyWith(fontSize: 14, color: scheme.onPrimary).weight(600)),
            ],
          ),
        ),
      ),
    );
  }
}
