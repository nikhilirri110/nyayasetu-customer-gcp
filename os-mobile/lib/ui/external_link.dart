import 'package:flutter/material.dart';

import '../core/ui/adaptive/adaptive.dart';

import 'toast.dart';

/// What a tapped link does: an address on this site opens in the phone's
/// browser at once; any other address asks first, naming where it goes;
/// anything that is not a web, mail or phone link is refused (a document could
/// carry any scheme).
Future<void> openExternalLink(
  BuildContext context,
  String? href, {
  required String siteBase,
  required Future<bool> Function(Uri) launch,
}) async {
  final raw = href?.trim() ?? '';
  final parsed = raw.isEmpty ? null : Uri.tryParse(raw);
  if (parsed == null || raw.startsWith('#')) return;
  var uri = parsed;
  // A path on the site ("/matters/abc") means the site's own page.
  if (!uri.hasScheme && raw.startsWith('/') && !raw.startsWith('//')) uri = Uri.parse(siteBase).resolveUri(uri);
  const allowed = {'http', 'https', 'mailto', 'tel'};
  if (!allowed.contains(uri.scheme.toLowerCase())) {
    AppToast.show(context, 'That kind of link cannot be opened.', tone: ToastTone.error);
    return;
  }
  // Only a secure address on the site's own host skips the question (a look-alike scheme or port does not).
  final ours = uri.scheme.toLowerCase() == 'https' && uri.hasAuthority && uri.host.toLowerCase() == Uri.parse(siteBase).host.toLowerCase();
  if (!ours) {
    final go = await showAdaptiveConfirm(
      context,
      title: 'Open this link?',
      body: uri.hasAuthority ? 'This takes you to ${uri.host}, outside CouncilGPT.' : 'This opens ${uri.scheme == 'mailto' ? 'your mail app' : 'the phone app'}: ${uri.path}.',
      confirmLabel: 'Open',
      fallback: () => showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: const Text('Open this link?'),
          content: Text(
            uri.hasAuthority
                ? 'This takes you to ${uri.host}, outside CouncilGPT.'
                : 'This opens ${uri.scheme == 'mailto' ? 'your mail app' : 'the phone app'}: ${uri.path}.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.of(dialog).pop(true), child: const Text('Open')),
          ],
        ),
      ),
    );
    if (go != true) return;
  }
  final opened = await launch(uri);
  if (!opened && context.mounted) AppToast.show(context, 'Could not open that link.', tone: ToastTone.error);
}
