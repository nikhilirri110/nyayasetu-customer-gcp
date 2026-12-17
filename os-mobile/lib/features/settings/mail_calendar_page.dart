import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../ui/pill.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'settings_common.dart';

const _vendorName = {'google': 'Google', 'microsoft': 'Microsoft'};
const _vendorHint = {'google': 'Gmail and Google Calendar', 'microsoft': 'Outlook and Microsoft 365 calendar'};
const _featureLabel = {'mail': 'Mail', 'calendar': 'Calendar', 'calendar_write': 'Adds events', 'drive': 'Drive'};

/// Mail and calendar (`/api/os/connectors`): the lawyer's own Google or
/// Microsoft mailbox and calendar. Connecting signs in on the vendor's page in
/// the phone's browser; the list loads again when the app comes back.
class MailCalendarPage extends ConsumerStatefulWidget {
  const MailCalendarPage({super.key});

  @override
  ConsumerState<MailCalendarPage> createState() => _MailCalendarPageState();
}

class _MailCalendarPageState extends ConsumerState<MailCalendarPage> {
  final _load = GlobalKey<ApiLoadState<Map<String, dynamic>>>();
  late final AppLifecycleListener _lifecycle;

  /// A vendor's sign-in page is open in the browser.
  var _awaitingReturn = false;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onResume: () => unawaited(_back()));
  }

  /// Back from the browser: load the list again. The page keeps waiting for
  /// the sign-in until a reload actually gets through (a resume can come before
  /// the network is back).
  Future<void> _back() async {
    if (!_awaitingReturn) return;
    final ok = await _load.currentState?.reload() ?? false;
    if (ok) _awaitingReturn = false;
  }

  Future<void> _refresh() async {
    final ok = await _load.currentState?.reload() ?? false;
    if (ok) _awaitingReturn = false;
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return SubPage(
      title: 'Mail and calendar',
      onRefresh: _refresh,
      children: [
        Text('Connect your own mailbox and calendar.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        ApiLoad<Map<String, dynamic>>(
          key: _load,
          load: (api) => api.get<Map<String, dynamic>>('/connectors'),
          errorTitle: "Couldn't load your connections",
          builder: (context, data, reload) {
            final firm = (data['firm'] as Map?) ?? const {};
            final vendors = (data['vendors'] as Map?) ?? const {};
            if (firm['mail'] != true && firm['calendar'] != true) {
              return Text('Turned off for your firm. An admin can turn on Email triage or Calendar in Admin, Model governance.', style: text.body);
            }
            final available = [for (final v in ['google', 'microsoft']) if (vendors[v] == true) v];
            if (available.isEmpty) return Text('Connections are not set up on this site yet.', style: text.body);
            final conns = (data['connectors'] as List? ?? const []).whereType<Map>().toList();
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final v in available)
                  if (conns.where((c) => c['vendor'] == v).firstOrNull case final c?)
                    _Connected(c: c, onChange: reload)
                  else
                    _Connect(
                      vendor: v,
                      firm: firm,
                      // Only once the browser really opened is there a return to wait for.
                      onOpened: () => _awaitingReturn = true,
                    ),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _Connected extends ConsumerStatefulWidget {
  const _Connected({required this.c, required this.onChange});

  final Map c;
  final Future<void> Function() onChange;

  @override
  ConsumerState<_Connected> createState() => _ConnectedState();
}

class _ConnectedState extends ConsumerState<_Connected> {
  String? _busy;

  Future<void> _sync() async {
    setState(() => _busy = 'sync');
    try {
      await ref.read(osApiProvider).patch<Object?>('/connectors/${Uri.encodeComponent('${widget.c['id']}')}', {'action': 'sync'});
      if (mounted) AppToast.show(context, 'Checking now. New mail and events show up in a minute.', tone: ToastTone.success);
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _off() async {
    final vendor = '${widget.c['vendor']}';
    final name = _vendorName[vendor] ?? vendor;
    final email = '${widget.c['account_email'] ?? ''}';
    final yes = await confirmAction(
      context,
      title: 'Disconnect $name?',
      body:
          'Lisa stops reading ${email.isEmpty ? 'this account' : email} and removes her copy of its triage and calendar. Documents you imported stay in their matters. ${vendor == 'google' ? 'Access is revoked at Google too.' : 'Also remove CouncilGPT at account.microsoft.com (personal) or myapps.microsoft.com (work).'}',
      confirm: 'Disconnect',
      destructive: true,
    );
    if (!yes || !mounted) return;
    setState(() => _busy = 'off');
    try {
      await ref.read(osApiProvider).delete<Object?>('/connectors/${Uri.encodeComponent('${widget.c['id']}')}');
      if (mounted) AppToast.show(context, '$name disconnected', tone: ToastTone.success);
      await widget.onChange();
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = widget.c;
    final vendor = '${c['vendor']}';
    final features = [for (final f in (c['features'] as List? ?? const [])) '$f'];
    final hasMail = features.contains('mail');
    final hasCal = features.contains('calendar') || features.contains('calendar_write');
    final lastError = '${c['last_error'] ?? ''}';
    final needsReconnect = c['status'] == 'needs_reconnect';
    final trouble = needsReconnect || c['status'] == 'error' || lastError.isNotEmpty;
    String checked(String key, String what) {
      final at = '${c[key] ?? ''}';
      return '$what ${at.isEmpty ? 'not checked yet' : 'checked ${relTime(at)}'}';
    }

    final sync = [if (hasMail) checked('last_mail_sync', 'mail'), if (hasCal) checked('last_cal_sync', 'calendar')].join(' · ');
    return SettingsGroup(
      title: _vendorName[vendor] ?? vendor,
      children: [
        GroupBody(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('${c['account_email'] ?? ''}'.isEmpty ? (_vendorName[vendor] ?? vendor) : '${c['account_email']}', style: text.body.weight(500)),
              if (sync.isNotEmpty) Text(sync[0].toUpperCase() + sync.substring(1), style: text.meta),
              const SizedBox(height: 8),
              Wrap(spacing: 6, runSpacing: 6, children: [for (final f in features) Pill(label: _featureLabel[f] ?? f)]),
              if (trouble)
                Container(
                  margin: const EdgeInsets.only(top: 12),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(color: status.judgmentSoft, borderRadius: BorderRadius.circular(8)),
                  child: Text(
                    needsReconnect
                        ? (lastError.isEmpty ? 'This connection ended. Disconnect and connect again.' : lastError)
                        : (lastError.isEmpty ? 'The last check failed. Lisa tries again shortly.' : lastError),
                    style: text.body,
                  ),
                ),
              const SizedBox(height: Space.stack),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: _busy != null || needsReconnect ? null : _sync,
                    icon: const Icon(Icons.refresh_rounded, size: 18),
                    label: const Text('Check now'),
                  ),
                  TextButton.icon(
                    onPressed: _busy != null ? null : _off,
                    icon: const Icon(Icons.link_off_rounded, size: 18),
                    label: const Text('Disconnect'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Connect extends ConsumerStatefulWidget {
  const _Connect({required this.vendor, required this.firm, required this.onOpened});

  final String vendor;
  final Map firm;
  final VoidCallback onOpened;

  @override
  ConsumerState<_Connect> createState() => _ConnectState();
}

class _ConnectState extends ConsumerState<_Connect> {
  late var _mail = widget.firm['mail'] == true;
  late var _cal = widget.firm['calendar'] == true;
  var _write = false;
  var _days = 0;
  late var _drive = widget.vendor == 'google' && widget.firm['drive'] == true;
  var _busy = false;

  List<String> get _features => [
    if (_mail && widget.firm['mail'] == true) 'mail',
    if (_cal && widget.firm['calendar'] == true) _write ? 'calendar_write' : 'calendar',
    if (_drive && widget.vendor == 'google' && widget.firm['drive'] == true) 'drive',
  ];

  Future<void> _connect() async {
    setState(() => _busy = true);
    try {
      final r = await ref.read(osApiProvider).post<Map<String, dynamic>>('/connectors', {
        'vendor': widget.vendor,
        'features': _features,
        'backfill_days': _mail ? _days : 0,
      });
      if (!mounted) return;
      final opened = await openExternal(context, ref, '${r['url'] ?? ''}');
      if (opened) widget.onOpened();
      if (opened && mounted) {
        AppToast.show(context, 'Finish signing in to ${_vendorName[widget.vendor]} in your browser, then come back here.');
      }
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e, fallback: 'Could not start connecting.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _check(String title, String body, bool value, ValueChanged<bool> onChanged, {bool indent = false}) => Padding(
    padding: EdgeInsets.only(left: indent ? 24 : 0),
    child: CheckboxListTile(
      value: value,
      onChanged: _busy ? null : (v) => onChanged(v ?? false),
      controlAffinity: ListTileControlAffinity.leading,
      contentPadding: EdgeInsets.zero,
      title: Text(title),
      subtitle: Text(body),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final firm = widget.firm;
    final name = _vendorName[widget.vendor]!;
    return SettingsGroup(
      title: name,
      children: [
        GroupBody(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(_vendorHint[widget.vendor]!, style: text.meta),
              const SizedBox(height: 8),
              if (firm['mail'] == true) ...[
                _check('Mail', 'Lisa reads new mail to sort it; she never sends. Replies are saved as drafts for you to send.', _mail, (v) => setState(() => _mail = v)),
                if (_mail)
                  Padding(
                    padding: const EdgeInsets.only(left: 24, bottom: 8),
                    child: DropdownButtonFormField<int>(
                      initialValue: _days,
                      decoration: const InputDecoration(labelText: 'Also sort the last'),
                      items: [for (final d in [0, 3, 7, 14]) DropdownMenuItem(value: d, child: Text(d == 0 ? 'None' : '$d days'))],
                      onChanged: _busy ? null : (v) => setState(() => _days = v ?? 0),
                    ),
                  ),
              ],
              if (firm['calendar'] == true) ...[
                _check('Calendar', 'Read only: your events show next to hearings and deadlines.', _cal, (v) => setState(() => _cal = v)),
                if (_cal)
                  _check('Add events to my calendar', 'Only when you tap Add to my calendar on a hearing or deadline.', _write, (v) => setState(() => _write = v), indent: true),
              ],
              if (widget.vendor == 'google' && firm['drive'] == true)
                _check('Google Drive', 'Only the files you pick to add to a ${terms.matter}. Lisa never sees the rest of your Drive.', _drive, (v) => setState(() => _drive = v)),
              if (widget.vendor == 'google') ...[
                const SizedBox(height: 4),
                Text("Google may show an unverified app warning while CouncilGPT's Google review is pending; choose Advanced, then continue.", style: text.meta),
              ],
              const SizedBox(height: Space.stack),
              ActionButton(label: 'Connect $name', busy: _busy, onPressed: _features.isEmpty ? null : _connect),
            ],
          ),
        ),
      ],
    );
  }
}
