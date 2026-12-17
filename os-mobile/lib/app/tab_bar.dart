import 'dart:math' as math;

import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';

import '../core/terms.dart';

import '../data/models.dart';
import '../ui/motion.dart';
import '../core/ui/adaptive/native_ui.dart';
import 'native_tab_bar.dart';
import 'routes.dart';
import 'theme/tokens.dart';
import 'theme/typography.dart';

/// One tab of the bar.
class TabItem {
  const TabItem({
    required this.label,
    required this.path,
    required this.icon,
    required this.selectedIcon,
    required this.cupertino,
    required this.cupertinoSelected,
    required this.symbol,
    required this.selectedSymbol,
  });

  final String label;

  /// What the bar shows: [label] in this site's words ("Cases" on the India site).
  String get title => terms.apply(label);

  /// Where tapping it goes.
  final String path;
  final IconData icon;
  final IconData selectedIcon;
  final IconData cupertino;
  final IconData cupertinoSelected;

  /// The SF Symbols the native iOS tab bar shows.
  final String symbol;
  final String selectedSymbol;
}

const todayTab = TabItem(
  label: 'Today',
  path: AppRoutes.today,
  icon: Icons.wb_sunny_outlined,
  selectedIcon: Icons.wb_sunny,
  cupertino: CupertinoIcons.sun_max,
  cupertinoSelected: CupertinoIcons.sun_max_fill,
  symbol: 'sun.max',
  selectedSymbol: 'sun.max.fill',
);
const mattersTab = TabItem(
  label: 'Matters',
  path: AppRoutes.matters,
  icon: Icons.work_outline_rounded,
  selectedIcon: Icons.work_rounded,
  cupertino: CupertinoIcons.briefcase,
  cupertinoSelected: CupertinoIcons.briefcase_fill,
  symbol: 'briefcase',
  selectedSymbol: 'briefcase.fill',
);
const approvalsTab = TabItem(
  label: 'Approvals',
  path: AppRoutes.approvals,
  icon: Icons.verified_outlined,
  selectedIcon: Icons.verified,
  cupertino: CupertinoIcons.checkmark_seal,
  cupertinoSelected: CupertinoIcons.checkmark_seal_fill,
  symbol: 'checkmark.seal',
  selectedSymbol: 'checkmark.seal.fill',
);
const inboxTab = TabItem(
  label: 'Inbox',
  path: AppRoutes.inbox,
  icon: Icons.inbox_outlined,
  selectedIcon: Icons.inbox,
  cupertino: CupertinoIcons.tray,
  cupertinoSelected: CupertinoIcons.tray_fill,
  symbol: 'tray',
  selectedSymbol: 'tray.fill',
);
const calendarTab = TabItem(
  label: 'Calendar',
  path: AppRoutes.calendar,
  icon: Icons.calendar_today_outlined,
  selectedIcon: Icons.calendar_today,
  cupertino: CupertinoIcons.calendar,
  cupertinoSelected: CupertinoIcons.calendar,
  symbol: 'calendar',
  selectedSymbol: 'calendar',
);
const workTab = TabItem(
  label: 'Work',
  path: AppRoutes.work,
  icon: Icons.description_outlined,
  selectedIcon: Icons.description,
  cupertino: CupertinoIcons.doc_text,
  cupertinoSelected: CupertinoIcons.doc_text_fill,
  symbol: 'doc.text',
  selectedSymbol: 'doc.text.fill',
);

/// The fourth tab follows the firm's switches, as the web's side menu does:
/// Inbox when email sorting is on, otherwise Calendar when that is on, otherwise
/// Work. While the firm has not loaded yet it is Inbox, the usual one.
TabItem fourthTab(FirmFeatures? features) {
  if (features == null || features.emailTriage) return inboxTab;
  return features.calendar ? calendarTab : workTab;
}

/// How much of the screen's bottom the shell's bar covers, home indicator
/// included, whichever bar it is (UIKit's on iOS 26, else [AppTabBar]).
double shellBarCovers(BuildContext context) {
  if (Theme.of(context).platform == TargetPlatform.iOS && NativeUi.nativeTabBar) return NativeTabBar.heightFor(MediaQuery.viewPaddingOf(context).bottom);
  return AppTabBar.occupied(context);
}

