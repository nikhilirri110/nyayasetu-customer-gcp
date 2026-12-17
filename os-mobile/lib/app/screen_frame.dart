import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/me.dart';
import '../ui/avatar.dart';
import '../ui/empty_state.dart';
import '../ui/marquee_text.dart';
import 'account_sheet.dart';
import 'routes.dart';
import 'theme/spacing.dart';
import 'theme/theme.dart';
import 'theme/typography.dart';

/// The frame of a tab's root screen: the serif title with the person's avatar
/// on the right (it opens the account sheet), and the body below.
class TabScreen extends StatelessWidget {
  const TabScreen({super.key, required this.title, required this.child, this.actions = const [], this.subtitle});

  final String title;

  /// A small line under the title (Today's date).
  final String? subtitle;
  final Widget child;

  /// Buttons to the left of the avatar.
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Theme.of(context).colorScheme.surface,
      child: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TabTopBar(title: title, subtitle: subtitle, actions: actions),
            Expanded(child: child),
          ],
        ),
      ),
    );
  }
}

class TabTopBar extends ConsumerWidget {
  const TabTopBar({super.key, required this.title, this.actions = const [], this.subtitle});

  final String title;
  final String? subtitle;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final me = ref.watch(meProvider);
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(Space.gutter, Space.x1, Space.gutter - Space.x2, Space.x1),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Row(
          crossAxisAlignment: subtitle == null ? CrossAxisAlignment.center : CrossAxisAlignment.start,
          children: [
            Expanded(
              child: subtitle == null
                  ? Semantics(header: true, child: Text(title, style: text.display, maxLines: 1, overflow: TextOverflow.ellipsis))
                  : Padding(
                      padding: const EdgeInsets.only(top: Space.x1),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Semantics(header: true, child: Text(title, style: text.display, maxLines: 2, overflow: TextOverflow.ellipsis, textScaler: headlineScaler(context))),
                          const SizedBox(height: 2),
                          Text(subtitle!, style: text.meta.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis),
                        ],
                      ),
                    ),
            ),
            ...actions,
            Semantics(
              button: true,
              label: 'Account menu',
              child: InkResponse(
                onTap: () => AccountSheet.show(context),
                radius: kMinTouchTarget / 2,
                child: SizedBox(
                  width: kMinTouchTarget + 4,
                  height: kMinTouchTarget + 4,
                  child: Center(child: Avatar(name: me?.name, initials: me?.avatarInitials, size: 32)),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A screen opened over the tabs: a back button, a title and the body. When the
/// screen was opened straight from a link there is nothing to go back to, so
/// back goes to Today.
class DetailScreen extends StatelessWidget {
  const DetailScreen({super.key, required this.title, required this.child, this.fallback = AppRoutes.today, this.bottomBar});

  final String title;
  final Widget child;

  /// Pinned under the body (a `DecisionBar`).
  final Widget? bottomBar;

  /// Where back goes when the screen has nothing underneath it.
  final String fallback;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    return Scaffold(
      appBar: AppBar(
        centerTitle: ios,
        title: MarqueeText(title, style: text.title.copyWith(fontSize: 18), staticLines: 1),
        leading: IconButton(
          tooltip: 'Back',
          icon: Icon(ios ? Icons.arrow_back_ios_new_rounded : Icons.arrow_back_rounded, size: ios ? 20 : 24),
          onPressed: () => context.canPop() ? context.pop() : context.go(fallback),
        ),
      ),
      body: SafeArea(top: false, bottom: bottomBar == null, child: child),
      bottomNavigationBar: bottomBar,
    );
  }
}

/// The body of a screen whose real content arrives in a later build.
class ComingSoon extends StatelessWidget {
  const ComingSoon({super.key, required this.icon, this.detail});

  final IconData icon;

  /// A line under the title (the thing that was opened, for a link).
  final String? detail;

  @override
  Widget build(BuildContext context) {
    return EmptyState(title: 'Coming in this build', body: detail, icon: icon);
  }
}
