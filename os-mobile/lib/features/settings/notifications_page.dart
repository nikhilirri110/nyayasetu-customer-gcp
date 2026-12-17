import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/push/device_id.dart';
import '../../core/push/push_service.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/list_row.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import '../matters/shell_matters.dart';
import 'settings_common.dart';

/// One kind of notice the phone can get: its key in `devices.prefs`, how it
/// reads, and when it applies to the firm at all.
class NoticeKind {
  const NoticeKind(this.key, this.title, this.subtitle, {this.shown = _always, this.indiaOnly = false});

  final String key;
  final String title;
  final String subtitle;
  final bool Function(FirmFeatures f) shown;

  /// Only on the India site (cause lists, calls to clients).
  final bool indiaOnly;

  static bool _always(FirmFeatures _) => true;

  bool shownFor(FirmFeatures f, {required bool india}) => (india || !indiaOnly) && shown(f);
}

/// The kinds, in the order Settings lists them. Keys are exactly the server's.
final noticeKinds = <NoticeKind>[
  NoticeKind('approval', 'Approvals', 'Something on your ${terms.matters} needs your approval.'),
  const NoticeKind('lisa_reply', "Lisa's replies", 'Lisa has answered you.'),
  const NoticeKind('plan_step', 'Plan steps', 'A step in a plan needs your judgment or is blocked.'),
  const NoticeKind('deadline', 'Deadlines and hearings', 'A hearing or filing deadline is close.'),
  NoticeKind('lead', 'New leads', 'A new enquiry came in through your mail.', shown: (f) => f.emailTriage),
  NoticeKind('browser', "Lisa's browser", 'Lisa is waiting for you in a browser task.', shown: (f) => f.webBrowser),
  const NoticeKind('conversation_ready', 'Conversations', 'Lisa has finished listening and the conversation is ready to file.'),
  NoticeKind('causelist', 'Cause lists', 'Your ${terms.matters} are listed, or the cause list changed.', indiaOnly: true),
  const NoticeKind('client_call', 'Calls to clients', 'Lisa spoke to your client, or could not reach them.', indiaOnly: true),
];

bool _prefOf(DevicePrefs p, String key) => switch (key) {
  'approval' => p.approval,
  'lisa_reply' => p.lisaReply,
  'plan_step' => p.planStep,
  'deadline' => p.deadline,
  'lead' => p.lead,
  'browser' => p.browser,
  'conversation_ready' => p.conversationReady,
  'causelist' => p.causelist,
  'client_call' => p.clientCall,
  _ => true,
};

/// The notice switches for this phone (`devices` row, written with
/// `POST /api/os/devices/:id`). Before the phone is registered (the person has
/// not allowed notifications yet) there is nothing to switch.
class NotificationsPage extends ConsumerWidget {
  const NotificationsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = ref.watch(currentDeviceIdProvider);
    return SubPage(
      title: 'Notifications',
      onRefresh: id == null ? null : () async => ref.read(liveRefreshProvider.notifier).refreshAll(),
      children: [id == null ? const _NotSetUp() : _DevicePrefs(deviceId: id)],
    );
  }
}

/// The phone is not registered for notifications: offer to turn them on, at
/// any time (also after "Not now" or a refusal in the phone's Settings).
class _NotSetUp extends ConsumerStatefulWidget {
  const _NotSetUp();

  @override
  ConsumerState<_NotSetUp> createState() => _NotSetUpState();
}

class _NotSetUpState extends ConsumerState<_NotSetUp> {
  var _busy = false;
  String? _note;