/// The Flutter-drawn bottom bar, where UIKit's is not used (Android, iOS
/// before 26, tests): the four tabs, and Lisa's button at the trailing end.
///
/// On iOS it mirrors the native iOS 26 layout: an opaque capsule inset from
/// the screen's edges with the selected tab on a tinted pill, and Lisa as a
/// separate circle after it. Opaque on purpose: a translucent bar lowered the
/// contrast of its own labels. On Android it is Material 3's navigation bar
/// with Lisa as a floating action button above its trailing end. Either way
/// the label sizes stop growing past 130% so a large text setting cannot break
/// the row.
class AppTabBar extends StatelessWidget {
  const AppTabBar({super.key, required this.tabs, required this.selected, required this.onSelect, required this.orb, this.badges = const [0, 0, 0, 0]});

  /// The four tabs, left to right.
  final List<TabItem> tabs;

  /// The selected tab, 0 to 3; -1 when none is.
  final int selected;
  final ValueChanged<int> onSelect;
  final Widget orb;

  /// What waits behind each tab; 0 shows nothing.
  final List<int> badges;

  static bool _ios(BuildContext context) => switch (Theme.of(context).platform) {
    TargetPlatform.iOS || TargetPlatform.macOS => true,
    _ => false,
  };

  /// The bar's own height above the home indicator.
  static double barHeight(BuildContext context) => _ios(context) ? _capsuleHeight : 72;

  /// How much of the screen's bottom the bar covers, home indicator included:
  /// what floats above it (Lisa's voice pill) starts here.
  static double occupied(BuildContext context) {
    final safeBottom = MediaQuery.viewPaddingOf(context).bottom;
    if (_ios(context)) return _capsuleBottom(safeBottom) + _capsuleHeight;
    return 72 + safeBottom + _fabRoom;
  }

  static const double _capsuleHeight = 62;

  /// The capsule's and the circle's inset from the screen's sides, and the
  /// gap between them (the native bar's).
  static const double _capsuleInset = 21;
  static const double _gap = 8;

  /// Room above the Android bar for Lisa's floating button.
  static const double _fabRoom = 56 + 16;

  /// The capsule's distance above the bottom of the screen: just over the home
  /// indicator, or a small margin on a phone without one.
  static double _capsuleBottom(double safeBottom) => math.max(8, safeBottom - 13);

  @override
  Widget build(BuildContext context) {
    final ios = _ios(context);
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final safeBottom = MediaQuery.viewPaddingOf(context).bottom;

    if (ios) return _capsule(context, scheme, status, safeBottom);

    final row = Row(
      children: [
        for (var i = 0; i < 4; i++)
          Expanded(
            child: _TabButton(item: tabs[i], selected: selected == i, ios: false, onTap: () => onSelect(i), badge: badges[i], position: i),
          ),
      ],
    );

    return MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.3,
      child: SizedBox(
        height: _fabRoom + 72 + safeBottom,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              height: 72 + safeBottom,
              child: Material(
                color: status.muted,
                child: Padding(
                  padding: EdgeInsets.only(bottom: safeBottom),
                  child: row,
                ),
              ),
            ),
            // Material 3's FAB spot: 16 from the end, 16 above the bar.
            PositionedDirectional(end: 16, bottom: 72 + safeBottom + 16, child: orb),
          ],
        ),
      ),
    );
  }

  Widget _capsule(BuildContext context, ColorScheme scheme, StatusColors status, double safeBottom) {
    final dark = scheme.brightness == Brightness.dark;
    final bottom = _capsuleBottom(safeBottom);
    final row = Row(
      children: [
        for (var i = 0; i < 4; i++)
          Expanded(
            child: _TabButton(item: tabs[i], selected: selected == i, ios: true, onTap: () => onSelect(i), badge: badges[i], position: i),
          ),
      ],
    );
    final radius = BorderRadius.circular(_capsuleHeight / 2);
    final shadow = [
      BoxShadow(
        color: Colors.black.withValues(alpha: dark ? 0.40 : 0.10),
        blurRadius: 16,
        offset: const Offset(0, 4),
      ),
    ];
    return MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.3,
      child: SizedBox(
        height: _capsuleHeight + bottom,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned(
              left: _capsuleInset,
              right: _capsuleInset + _capsuleHeight + _gap,
              bottom: bottom,
              height: _capsuleHeight,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  // Opaque: the labels keep their full contrast over any page.
                  color: dark ? scheme.surfaceContainerHighest : scheme.surfaceContainerLowest,
                  borderRadius: radius,
                  border: Border.all(color: status.border, width: 0.5),
                  boxShadow: shadow,
                ),
                child: Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: row),
              ),
            ),
            Positioned(right: _capsuleInset, bottom: bottom, width: _capsuleHeight, height: _capsuleHeight, child: orb),
          ],
        ),
      ),
    );
  }
}

