import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/platform_only_screen.dart' show webLauncherProvider;
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/site.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/error_state.dart';
import '../../ui/marquee_text.dart';
import '../../ui/grouped.dart';
import '../../ui/section_title.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/motion.dart' show withRefreshHaptic;

// Building blocks shared by Settings and Admin: a page pushed over the screen,
// a titled group of rows in one card, a switch row, a one-shot API load with
// its loading, error and no-access states, and opening a page on the web.

/// Opens [page] over the current screen (Settings and Admin pages are not
/// links of their own, so they are pushed rather than routed).
Future<T?> pushPage<T>(BuildContext context, Widget page) =>
    Navigator.of(context, rootNavigator: true).push<T>(MaterialPageRoute(builder: (_) => page));

/// A page under Settings or Admin: back, a title and a scrolling body, with
/// the offline banner on top.
class SubPage extends StatelessWidget {
  const SubPage({super.key, required this.title, required this.children, this.onRefresh});

  final String title;
  final List<Widget> children;

  /// Pull to refresh; none when null.
  final Future<void> Function()? onRefresh;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    final bottom = MediaQuery.paddingOf(context).bottom;
    Widget list = ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
      children: children,
    );
    if (onRefresh != null) list = RefreshIndicator.adaptive(onRefresh: withRefreshHaptic(onRefresh!), child: list);
    return Scaffold(
      appBar: AppBar(
        centerTitle: ios,
        title: MarqueeText(title, style: text.title.copyWith(fontSize: 18), staticLines: 1),
        leading: IconButton(
          tooltip: 'Back',
          icon: Icon(ios ? Icons.arrow_back_ios_new_rounded : Icons.arrow_back_rounded, size: ios ? 20 : 24),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [const ConnectivityBanner(), Expanded(child: list)],
        ),
      ),
    );
  }
}

/// A titled group: rows in one rounded card, an optional line under it.
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({super.key, this.title, required this.children, this.footer, this.action});

  final String? title;
  final List<Widget> children;
  final String? footer;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final rows = children.where((w) => w is! SizedBox || w.child != null).toList();
    return Padding(
      padding: const EdgeInsets.only(bottom: Space.x6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (title != null) SectionTitle(title!, action: action),
          if (rows.isNotEmpty)
            // A Material, not a painted box, so taps on the rows show their ink.
            Material(
              color: Theme.of(context).colorScheme.surfaceContainerLowest,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(kGroupRadius), side: BorderSide(color: status.border, width: 0.5)),
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (var i = 0; i < rows.length; i++) ...[
                    // Inset grouped: the hairline starts where the rows' text does.
                    if (i > 0) const GroupSeparator(),
                    rows[i],
                  ],
                ],
              ),
            ),
          if (footer != null) ...[
            const SizedBox(height: Space.x2),
            Text(footer!, style: text.meta.copyWith(height: 1.45)),
          ],
        ],
      ),
    );
  }
}

