import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/terms.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'settings_common.dart';

String _digits(String s) => s.replaceAll(RegExp(r'\D'), '');

/// "+14352666669" or "4352666669" as "(435) 266-6669"; other lengths as typed.
String formatUsPhone(String raw) {
  var d = _digits(raw);
  if (d.length == 11 && d.startsWith('1')) d = d.substring(1);
  if (d.length > 10) d = d.substring(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return '(${d.substring(0, 3)}) ${d.substring(3)}';
  return '(${d.substring(0, 3)}) ${d.substring(3, 6)}-${d.substring(6)}';
}

/// The site's country dial code from `GET /phone` (`dial`): `1` on the US
/// site, `91` on the India site; `1` when the server does not say.
String dialCodeOf(Object? raw) {
  final d = _digits('${raw ?? ''}');
  return d.isEmpty ? '1' : d;
}

/// "98480 22338" for an Indian mobile as it is typed.
String formatIndianPhone(String raw) {
  var d = _digits(raw);
  if (d.length > 10) d = d.substring(0, 10);
  return d.length <= 5 ? d : '${d.substring(0, 5)} ${d.substring(5)}';
}

/// The national number as typed, formatted the site's way.
String formatNational(String raw, String dial) => dial == '91' ? formatIndianPhone(raw) : formatUsPhone(raw);

/// A stored number for reading: `+1 (435) 266-6669`, `+91 98480 22338`.
String prettyPhoneNumber(String? e164) {
  if (e164 == null || e164.isEmpty) return '';
  final d = _digits(e164);
  if (d.length == 12 && d.startsWith('91')) return '+91 ${formatIndianPhone(d.substring(2))}';
  if (d.length == 11 && d.startsWith('1') || d.length == 10) return '+1 ${formatUsPhone(d)}';
  return e164.startsWith('+') ? e164 : '+$d';
}

String _pretty(String? e164) => prettyPhoneNumber(e164);

/// Phone line (`/api/os/phone`): the number Lisa answers, the lawyer's verified
/// mobile and the phone PIN.
class PhoneLinePage extends ConsumerStatefulWidget {
  const PhoneLinePage({super.key});

  @override
  ConsumerState<PhoneLinePage> createState() => _PhoneLinePageState();
}

class _PhoneLinePageState extends ConsumerState<PhoneLinePage> {
  final _load = GlobalKey<ApiLoadState<Map<String, dynamic>>>();

  Future<void> _reload() async => _load.currentState?.reload();

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return SubPage(
      title: 'Phone line',
      onRefresh: _reload,
      children: [
        ApiLoad<Map<String, dynamic>>(
          key: _load,
          load: (api) => api.get<Map<String, dynamic>>('/phone'),
          errorTitle: "Couldn't load the phone line",
          builder: (context, s, reload) {
            if (s['enabled'] != true) return Text('The phone line is not set up on this site yet.', style: text.body);
            final line = s['line'] as String?;
            final phone = s['phone'] as String?;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SettingsGroup(
                  children: [
                    GroupBody(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Call Lisa at', style: text.meta),
                          const SizedBox(height: 2),
                          InkWell(
                            onTap: line == null ? null : () => launchUrl(Uri.parse('tel:$line')),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(vertical: 4),
                              child: Text(_pretty(line), style: text.title.copyWith(fontSize: 22)),
                            ),
                          ),
                          Text('From your verified mobile: ${terms.matters}, deadlines, approvals, drafts and call backs.', style: text.meta),
                        ],
                      ),
                    ),
                  ],
                ),
                if (s['voiceOn'] == false)
                  Container(
                    margin: const EdgeInsets.only(bottom: 16),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: status.judgmentSoft, borderRadius: BorderRadius.circular(8)),
                    child: Text(
                      'Lisa voice is off for your firm, so calls are not answered yet. An admin can turn it on in Admin, Model governance.',
                      style: text.body.copyWith(color: status.judgment),
                    ),
                  ),
                _NumberCard(phone: phone, consent: '${s['consent'] ?? ''}', dial: dialCodeOf(s['dial']), onChange: reload),
                if (phone != null && phone.isNotEmpty) _PinCard(has: s['pin'] == true, onChange: reload),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _NumberCard extends ConsumerStatefulWidget {
  const _NumberCard({required this.phone, required this.consent, required this.onChange, this.dial = '1'});

  final String? phone;
  final String consent;

  /// The site's country dial code, without the plus (`1`, `91`).
  final String dial;
  final Future<void> Function() onChange;

  @override
  ConsumerState<_NumberCard> createState() => _NumberCardState();
}

class _NumberCardState extends ConsumerState<_NumberCard> {
  late var _editing = widget.phone == null || widget.phone!.isEmpty;
  final _number = TextEditingController();
  final _code = TextEditingController();
  var _consent = false;
  ({String id, String phone})? _pending;
  var _busy = false;
  String? _error;
  var _wait = 0;
  Timer? _tick;

  OsApi get _api => ref.read(osApiProvider);

  @override
  void dispose() {
    _number.dispose();
    _code.dispose();
    _tick?.cancel();
    super.dispose();
  }

  String get _national {
    final dial = widget.dial;
    var d = _digits(_number.text);
    if (d.length == 10 + dial.length && d.startsWith(dial)) d = d.substring(dial.length);
    // A trunk 0 in front of an Indian mobile.
    if (dial == '91' && d.length == 11 && d.startsWith('0')) d = d.substring(1);
    return d;
  }

  Future<void> _go(Future<void> Function() work) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await work();
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _call() => _go(() async {
    final r = await _api.post<Map<String, dynamic>>('/phone', {'action': 'call', 'phone': '+${widget.dial}$_national', 'consent': true});
    if (!mounted) return;
    _tick?.cancel();
    setState(() {
      _pending = (id: '${r['id']}', phone: '${r['phone'] ?? '+${widget.dial}$_national'}');
      _code.clear();
      _wait = 45;
    });
    _tick = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted || _wait <= 1) t.cancel();
      if (mounted) setState(() => _wait = _wait > 0 ? _wait - 1 : 0);
    });
  });

  Future<void> _confirm() => _go(() async {
    await _api.post<Object?>('/phone', {'action': 'confirm', 'id': _pending!.id, 'code': _code.text});
    if (!mounted) return;
    AppToast.show(context, 'Number verified', tone: ToastTone.success);
    setState(() {
      _pending = null;
      _editing = false;
    });
    await widget.onChange();
  });

  Future<void> _remove() async {
    final yes = await confirmAction(
      context,
      title: 'Remove this number?',
      body: 'Lisa will not answer calls from it or call you back on it until you verify a number again.',
      confirm: 'Remove',
      destructive: true,
    );
    if (!yes || !mounted) return;
    await _go(() async {
      await _api.delete<Object?>('/phone');
      if (!mounted) return;
      AppToast.show(context, 'Number removed', tone: ToastTone.success);
      setState(() => _editing = true);
      await widget.onChange();
    });
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final phone = widget.phone;
    if (phone != null && phone.isNotEmpty && !_editing) {
      return SettingsGroup(
        title: 'Your mobile',
        children: [
          GroupBody(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(_pretty(phone), style: text.body.weight(500)),
                Text('Verified. Call backs go only to this number.', style: text.meta),
                FormError(_error),
                const SizedBox(height: Space.stack),
                Wrap(
                  spacing: 8,
                  children: [
                    OutlinedButton(onPressed: _busy ? null : () => setState(() => _editing = true), child: const Text('Change')),
                    TextButton(onPressed: _busy ? null : _remove, child: const Text('Remove')),
                  ],
                ),
              ],
            ),
          ),
        ],
      );
    }
    final pending = _pending;
    if (pending != null) {
      return SettingsGroup(
        title: 'Your mobile',
        children: [
          GroupBody(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Lisa is calling ${_pretty(pending.phone)} now and will read you a 6-digit code.', style: text.body),
                const SizedBox(height: Space.stack),
                TextField(
                  controller: _code,
                  enabled: !_busy,
                  keyboardType: TextInputType.number,
                  autofillHints: const [AutofillHints.oneTimeCode],
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
                  onChanged: (_) => setState(() {}),
                  style: text.mono.copyWith(fontSize: 20, letterSpacing: 6),
                  decoration: const InputDecoration(labelText: 'The 6-digit code'),
                ),
                FormError(_error),
                const SizedBox(height: Space.stack),
                ActionButton(label: 'Verify', busy: _busy, onPressed: _code.text.length == 6 ? _confirm : null),
                const SizedBox(height: 4),
                Wrap(
                  spacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (_wait > 0)
                      Text('Call again in ${_wait}s', style: text.meta)
                    else
                      TextButton(onPressed: _busy ? null : _call, child: const Text('Call me again')),
                    TextButton(onPressed: _busy ? null : () => setState(() => _pending = null), child: const Text('Change number')),
                  ],
                ),
              ],
            ),
          ),
        ],
      );
    }
    final ready = _national.length == 10 && _consent && !_busy;
    return SettingsGroup(
      title: 'Your mobile',
      children: [
        GroupBody(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: _number,
                enabled: !_busy,
                keyboardType: TextInputType.phone,
                autofillHints: const [AutofillHints.telephoneNumberNational],
                onChanged: (v) {
                  final f = formatNational(v, widget.dial);
                  if (f != v) _number.value = TextEditingValue(text: f, selection: TextSelection.collapsed(offset: f.length));
                  setState(() {});
                },
                decoration: InputDecoration(
                  labelText: 'Your mobile number',
                  prefixText: widget.dial == '1' ? 'US +1  ' : (widget.dial == '91' ? 'IN +91  ' : '+${widget.dial}  '),
                  hintText: widget.dial == '91' ? '98480 22338' : '(206) 555-0100',
                ),
              ),
              const SizedBox(height: 4),
              Text('Lisa calls once and reads you a 6-digit code.', style: text.meta),
              const SizedBox(height: 8),
              CheckboxListTile(
                value: _consent,
                onChanged: _busy ? null : (v) => setState(() => _consent = v ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
                title: Text(widget.consent, style: text.meta.copyWith(height: 1.4)),
              ),
              FormError(_error),
              const SizedBox(height: Space.stack),
              ActionButton(label: 'Call me with a code', busy: _busy, onPressed: ready ? _call : null),
              if (phone != null && phone.isNotEmpty) TextButton(onPressed: () => setState(() => _editing = false), child: const Text('Cancel')),
            ],
          ),
        ),
      ],
    );
  }
}