/// The Lisa button's size in the Flutter bar: as tall as the iOS capsule
/// beside it; Material 3's floating action button on Android.
abstract final class LisaOrbSize {
  static double of(BuildContext context) => Theme.of(context).platform == TargetPlatform.iOS ? AppTabBar._capsuleHeight : 56;
}

class _TabButton extends StatelessWidget {
  const _TabButton({required this.item, required this.selected, required this.ios, required this.onTap, required this.badge, required this.position});

  final TabItem item;
  final bool selected;
  final bool ios;
  final VoidCallback onTap;
  final int badge;
  final int position;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final color = selected ? (ios ? scheme.primary : scheme.onSurface) : status.mutedFg;
    final icon = ios ? (selected ? item.cupertinoSelected : item.cupertino) : (selected ? item.selectedIcon : item.icon);
    final fast = reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 200);

    final glyph = Icon(icon, size: ios ? 25 : 24, color: selected && !ios ? scheme.primary : color);
    final iconBox = ios
        ? SizedBox(height: 26, child: Center(child: glyph))
        : AnimatedContainer(
            duration: fast,
            width: 64,
            height: 32,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: selected ? scheme.primary.withValues(alpha: 0.14) : Colors.transparent, borderRadius: BorderRadius.circular(16)),
            child: glyph,
          );

    final label = badge > 0 ? '${item.title}, $badge waiting' : item.title;
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      hint: 'Tab ${position + 1} of 4',
      excludeSemantics: true,
      child: InkResponse(
        onTap: onTap,
        containedInkWell: true,
        highlightShape: BoxShape.rectangle,
        radius: 40,
        splashFactory: ios ? NoSplash.splashFactory : null,
        // iOS shows the selected pill, not a press rectangle, inside the capsule.
        highlightColor: ios ? Colors.transparent : null,
        child: AnimatedContainer(
          duration: fast,
          margin: ios ? const EdgeInsets.symmetric(vertical: 4) : EdgeInsets.zero,
          decoration: BoxDecoration(color: ios && selected ? scheme.primary.withValues(alpha: 0.12) : scheme.primary.withValues(alpha: 0), borderRadius: BorderRadius.circular(26)),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  iconBox,
                  if (badge > 0)
                    Positioned(
                      top: ios ? -2 : -2,
                      right: ios ? -2 : 8,
                      child: _Badge(count: badge),
                    ),
                ],
              ),
              SizedBox(height: ios ? 1 : 4),
              Text(
                item.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: text.meta.copyWith(fontSize: ios ? 10.5 : 12, height: 1.1, color: color).weight(selected ? 600 : 500),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final text = AppText.of(context);
    return Container(
      constraints: const BoxConstraints(minWidth: 17, minHeight: 17),
      padding: const EdgeInsets.symmetric(horizontal: 4),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: status.judgment,
        borderRadius: BorderRadius.circular(9),
        border: Border.all(color: scheme.surface, width: 1.5),
      ),
      child: Text(
        count > 99 ? '99+' : '$count',
        style: text.meta.copyWith(fontSize: 10.5, height: 1.1, color: scheme.surface, fontFeatures: const [FontFeature.tabularFigures()]).weight(600),
      ),
    );
  }
}
