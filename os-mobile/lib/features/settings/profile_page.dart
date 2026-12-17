import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/account_sheet.dart' show roleLabel;
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/me.dart';
import '../../core/pb/pb_client.dart';
import '../../core/pb/secure_auth_store.dart';
import '../../core/site.dart';
import '../../ui/avatar.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import '../auth/auth_controller.dart';
import 'settings_common.dart';

/// Name and title (`POST /api/os/tokens/profile`). The picture is the person's
/// initials, as on the web.
class ProfilePage extends ConsumerStatefulWidget {
  const ProfilePage({super.key});

  @override
  ConsumerState<ProfilePage> createState() => _ProfilePageState();
}

class _ProfilePageState extends ConsumerState<ProfilePage> {
  final _name = TextEditingController();
  final _title = TextEditingController();
  var _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final me = ref.read(meProvider);
    _name.text = me?.name ?? '';
    _title.text = me?.title ?? '';
    _name.addListener(_changed);
    _title.addListener(_changed);
  }

  void _changed() => setState(() {});

  @override
  void dispose() {
    _name.dispose();
    _title.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(osApiProvider).post<Object?>('/tokens/profile', {'name': _name.text.trim(), 'title': _title.text.trim()});
      // The signed-in record carries the name: refresh it so the whole app shows the new one.
      try {
        await refreshPbAuth(ref.read(pbProvider));
      } catch (_) {}
      if (mounted) AppToast.show(context, 'Profile saved', tone: ToastTone.success);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final me = ref.watch(meProvider);
    final dirty = me != null && (_name.text.trim() != me.name || _title.text.trim() != me.title);
    final valid = _name.text.trim().length >= 2;
    return SubPage(
      title: 'Profile',
      children: [
        Row(
          children: [
            Avatar(name: _name.text, initials: me?.avatarInitials, size: 56),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(me?.email ?? '', style: text.body.weight(500)),
                  Text([if (me != null) roleLabel(me.role), if (me != null && me.office.isNotEmpty) me.office].join(' · '), style: text.meta),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 24),
        TextField(
          controller: _name,
          enabled: !_busy,
          textCapitalization: TextCapitalization.words,
          autofillHints: const [AutofillHints.name],
          maxLength: 120,
          decoration: const InputDecoration(labelText: 'Name', counterText: ''),
        ),
        const SizedBox(height: Space.stack),
        TextField(
          controller: _title,
          enabled: !_busy,
          maxLength: 160,
          decoration: const InputDecoration(labelText: 'Title', hintText: 'Partner, Corporate / M&A', counterText: ''),
        ),
        FormError(_error),
        const SizedBox(height: 16),
        ActionButton(label: 'Save', busy: _busy, onPressed: dirty && valid ? _save : null),
        const SizedBox(height: 8),
        Text('Your email and role are set by your firm.', style: text.meta),
      ],
    );
  }
}

/// Change the password (`POST /api/os/tokens/profile`). The server ends every
/// other session and hands this phone a new one.
class PasswordPage extends ConsumerStatefulWidget {
  const PasswordPage({super.key});

  @override
  ConsumerState<PasswordPage> createState() => _PasswordPageState();
}

class _PasswordPageState extends ConsumerState<PasswordPage> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  var _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _current.addListener(() => setState(() {}));
    _next.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await ref.read(osApiProvider).post<Map<String, dynamic>>('/tokens/profile', {'current_password': _current.text, 'new_password': _next.text});
      final token = r['token'];
      final record = r['record'];
      final store = ref.read(authStoreProvider);
      if (token is String && token.isNotEmpty && record is Map<String, dynamic> && store.site == ref.read(siteProvider).baseUrl) {
        store.save(token, RecordModel.fromJson(record));
        if (!mounted) return;
        AppToast.show(context, 'Password changed', tone: ToastTone.success);
        Navigator.of(context).maybePop();
      } else {
        // The old session ended with the old password and no new one came back.
        if (!mounted) return;
        AppToast.show(context, 'Password changed. Sign in again with the new one.', tone: ToastTone.success);
        await ref.read(authControllerProvider.notifier).signOut();
      }
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final ready = _current.text.isNotEmpty && _next.text.length >= 10 && !_busy;
    return SubPage(
      title: 'Password',
      children: [
        Text('Changing it signs you out everywhere else. This phone stays signed in.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        TextField(
          controller: _current,
          enabled: !_busy,
          obscureText: true,
          autofillHints: const [AutofillHints.password],
          decoration: const InputDecoration(labelText: 'Current password'),
        ),
        const SizedBox(height: Space.stack),
        TextField(
          controller: _next,
          enabled: !_busy,
          obscureText: true,
          autofillHints: const [AutofillHints.newPassword],
          onSubmitted: (_) => ready ? _submit() : null,
          decoration: const InputDecoration(labelText: 'New password', helperText: 'At least 10 characters.'),
        ),
        FormError(_error),
        const SizedBox(height: 16),
        ActionButton(label: 'Change password', busy: _busy, onPressed: ready ? _submit : null),
      ],
    );
  }
}