class _PinCard extends ConsumerStatefulWidget {
  const _PinCard({required this.has, required this.onChange});

  final bool has;
  final Future<void> Function() onChange;

  @override
  ConsumerState<_PinCard> createState() => _PinCardState();
}

class _PinCardState extends ConsumerState<_PinCard> {
  late var _open = !widget.has;
  final _pin = TextEditingController();
  final _again = TextEditingController();
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _pin.dispose();
    _again.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(osApiProvider).post<Object?>('/phone', {'action': 'pin', 'pin': _pin.text});
      if (!mounted) return;
      AppToast.show(context, 'Phone PIN saved', tone: ToastTone.success);
      setState(() {
        _open = false;
        _pin.clear();
        _again.clear();
      });
      await widget.onChange();
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    if (!_open) {
      return SettingsGroup(
        title: 'Phone PIN',
        children: [
          GroupBody(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Set. Asked before Lisa reads ${terms.matter} details or acts.', style: text.body),
                const SizedBox(height: Space.stack),
                Align(alignment: Alignment.centerLeft, child: OutlinedButton(onPressed: () => setState(() => _open = true), child: const Text('Change'))),
              ],
            ),
          ),
        ],
      );
    }
    final valid = RegExp(r'^\d{4,6}$').hasMatch(_pin.text) && _pin.text == _again.text;
    InputDecoration field(String label) => InputDecoration(labelText: label, counterText: '');
    return SettingsGroup(
      title: 'Phone PIN',
      children: [
        GroupBody(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Asked when you call, before Lisa reads ${terms.matter} details or acts. Her call backs never need it.', style: text.meta.copyWith(height: 1.4)),
              const SizedBox(height: Space.stack),
              for (final (c, label) in [(_pin, 'PIN (4 to 6 digits)'), (_again, 'Again')]) ...[
                TextField(
                  controller: c,
                  enabled: !_busy,
                  obscureText: true,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  onChanged: (_) => setState(() {}),
                  decoration: field(label),
                ),
                const SizedBox(height: 8),
              ],
              FormError(_error),
              const SizedBox(height: 8),
              ActionButton(label: 'Save PIN', busy: _busy, onPressed: valid && !_busy ? _save : null),
              if (widget.has) TextButton(onPressed: () => setState(() => _open = false), child: const Text('Cancel')),
            ],
          ),
        ),
      ],
    );
  }
}
