import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../ui/section_title.dart' show TrailingActionTheme;
import '../../ui/grouped.dart';
import '../../ui/skeleton.dart';
import 'today_data.dart';

/// A group of rows in one inset grouped card (iOS's 14 point continuous
/// corner, a hairline edge) with hairlines between the rows, inset to where
/// their text starts.
class TodayCard extends StatelessWidget {
  const TodayCard({super.key, required this.children, this.padding = EdgeInsets.zero, this.indent = 16});

  final List<Widget> children;
  final EdgeInsetsGeometry padding;

  /// Where the hairlines between rows start.
  final double indent;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: groupDecoration(context),
      clipBehavior: Clip.antiAlias,
      padding: padding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) GroupSeparator(indent: indent),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// A tappable row of a [TodayCard]: at least 56 points tall, so it is a
/// comfortable target, and read out as one button.
class TodayRowTap extends StatelessWidget {
  const TodayRowTap({super.key, required this.onTap, required this.child, this.padding = const EdgeInsets.symmetric(horizontal: 16, vertical: 12), this.label});

  final VoidCallback? onTap;
  final Widget child;
  final EdgeInsetsGeometry padding;

  /// Read out instead of the row's own words, when they would be a muddle.
  final String? label;

  @override
  Widget build(BuildContext context) {
    final body = ConstrainedBox(constraints: const BoxConstraints(minHeight: 56), child: Padding(padding: padding, child: child));
    if (onTap == null) return body;
    return Semantics(
      button: true,
      label: label,
      child: InkWell(onTap: onTap, child: body),
    );
  }
}

/// A section: its capital title (with a count when there is something to count)
/// and an optional action on the right, then the content.
class TodaySection extends StatelessWidget {
  const TodaySection({super.key, required this.title, required this.child, this.count, this.action, this.icon, this.topGap = Space.section});

  final String title;
  final Widget child;
  final int? count;
  final Widget? action;
  final Widget? icon;
  final double topGap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: EdgeInsets.only(top: topGap),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: Space.titleRow),
            child: Row(
              children: [
                if (icon case final i?) ...[i, const SizedBox(width: Space.x2)],
                Expanded(child: Semantics(header: true, child: Text(title.toUpperCase(), style: text.section, maxLines: 1, overflow: TextOverflow.ellipsis))),
                if (count case final n? when n > 0) ...[
                  const SizedBox(width: Space.inline),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                    decoration: BoxDecoration(color: status.muted, borderRadius: BorderRadius.circular(4)),
                    child: Text('$n', style: text.meta.copyWith(fontSize: 11.5).weight(600)),
                  ),
                ],
                if (action case final a?) ...[const SizedBox(width: Space.x3), TrailingActionTheme(child: a)],
              ],
            ),
          ),
          child,
        ],
      ),
    );
  }
}

/// One muted line for a section with nothing in it: says what is true, no box.
class QuietLine extends StatelessWidget {
  const QuietLine(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Text(text, style: AppText.of(context).meta.copyWith(fontSize: 14, height: 1.4)),
  );
}

/// Placeholder rows while a section's first answer is on its way.
class SectionSkeleton extends StatelessWidget {
  const SectionSkeleton({super.key, this.rows = 2});

  final int rows;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading',
      liveRegion: true,
      child: TodayCard(
        children: [
          for (var i = 0; i < rows; i++)
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [Skeleton(width: 96, height: 11), SizedBox(height: Space.x3), Skeleton(height: 14), SizedBox(height: 8), Skeleton(width: 160, height: 11)],
              ),
            ),
        ],
      ),
    );
  }
}

/// A section's body for a [Part]: skeleton while the first answer is coming,
/// a plain line (never "nothing here") when it failed with nothing to show,
/// otherwise what [builder] makes.
class PartBody<T> extends StatelessWidget {
  const PartBody({super.key, required this.part, required this.builder, this.skeletonRows = 2, this.onRetry});

  final Part<T> part;
  final Widget Function(T data) builder;
  final int skeletonRows;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    if (part.loading) return SectionSkeleton(rows: skeletonRows);
    if (part.failed) return FailedLine(error: part.error!, onRetry: onRetry);
    return builder(part.data);
  }
}

/// "Could not load this" with a way to try again; for a 403, the usual in-place words.
class FailedLine extends StatelessWidget {
  const FailedLine({super.key, required this.error, this.onRetry});

  final Object error;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final forbidden = error is ApiError && (error as ApiError).isForbidden;
    final offline = error is ApiError && (error as ApiError).isNetwork;
    final message = forbidden ? ApiError.forbiddenMessage : (offline ? "Couldn't load this. You're offline." : "Couldn't load this.");
    return Semantics(
      liveRegion: true,
      child: TodayCard(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: Row(
              children: [
                Icon(forbidden ? Icons.lock_outline : Icons.error_outline, size: 18, color: status.blocked),
                const SizedBox(width: 10),
                Expanded(child: Text(message, style: text.body)),
                if (onRetry != null && !forbidden)
                  TextButton(onPressed: onRetry, style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)), child: const Text('Try again')),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Opens a record from Today. A page of its own is pushed (back returns to
/// Today); a tab's first screen switches to that tab. A web path from a brief
/// (`/matters/abc?tab=overview`) works too; one that is not ours is ignored.
void openFromToday(BuildContext context, String route) {
  final uri = appLocationFor(Uri.parse(route));
  if (uri == null || uri.path == AppRoutes.today) return;
  final tabRoots = {AppRoutes.matters, AppRoutes.approvals, AppRoutes.inbox, AppRoutes.calendar, AppRoutes.work};
  if (tabRoots.contains(uri.path)) {
    context.go(uri.toString());
  } else {
    context.push(uri.toString());
  }
}