/// Padding for free content inside a [SettingsGroup] card.
class GroupBody extends StatelessWidget {
  const GroupBody({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(padding: Insets.card, child: child);
}

/// A row with a title, an explanation and a switch. [onChanged] null: shown,
/// not changeable.
class SwitchRow extends StatelessWidget {
  const SwitchRow({super.key, required this.title, this.subtitle, required this.value, required this.onChanged, this.note});

  final String title;
  final String? subtitle;
  final bool value;
  final ValueChanged<bool>? onChanged;

  /// A small line under the explanation ("Administrators only").
  final String? note;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return MergeSemantics(
      child: InkWell(
        onTap: onChanged == null ? null : () => onChanged!(!value),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget + 12),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(Space.card, 10, Space.card, 10),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(title, style: text.body.weight(500)),
                      if (subtitle != null && subtitle!.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(subtitle!, style: text.meta.copyWith(height: 1.4)),
                      ],
                      if (note != null) ...[
                        const SizedBox(height: 4),
                        Text(note!, style: text.meta.copyWith(fontSize: 12).weight(500)),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: Space.x3),
                Switch.adaptive(value: value, onChanged: onChanged),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Loads something once from `/api/os` (and again on [ApiLoadState.reload]),
/// showing a skeleton first, then [builder], or a plain error with "Try again"
/// ("You don't have access to this" for a 403, never a sign-out).
class ApiLoad<T> extends ConsumerStatefulWidget {
  const ApiLoad({super.key, required this.load, required this.builder, this.errorTitle = "Couldn't load this", this.skeletonRows = 2});

  final Future<T> Function(OsApi api) load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;
  final String errorTitle;
  final int skeletonRows;

  @override
  ConsumerState<ApiLoad<T>> createState() => ApiLoadState<T>();
}

class ApiLoadState<T> extends ConsumerState<ApiLoad<T>> {
  T? _data;
  var _has = false;
  Object? _error;
  int _gen = 0;

  @override
  void initState() {
    super.initState();
    unawaited(reload());
  }

  /// Loads again. The old data stays on screen until the new arrives; a failed
  /// reload with data on screen only says so in a toast. True when fresh data
  /// arrived.
  Future<bool> reload() async {
    final gen = ++_gen;
    try {
      final data = await widget.load(ref.read(osApiProvider));
      if (!mounted || gen != _gen) return false;
      setState(() {
        _data = data;
        _has = true;
        _error = null;
      });
      return true;
    } catch (e) {
      if (!mounted || gen != _gen) return false;
      if (_has) {
        AppToast.show(context, e is ApiError ? e.message : 'Could not refresh this.', tone: ToastTone.error);
      } else {
        setState(() => _error = e);
      }
      return false;
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_has) return widget.builder(context, _data as T, reload);
    final e = _error;
    if (e == null) return SkeletonList(count: widget.skeletonRows, padding: EdgeInsets.zero);
    if (e is ApiError && e.isForbidden) return ErrorState.noAccess(message: e.message == ApiError.forbiddenMessage ? null : e.message);
    return ErrorState(
      title: widget.errorTitle,
      message: e is ApiError ? e.message : null,
      onRetry: () {
        setState(() => _error = null);
        unawaited(reload());
      },
    );
  }
}

/// Opens [path] on this site's web app in the phone's browser.
Future<void> openOnWeb(BuildContext context, WidgetRef ref, String path) async {
  final uri = Uri.parse('${ref.read(siteProvider).baseUrl}$path');
  final ok = await ref.read(webLauncherProvider)(uri);
  if (!ok && context.mounted) AppToast.show(context, 'Could not open the browser.', tone: ToastTone.error);
}

/// Opens an address the server gave (a sign-in page, a billing portal) in the
/// phone's browser. Only `https` addresses, or `http` on a local site.
Future<bool> openExternal(BuildContext context, WidgetRef ref, String url) async {
  final uri = Uri.tryParse(url);
  final site = Uri.parse(ref.read(siteProvider).baseUrl);
  final allowed = uri != null && uri.hasAuthority && (uri.scheme == 'https' || (uri.scheme == 'http' && site.scheme == 'http'));
  if (!allowed) {
    if (context.mounted) AppToast.show(context, 'That address cannot be opened.', tone: ToastTone.error);
    return false;
  }
  final ok = await ref.read(webLauncherProvider)(uri);
  if (!ok && context.mounted) AppToast.show(context, 'Could not open the browser.', tone: ToastTone.error);
  return ok;
}

/// Shows [error] the way a lawyer should read it.
void showApiError(BuildContext context, Object error, {String fallback = 'That did not go through. Try again.'}) {
  if (!context.mounted) return;
  AppToast.show(context, error is ApiError ? error.message : fallback, tone: ToastTone.error);
}

/// A yes/no question before something that cannot be undone from here.
Future<bool> confirmAction(
  BuildContext context, {
  required String title,
  required String body,
  required String confirm,
  bool destructive = false,
}) async {
  final status = StatusColors.of(context);
  final yes = await showAdaptiveConfirm(
    context,
    title: title,
    body: body,
    confirmLabel: confirm,
    destructive: destructive,
    fallback: () => showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: const Text('Cancel')),
          FilledButton(
            style: destructive ? FilledButton.styleFrom(backgroundColor: status.blocked) : null,
            onPressed: () => Navigator.of(dialog).pop(true),
            child: Text(confirm),
          ),
        ],
      ),
    ),
  );
  return yes == true;
}

/// A full-width button at the 44pt minimum, busy while [busy].
class ActionButton extends StatelessWidget {
  const ActionButton({super.key, required this.label, required this.onPressed, this.busy = false, this.outlined = false, this.icon});

  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  final bool outlined;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final Widget spinner = const SizedBox.square(dimension: 16, child: CircularProgressIndicator(strokeWidth: 2));
    final Widget? lead = busy ? spinner : (icon == null ? null : Icon(icon, size: 18));
    final child = Text(label);
    final onTap = busy ? null : onPressed;
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: kMinTouchTarget),
      child: outlined
          ? (lead == null ? OutlinedButton(onPressed: onTap, child: child) : OutlinedButton.icon(onPressed: onTap, icon: lead, label: child))
          : (lead == null ? FilledButton(onPressed: onTap, child: child) : FilledButton.icon(onPressed: onTap, icon: lead, label: child)),
    );
  }
}

/// An inline error line under a form.
class FormError extends StatelessWidget {
  const FormError(this.message, {super.key});

  final String? message;

  @override
  Widget build(BuildContext context) {
    if (message == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Semantics(
        liveRegion: true,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(color: status.blockedSoft, borderRadius: BorderRadius.circular(8)),
          child: Text(message!, style: text.body.copyWith(color: status.blocked)),
        ),
      ),
    );
  }
}
