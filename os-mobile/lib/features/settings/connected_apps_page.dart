import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../ui/empty_state.dart';
import '../../ui/list_row.dart';
import '../../ui/toast.dart';
import 'settings_common.dart';

/// One connection: an app signed in with OAuth, an access token or an Office add-in.
class ConnectedApp {
  const ConnectedApp({required this.name, required this.kind, required this.icon, this.lastUsed, required this.expires, required this.revokeQuery});

  final String name;
  final String kind;
  final IconData icon;
  final String? lastUsed;
  final String expires;

  /// `id=...` or `client=...` for `DELETE /api/os/tokens`.
  final String revokeQuery;

  String get detail => '$kind · ${lastUsed == null || lastUsed!.isEmpty ? 'never used' : 'used ${relTime(lastUsed)}'} · expires ${shortDate(expires)}';
}

/// The rows of `GET /api/os/tokens`: OAuth apps first, then tokens and add-ins.
List<ConnectedApp> connectedApps(Map<String, dynamic> data) => [
  for (final a in (data['apps'] as List? ?? const []).whereType<Map>())
    ConnectedApp(
      name: '${a['client'] ?? 'App'}',
      kind: 'Connector · OAuth',
      icon: Icons.power_outlined,
      lastUsed: a['last_used'] as String?,
      expires: '${a['expires'] ?? ''}',
      revokeQuery: 'client=${Uri.encodeQueryComponent('${a['client'] ?? ''}')}',
    ),
  for (final t in (data['tokens'] as List? ?? const []).whereType<Map>())
    ConnectedApp(
      name: '${t['name'] ?? 'Token'}',
      kind: t['kind'] == 'addin' ? 'Office add-in' : 'Access token · ${t['prefix'] ?? ''}…',
      icon: t['kind'] == 'addin' ? Icons.description_outlined : Icons.key_outlined,
      lastUsed: t['last_used'] as String?,
      expires: '${t['expires'] ?? ''}',
      revokeQuery: 'id=${Uri.encodeQueryComponent('${t['id'] ?? ''}')}',
    ),
];

/// Connected apps (`/api/os/tokens`): every app signed in as this lawyer, with
/// the same matter access, walls and audit trail, and a way to cut each off.
class ConnectedAppsPage extends ConsumerStatefulWidget {
  const ConnectedAppsPage({super.key});

  @override
  ConsumerState<ConnectedAppsPage> createState() => _ConnectedAppsPageState();
}

class _ConnectedAppsPageState extends ConsumerState<ConnectedAppsPage> {
  final _load = GlobalKey<ApiLoadState<Map<String, dynamic>>>();
  final _revoking = <String>{};

  Future<void> _revoke(ConnectedApp app, Future<void> Function() reload) async {
    final yes = await confirmAction(
      context,
      title: 'Disconnect ${app.name}?',
      body: 'It stops working at once and has to be connected again to use it.',
      confirm: 'Disconnect',
      destructive: true,
    );
    if (!yes || !mounted) return;
    setState(() => _revoking.add(app.revokeQuery));
    try {
      await ref.read(osApiProvider).delete<Object?>('/tokens?${app.revokeQuery}');
      if (mounted) AppToast.show(context, '${app.name} disconnected', tone: ToastTone.success);
      await reload();
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e);
    } finally {
      if (mounted) setState(() => _revoking.remove(app.revokeQuery));
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return SubPage(
      title: 'Connected apps',
      onRefresh: () async => _load.currentState?.reload(),
      children: [
        Text('Same access, walls and audit trail as you. Approvals stay in CouncilGPT.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        ApiLoad<Map<String, dynamic>>(
          key: _load,
          load: (api) => api.get<Map<String, dynamic>>('/tokens'),
          errorTitle: "Couldn't load your connections",
          builder: (context, data, reload) {
            final apps = connectedApps(data);
            if (apps.isEmpty) {
              return const EmptyState(icon: Icons.extension_outlined, title: 'Nothing connected yet', body: 'Claude Code, ChatGPT, Claude.ai and the Word and Outlook add-ins are set up on the web.');
            }
            return SettingsGroup(
              children: [
                for (final a in apps)
                  ListRow(
                    title: a.name,
                    subtitle: a.detail,
                    divider: false,
                    leading: Icon(a.icon, size: 22, color: status.mutedFg),
                    trailing: TextButton(
                      onPressed: _revoking.contains(a.revokeQuery) ? null : () => _revoke(a, reload),
                      child: Text('Revoke', semanticsLabel: 'Revoke ${a.name}'),
                    ),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}
