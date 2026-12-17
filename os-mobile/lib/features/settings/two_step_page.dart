import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../ui/pill.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../auth/auth_widgets.dart' show CodeEntry;
import '../auth/authenticator_setup_screen.dart' show groupKey, otpauthLauncherProvider;
import 'settings_common.dart';

const _api = '/auth/two-factor';

/// Two-step sign-in (`/api/os/auth/two-factor`): an authenticator code after
/// the password or email code. Turning it off, moving it to a new phone and new
/// recovery codes all need a current code. The firm can require it.
class TwoStepPage extends ConsumerStatefulWidget {
  const TwoStepPage({super.key});

  @override
  ConsumerState<TwoStepPage> createState() => _TwoStepPageState();
}

enum _Then { phone, codes, off }

class _TwoStepPageState extends ConsumerState<TwoStepPage> {
  final _load = GlobalKey<ApiLoadState<Map<String, dynamic>>>();

  /// What is on screen instead of the status: setting up, proving, or new codes.
  ({String secret, String uri})? _setup;
  _Then? _prove;
  List<String>? _codes;
  var _busy = false;
  String? _error;
  int _attempts = 0;

  OsApi get _osApi => ref.read(osApiProvider);

  void _reset() {
    setState(() {
      _setup = null;
      _prove = null;
      _codes = null;
      _error = null;
      _busy = false;
    });
    unawaited(_load.currentState?.reload());
  }

  Future<void> _run(Future<void> Function() work) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await work();
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _attempts++;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  ({String secret, String uri}) _enrolled(Map<String, dynamic> r) => (secret: '${r['secret'] ?? ''}', uri: '${r['uri'] ?? ''}');

  Future<void> _turnOn() => _run(() async {
    final r = await _osApi.post<Map<String, dynamic>>(_api, {'action': 'enroll'});
    if (mounted) setState(() => _setup = _enrolled(r));
  });

  Future<void> _confirm(String code) => _run(() async {
    final r = await _osApi.post<Map<String, dynamic>>(_api, {'action': 'confirm', 'code': code});
    if (!mounted) return;
    AppToast.show(context, 'Two-step sign-in is on', tone: ToastTone.success);
    setState(() {
      _setup = null;
      _codes = [for (final c in (r['recovery_codes'] as List? ?? const [])) '$c'];
    });
  });

  Future<void> _proved({String? code, String? recovery}) => _run(() async {
    final proof = {'code': ?code, 'recovery': ?recovery};
    switch (_prove!) {
      case _Then.phone:
        final r = await _osApi.post<Map<String, dynamic>>(_api, {'action': 'enroll', ...proof});
        if (mounted) {
          setState(() {
            _prove = null;
            _setup = _enrolled(r);
          });
        }
      case _Then.codes:
        if (code == null) throw const ApiError(ApiErrorKind.validation, 'Use a code from the app to make new recovery codes.');
        final r = await _osApi.post<Map<String, dynamic>>(_api, {'action': 'recovery', 'code': code});
        if (mounted) {
          setState(() {
            _prove = null;
            _codes = [for (final c in (r['recovery_codes'] as List? ?? const [])) '$c'];
          });
        }
      case _Then.off:
        await _osApi.post<Object?>(_api, {'action': 'disable', ...proof});
        if (!mounted) return;
        AppToast.show(context, 'Two-step sign-in is off', tone: ToastTone.success);
        _reset();
    }
  });

  @override
  Widget build(BuildContext context) {
    final List<Widget> body;
    if (_codes != null) {
      body = [_CodesView(codes: _codes!, onDone: _reset)];
    } else if (_setup != null) {
      body = [
        _SetupView(setup: _setup!, busy: _busy, error: _error, attempts: _attempts, onCode: _confirm),
        const SizedBox(height: Space.stack),
        TextButton(onPressed: _busy ? null : _reset, child: const Text('Cancel')),
      ];
    } else if (_prove != null) {
      body = [
        _ProveView(
          then: _prove!,
          busy: _busy,
          error: _error,
          attempts: _attempts,
          onCode: (c) => _proved(code: c),
          onRecovery: _prove == _Then.codes ? null : (r) => _proved(recovery: r),
        ),
        const SizedBox(height: Space.stack),
        TextButton(onPressed: _busy ? null : _reset, child: const Text('Cancel')),
      ];
    } else {
      body = [
        ApiLoad<Map<String, dynamic>>(
          key: _load,
          load: (api) => api.get<Map<String, dynamic>>(_api),
          errorTitle: "Couldn't load two-step sign-in",
          builder: (context, s, _) => _StatusView(
            enabled: s['enabled'] == true,
            required: s['required'] == true,
            left: (s['recovery_left'] as num?)?.toInt() ?? 0,
            busy: _busy,
            error: _error,
            onTurnOn: _turnOn,
            onProve: (then) => setState(() {
              _prove = then;
              _error = null;
            }),
          ),
        ),
      ];
    }
    return SubPage(title: 'Two-step sign-in', children: body);
  }
}

