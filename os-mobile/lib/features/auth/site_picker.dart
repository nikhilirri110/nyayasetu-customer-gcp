import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/pb/pb_client.dart';
import '../../core/site.dart';
import '../../ui/list_row.dart';
import '../../ui/motion.dart';
import '../../ui/sheet.dart';
import '../../app/theme/spacing.dart';
import 'auth_widgets.dart';

/// "United States · Change", under the email field. Opens the site picker.
class RegionLine extends ConsumerWidget {
  const RegionLine({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final site = ref.watch(siteProvider);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Semantics(
      button: true,
      label: '${site.label}. Change region',
      excludeSemantics: true,
      child: InkWell(
        onTap: () => showSitePicker(context),
        borderRadius: BorderRadius.circular(8),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(text: site.label),
                  const TextSpan(text: ' · '),
                  TextSpan(
                    text: 'Change',
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.primary,
                      decoration: TextDecoration.underline,
                      decorationColor: Theme.of(context).colorScheme.primary,
                    ),
                  ),
                ],
              ),
              style: text.meta.copyWith(color: status.mutedFg),
            ),
          ),
        ),
      ),
    );
  }
}

Future<void> showSitePicker(BuildContext context) =>
    AppSheet.show<void>(context, title: 'Where is your firm?', child: const SitePicker());

/// The regions, and under Advanced a custom address. Choosing a different site
/// signs this phone out of the old one: a session is only good where it was issued.
class SitePicker extends ConsumerStatefulWidget {
  const SitePicker({super.key});

  @override
  ConsumerState<SitePicker> createState() => _SitePickerState();
}

class _SitePickerState extends ConsumerState<SitePicker> {
  final _address = TextEditingController();
  var _advanced = false;
  String? _error;
  var _busy = false;

  @override
  void initState() {
    super.initState();
    final site = ref.read(siteProvider);
    if (site is CustomSite) {
      _advanced = true;
      _address.text = site.baseUrl;
    }
  }

  @override
  void dispose() {
    _address.dispose();
    super.dispose();
  }

  Future<void> _choose(Site site) async {
    if (_busy) return;
    setState(() => _busy = true);
    await ref.read(siteProvider.notifier).choose(site);
    if (mounted) Navigator.of(context).pop();
  }

  Future<void> _useCustom() async {
    final Site site;
    try {
      site = Site.custom(_address.text);
    } on FormatException catch (e) {
      setState(() => _error = e.message);
      return;
    }
    await _choose(site);
  }

  @override
  Widget build(BuildContext context) {
    final current = ref.watch(siteProvider);
    final signedIn = ref.watch(authStateProvider) != null;
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          signedIn
              ? 'Your firm’s data lives in one region. Changing this signs you out on this phone.'
              : 'Pick the region your firm’s account is in.',
          style: text.meta,
        ),
        const SizedBox(height: 8),
        for (final site in [Site.us, Site.india])
          Semantics(
            selected: current == site,
            inMutuallyExclusiveGroup: true,
            child: ListRow(
              title: site.label,
              subtitle: Uri.parse(site.baseUrl).host,
              trailing: current == site ? Icon(Icons.check_rounded, color: scheme.primary) : null,
              onTap: () => _choose(site),
            ),
          ),
        const SizedBox(height: 4),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () => setState(() => _advanced = !_advanced),
            icon: AnimatedRotation(
              turns: _advanced ? 0.25 : 0,
              duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 150),
              child: const Icon(Icons.chevron_right_rounded, size: 20),
            ),
            label: const Text('Advanced'),
            style: TextButton.styleFrom(foregroundColor: status.mutedFg),
          ),
        ),
        if (_advanced) ...[
          AuthField(
            label: 'Custom address',
            controller: _address,
            hint: 'https://app.example.com',
            keyboardType: TextInputType.url,
            textInputAction: TextInputAction.go,
            onSubmitted: (_) => _useCustom(),
            onChanged: (_) {
              if (_error != null) setState(() => _error = null);
            },
            helper: 'For a firm with its own CouncilGPT server.',
          ),
          AuthError(_error),
          const SizedBox(height: Space.stack),
          AuthButton(label: 'Use this address', busy: _busy, onPressed: _useCustom),
        ],
      ],
    );
  }
}