  Future<void> _turnOn() async {
    setState(() {
      _busy = true;
      _note = null;
    });
    final outcome = await ref.read(pushServiceProvider).turnOn();
    if (!mounted) return;
    setState(() {
      _busy = false;
      _note = switch (outcome) {
        TurnOnOutcome.registered => null,
        TurnOnOutcome.notRegistered => "Notifications are allowed. This phone will be set up the next time it can reach CouncilGPT.",
        TurnOnOutcome.refused => 'Notifications stay off. You can turn them on here at any time.',
        TurnOnOutcome.openedSettings => 'In Settings, open Notifications and turn on Allow Notifications, then come back.',
        TurnOnOutcome.unavailable => 'Notifications are not available with this server.',
      };
    });
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return ValueListenableBuilder<bool>(
      valueListenable: ref.watch(pushServiceProvider).offerable,
      builder: (context, canTurnOn, _) => _body(text, canTurnOn),
    );
  }

  Widget _body(AppText text, bool canTurnOn) {
    return EmptyState(
      icon: Icons.notifications_off_outlined,
      title: 'Notifications are off on this phone',
      body: canTurnOn
          ? 'Turn them on to hear when an approval, a reply from Lisa or a deadline needs you. You then choose here which ones this phone gets.'
          : 'Notifications are not available with this server.',
      action: !canTurnOn
          ? null
          : Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                SizedBox(
                  height: kDecisionButtonHeight,
                  child: FilledButton(
                    onPressed: _busy ? null : _turnOn,
                    child: const Text('Turn on notifications'),
                  ),
                ),
                if (_note != null) ...[
                  const SizedBox(height: Space.stack),
                  Semantics(liveRegion: true, child: Text(_note!, textAlign: TextAlign.center, style: text.meta.copyWith(height: 1.4))),
                ],
              ],
            ),
    );
  }
}

class _DevicePrefs extends ConsumerStatefulWidget {
  const _DevicePrefs({required this.deviceId});

  final String deviceId;

  @override
  ConsumerState<_DevicePrefs> createState() => _DevicePrefsState();
}

class _DevicePrefsState extends ConsumerState<_DevicePrefs> {
  /// Changes sent but not yet back from the server: shown at once.
  final _pending = <String, Object>{};
  final _busy = <String>{};