class _StatusView extends StatelessWidget {
  const _StatusView({
    required this.enabled,
    required this.required,
    required this.left,
    required this.busy,
    required this.error,
    required this.onTurnOn,
    required this.onProve,
  });

  final bool enabled;
  final bool required;
  final int left;
  final bool busy;
  final String? error;
  final VoidCallback onTurnOn;
  final void Function(_Then then) onProve;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('A code from your phone after your password or email code.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        if (required && !enabled)
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: status.runSoft, borderRadius: BorderRadius.circular(8)),
            child: Text('Your firm requires two-step sign-in. Turn it on now, or you will be asked at your next sign-in.', style: text.body),
          ),
        SettingsGroup(
          children: [
            GroupBody(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text('Authenticator app', style: text.body.weight(500)),
                      Pill(label: enabled ? 'On' : 'Off', tone: enabled ? Tone.ok : Tone.muted),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    enabled
                        ? '$left recovery code${left == 1 ? '' : 's'} left${required ? ' · Required by your firm' : ''}'
                        : 'A code from your phone each time you sign in.',
                    style: text.meta,
                  ),
                  FormError(error),
                  const SizedBox(height: 16),
                  if (!enabled)
                    ActionButton(label: 'Turn on', busy: busy, onPressed: onTurnOn)
                  else ...[
                    ActionButton(label: 'New phone', outlined: true, onPressed: () => onProve(_Then.phone)),
                    const SizedBox(height: 8),
                    ActionButton(label: 'New recovery codes', outlined: true, onPressed: () => onProve(_Then.codes)),
                    if (!required) ...[
                      const SizedBox(height: 8),
                      TextButton(onPressed: () => onProve(_Then.off), child: const Text('Turn off')),
                    ],
                  ],
                ],
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _SetupView extends ConsumerWidget {
  const _SetupView({required this.setup, required this.busy, required this.error, required this.attempts, required this.onCode});

  final ({String secret, String uri}) setup;
  final bool busy;
  final String? error;
  final int attempts;
  final ValueChanged<String> onCode;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('1. Open your authenticator app', style: text.body.weight(500)),
        const SizedBox(height: 4),
        Text('Google Authenticator, Microsoft Authenticator or 1Password all work.', style: text.meta),
        const SizedBox(height: 8),
        ActionButton(
          label: 'Open in authenticator app',
          outlined: true,
          icon: Icons.open_in_new_rounded,
          onPressed: setup.uri.isEmpty
              ? null
              : () async {
                  final opened = await ref.read(otpauthLauncherProvider)(Uri.parse(setup.uri));
                  if (!opened && context.mounted) {
                    AppToast.show(context, 'No authenticator app found on this phone. Copy the key and add it by hand.', tone: ToastTone.error);
                  }
                },
        ),
        const SizedBox(height: 20),
        Text('2. Or type this key into it', style: text.body.weight(500)),
        const SizedBox(height: 8),
        Container(
          padding: const EdgeInsets.fromLTRB(14, 6, 6, 6),
          decoration: BoxDecoration(color: status.paper, border: Border.all(color: status.border), borderRadius: BorderRadius.circular(8)),
          child: Row(
            children: [
              Expanded(
                child: Semantics(
                  label: 'Setup key, ${setup.secret.split('').join(' ')}',
                  excludeSemantics: true,
                  child: SelectableText(groupKey(setup.secret), style: text.mono.copyWith(fontSize: 14, height: 1.5)),
                ),
              ),
              TextButton.icon(
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: setup.secret));
                  if (context.mounted) AppToast.show(context, 'Key copied', tone: ToastTone.success);
                },
                icon: const Icon(Icons.copy_rounded, size: 16),
                label: const Text('Copy'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        Text('3. Enter the 6-digit code it shows', style: text.body.weight(500)),
        const SizedBox(height: 8),
        CodeEntry(
          label: 'Code from the app',
          buttonLabel: 'Turn on two-step sign-in',
          busy: busy,
          error: error,
          resetSignal: attempts,
          autofocus: false,
          onSubmit: onCode,
        ),
      ],
    );
  }
}

class _ProveView extends StatefulWidget {
  const _ProveView({required this.then, required this.busy, required this.error, required this.attempts, required this.onCode, this.onRecovery});

  final _Then then;
  final bool busy;
  final String? error;
  final int attempts;
  final ValueChanged<String> onCode;

  /// Null where only an app code will do (new recovery codes).
  final ValueChanged<String>? onRecovery;

  @override
  State<_ProveView> createState() => _ProveViewState();
}

class _ProveViewState extends State<_ProveView> {
  var _recovery = false;
  final _field = TextEditingController();

  @override
  void dispose() {
    _field.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final label = widget.then == _Then.off ? 'Turn off' : 'Continue';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          switch (widget.then) {
            _Then.phone => 'To move two-step sign-in to a new phone, enter a current code from your authenticator app.',
            _Then.codes => 'To make new recovery codes, enter a current code from your authenticator app. The old codes stop working.',
            _Then.off => 'To turn off two-step sign-in, enter a current code from your authenticator app.',
          },
          style: text.body.copyWith(height: 1.45),
        ),
        const SizedBox(height: 16),
        if (!_recovery)
          CodeEntry(
            label: 'Code from the app',
            buttonLabel: label,
            busy: widget.busy,
            error: widget.error,
            resetSignal: widget.attempts,
            onSubmit: widget.onCode,
          )
        else ...[
          TextField(
            controller: _field,
            enabled: !widget.busy,
            autocorrect: false,
            decoration: const InputDecoration(labelText: 'Recovery code'),
            onChanged: (_) => setState(() {}),
          ),
          FormError(widget.error),
          const SizedBox(height: 16),
          ActionButton(label: label, busy: widget.busy, onPressed: _field.text.trim().isEmpty ? null : () => widget.onRecovery!(_field.text.trim())),
        ],
        if (widget.onRecovery != null)
          TextButton(
            onPressed: widget.busy ? null : () => setState(() => _recovery = !_recovery),
            child: Text(_recovery ? 'Use a code from the app' : 'Use a recovery code instead'),
          ),
      ],
    );
  }
}

class _CodesView extends StatefulWidget {
  const _CodesView({required this.codes, required this.onDone});

  final List<String> codes;
  final VoidCallback onDone;

  @override
  State<_CodesView> createState() => _CodesViewState();
}

class _CodesViewState extends State<_CodesView> {
  var _saved = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final oneColumn = MediaQuery.textScalerOf(context).scale(15) / 15 > 1.3;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Save your recovery codes', style: text.title),
        const SizedBox(height: 6),
        Text('If you lose your phone, each code gets you in once. You will not see them again.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
          decoration: BoxDecoration(color: status.paper, border: Border.all(color: status.border), borderRadius: BorderRadius.circular(12)),
          child: Wrap(
            runSpacing: 10,
            children: [
              for (final c in widget.codes)
                FractionallySizedBox(widthFactor: oneColumn ? 1 : 0.5, child: SelectableText(c, style: text.mono.copyWith(fontSize: 15))),
            ],
          ),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: widget.codes.join('\n')));
              if (context.mounted) AppToast.show(context, 'Recovery codes copied', tone: ToastTone.success);
            },
            icon: const Icon(Icons.copy_rounded, size: 16),
            label: const Text('Copy all'),
          ),
        ),
        CheckboxListTile(
          value: _saved,
          onChanged: (v) => setState(() => _saved = v ?? false),
          title: const Text('I saved them'),
          controlAffinity: ListTileControlAffinity.leading,
          contentPadding: EdgeInsets.zero,
        ),
        const SizedBox(height: 8),
        ActionButton(label: 'Done', onPressed: _saved ? widget.onDone : null),
      ],
    );
  }
}