  Future<void> _send(String key, Object value, Map<String, Object> body) async {
    setState(() {
      _pending[key] = value;
      _busy.add(key);
    });
    try {
      await ref.read(osApiProvider).post<Object?>('/devices/${Uri.encodeComponent(widget.deviceId)}', body);
      // The row may already say so (its update arrived before this reply).
      final r = ref.read(liveRecordProvider(LiveRecordQuery('devices', widget.deviceId))).value;
      if (mounted && r != null && _agrees(Device.fromRecord(r), key, value)) setState(() => _pending.remove(key));
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() => _pending.remove(key));
      showApiError(context, e, fallback: 'Not changed. Try again.');
    } finally {
      if (mounted) setState(() => _busy.remove(key));
    }
  }

  void _setKind(String key, bool on) => _send(key, on, {
    'prefs': {key: on},
  });

  void _setPush(bool on) => _send('push_enabled', on, {'push_enabled': on});

  void _setMuted(List<String> ids) => _send('muted_matters', ids, {
    'prefs': {'muted_matters': ids},
  });

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final firm = ref.watch(firmProvider);
    final features = firm?.features ?? const FirmFeatures();
    final india = ref.watch(indiaSiteProvider);
    final query = LiveRecordQuery('devices', widget.deviceId);
    // Each new row from the server settles what was waiting for it: a change it
    // agrees with, or one whose request has finished, is no longer shown over it.
    ref.listen(liveRecordProvider(query), (_, next) {
      final r = next.value;
      if (r == null || _pending.isEmpty) return;
      final d = Device.fromRecord(r);
      setState(() => _pending.removeWhere((k, v) => !_busy.contains(k) || _agrees(d, k, v)));
    });
    final async = ref.watch(liveRecordProvider(query));
    final record = async.value;
    if (record == null && !async.hasError) return const SkeletonList(count: 4, padding: EdgeInsets.zero);
    if (record == null) {
      final e = async.error;
      // The row is gone (the phone's token moved to someone else, or it was removed): as if never set up.
      if (e is ApiError && e.isNotFound) return const _NotSetUp();
      return ErrorState(
        title: "Couldn't load this phone's notifications",
        message: e is ApiError ? e.message : null,
        onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
      );
    }
    final device = Device.fromRecord(record);
    final pushOn = (_pending['push_enabled'] as bool?) ?? device.pushEnabled;
    final muted = (_pending['muted_matters'] as List<String>?) ?? device.prefs.mutedMatters;
    final names = {for (final m in ref.watch(shellMattersProvider).all.values) m.id: m.name};

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsGroup(
          children: [
            SwitchRow(
              title: 'Notifications on this phone',
              subtitle: pushOn ? 'This phone gets the notices switched on below.' : 'This phone gets no notices.',
              value: pushOn,
              onChanged: _busy.contains('push_enabled') ? null : _setPush,
            ),
          ],
        ),
        SettingsGroup(
          title: 'Tell me about',
          children: [
            for (final k in noticeKinds)
              if (k.shownFor(features, india: india))
                SwitchRow(
                  title: k.title,
                  subtitle: k.subtitle,
                  value: (_pending[k.key] as bool?) ?? _prefOf(device.prefs, k.key),
                  onChanged: !pushOn || _busy.contains(k.key) ? null : (v) => _setKind(k.key, v),
                ),
          ],
        ),
        SettingsGroup(
          title: 'Muted ${terms.matters}',
          footer: 'No notices about a muted ${terms.matter} on this phone. Everything still shows in the app.',
          children: [
            for (final id in muted)
              ListRow(
                title: names[id] ?? 'A ${terms.matter} you no longer see',
                serifTitle: true,
                divider: false,
                trailing: TextButton(
                  onPressed: _busy.contains('muted_matters') ? null : () => _setMuted([for (final m in muted) if (m != id) m]),
                  child: const Text('Unmute'),
                ),
              ),
            ListRow(
              title: 'Mute a ${terms.matter}',
              leading: Icon(Icons.notifications_paused_outlined, size: 22, color: status.mutedFg),
              divider: false,
              chevron: true,
              onTap: _busy.contains('muted_matters') || !pushOn ? null : () => _pickMatter(muted),
            ),
          ],
        ),
        Text(
          firm?.pushShowMatter == true
              ? "Your firm shows a ${terms.matter}'s short reference in notifications. Nothing else about a ${terms.matter}, client or document is ever included."
              : 'Notifications only say that something needs you. They never name a ${terms.matter}, client or document.',
          style: text.meta.copyWith(height: 1.45),
        ),
      ],
    );
  }

  Future<void> _pickMatter(List<String> muted) async {
    final open = ref.read(shellMattersProvider).live.where((m) => !muted.contains(m.id)).toList();
    final picked = await AppSheet.show<String>(
      context,
      title: 'Mute a ${terms.matter}',
      useRootNavigator: true,
      child: Builder(
        builder: (sheet) {
          final text = AppText.of(sheet);
          if (open.isEmpty) return Padding(padding: const EdgeInsets.all(16), child: Text('No other open ${terms.matters}.', style: text.meta));
          return ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(sheet).height * 0.6),
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final m in open)
                  ListRow(
                    title: m.name,
                    subtitle: m.number.isEmpty ? null : m.number,
                    serifTitle: true,
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                    onTap: () => Navigator.of(sheet).pop(m.id),
                  ),
              ],
            ),
          );
        },
      ),
    );
    if (picked == null || !mounted) return;
    _setMuted([...muted, picked]);
  }
}

bool _sameIds(List<String> a, List<String> b) => a.length == b.length && a.toSet().containsAll(b);

/// The device row already holds [value] for [key].
bool _agrees(Device d, String key, Object value) => switch (key) {
  'push_enabled' => d.pushEnabled == value,
  'muted_matters' => _sameIds(d.prefs.mutedMatters, value as List<String>),
  _ => _prefOf(d.prefs, key) == value,
};
