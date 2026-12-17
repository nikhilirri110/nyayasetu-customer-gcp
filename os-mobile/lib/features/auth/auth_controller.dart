import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/pb/pb_client.dart';
import '../../core/pb/secure_auth_store.dart';
import '../../core/push/device_cleanup.dart';
import '../../core/push/device_id.dart';
import '../../core/site.dart';

/// Where a person is in signing in. The sign-in area shows one screen per stage.
enum AuthStage {
  /// Email (and password, in password mode).
  start,

  /// The six-digit code that was emailed.
  emailCode,

  /// The authenticator app code, or a recovery code.
  secondStep,

  /// First-time authenticator setup, which the firm requires.
  setup,

  /// The one-time list of recovery codes. The person is already signed in
  /// underneath; the sign-in area stays up until they say they saved them.
  recoveryCodes,

  /// Accepting an invitation or using a reset link.
  invite,
}

/// How the first step is done. The choice is remembered on this phone.
enum SignInMode { emailCode, password }

/// What the invitation link was for.
enum InviteKind { invite, reset }

/// The firm's side of an account link (`GET /api/os/people/redeem`).
class InviteInfo {
  const InviteInfo({required this.kind, required this.email, required this.name, required this.role, required this.firm});

  factory InviteInfo.fromJson(Map<String, dynamic> j) => InviteInfo(
        kind: j['kind'] == 'reset' ? InviteKind.reset : InviteKind.invite,
        email: '${j['email'] ?? ''}',
        name: '${j['name'] ?? ''}',
        role: '${j['role'] ?? ''}',
        firm: '${j['firm'] ?? ''}',
      );

  final InviteKind kind;
  final String email;
  final String name;
  final String role;
  final String firm;

  /// "partner", "an associate": the role as it reads in "You are invited as ...".
  String get roleLine {
    final r = switch (role) {
      'knowledge' => 'knowledge lawyer',
      'admin' => 'administrator',
      final other => other,
    };
    if (r.isEmpty) return '';
    return RegExp(r'^[aeiou]', caseSensitive: false).hasMatch(r) ? 'an $r' : 'a $r';
  }
}

/// [invalid]: the server says the link is gone (used, expired or never existed).
/// [failed]: the lookup itself did not work (no connection, server trouble); the link may be fine.
enum InviteLoad { loading, ready, invalid, failed }

/// What happened to a link handed to [AuthController.openInviteLink].
enum InviteOpen {
  /// The invitation screen is showing (or loading).
  opened,

  /// Recovery codes are on screen. The link is kept and not acted on; once the
  /// codes are saved it waits as [AuthController.pendingInviteLink].
  deferred,

  /// Someone is signed in. The link is kept as [AuthController.pendingInviteLink]
  /// and nothing was changed (no sign-out, no site switch). The caller shows
  /// "Sign out to accept this invitation"; signing out then opens it.
  needsSignOut,

  /// Not an invitation link.
  notALink,

  /// A link for an address that is not one of the regions; refused.
  foreignAddress,

  /// A sign-in request is in flight; try again in a moment.
  busy,
}

/// Everything the sign-in screens show. Immutable; the controller replaces it.
class AuthFlow {
  const AuthFlow({
    this.stage = AuthStage.start,
    this.mode = SignInMode.emailCode,
    this.email = '',
    this.busy = false,
    this.error,
    this.otpSentAt,
    this.attempts = 0,
    this.secondStepIsSetup = false,
    this.setupSecret,
    this.setupUri,
    this.recoveryCodes = const [],
    this.inviteCode,
    this.inviteLoad = InviteLoad.loading,
    this.invite,
  });

  final AuthStage stage;
  final SignInMode mode;
  final String email;

  /// A request is in flight. A second submit while this is true does nothing.
  final bool busy;

  /// Plain words for the last thing that went wrong, from the server when it said.
  final String? error;

  /// When the emailed code was sent, for the "send a new code" countdown.
  final DateTime? otpSentAt;

  /// Bumps whenever the code field should empty itself: a wrong code, or a new
  /// code sent. Only changes matter; screens compare it with the last value.
  final int attempts;

  /// True when the second step is the first-time authenticator setup.
  final bool secondStepIsSetup;

  /// The setup key and its `otpauth://` link, once the server made them.
  final String? setupSecret;
  final String? setupUri;

  /// Shown once, after setup is confirmed.
  final List<String> recoveryCodes;

  final String? inviteCode;
  final InviteLoad inviteLoad;
  final InviteInfo? invite;

  AuthFlow copyWith({
    AuthStage? stage,
    SignInMode? mode,
    String? email,
    bool? busy,
    Object? error = _keep,
    Object? otpSentAt = _keep,
    int? attempts,
    bool? secondStepIsSetup,
    Object? setupSecret = _keep,
    Object? setupUri = _keep,
    List<String>? recoveryCodes,
    Object? inviteCode = _keep,
    InviteLoad? inviteLoad,
    Object? invite = _keep,
  }) {
    return AuthFlow(
      stage: stage ?? this.stage,
      mode: mode ?? this.mode,
      email: email ?? this.email,
      busy: busy ?? this.busy,
      error: identical(error, _keep) ? this.error : error as String?,
      otpSentAt: identical(otpSentAt, _keep) ? this.otpSentAt : otpSentAt as DateTime?,
      attempts: attempts ?? this.attempts,
      secondStepIsSetup: secondStepIsSetup ?? this.secondStepIsSetup,
      setupSecret: identical(setupSecret, _keep) ? this.setupSecret : setupSecret as String?,
      setupUri: identical(setupUri, _keep) ? this.setupUri : setupUri as String?,
      recoveryCodes: recoveryCodes ?? this.recoveryCodes,
      inviteCode: identical(inviteCode, _keep) ? this.inviteCode : inviteCode as String?,
      inviteLoad: inviteLoad ?? this.inviteLoad,
      invite: identical(invite, _keep) ? this.invite : invite as InviteInfo?,
    );
  }

  static const Object _keep = Object();
}

/// shared_preferences key for the remembered first-step choice.
const signInModeKey = 'sign_in_mode';

/// What the server says when a sign-in ticket has run out (`lib/os/two-factor.ts`).
/// Any 401 in the second step other than a wrong code ends the sign-in the same way.
const signInTimedOutMessage = 'Your sign-in timed out. Start again.';

/// A one-time line for the first screen after signing in (for example, how
/// many recovery codes are left). The signed-in shell shows it and clears it.
final signInNoticeProvider = NotifierProvider<SignInNotice, String?>(SignInNotice.new);

class SignInNotice extends Notifier<String?> {
  @override
  String? build() => null;

  void set(String? message) => state = message;
}

/// The clock the sign-in screens count the resend wait against (replaced in tests).
final authClockProvider = Provider<DateTime Function()>((ref) => DateTime.now);

final authControllerProvider = NotifierProvider<AuthController, AuthFlow>(AuthController.new);

/// The invitation link waiting for the person to sign out (see
/// [AuthController.pendingInviteLink]), as something the app can watch.
final pendingInviteProvider = NotifierProvider<PendingInvite, String?>(PendingInvite.new);

class PendingInvite extends Notifier<String?> {
  @override
  String? build() => null;

  void set(String? link) => state = link;
}

/// The sign-in state machine. It mirrors the web's `app/login` page against
/// `POST /api/os/auth/login`:
///
///  * first step: `email-code` (after `users.requestOTP`) or `password`
///  * a right first step answers either a session or a sealed `pending` ticket
///  * second step: `verify` (authenticator or recovery code), or `setup` then
///    `setup-confirm` when the firm requires two-step sign-in
///
/// The pending ticket lives in memory only. Choosing another site resets the
/// whole flow, and a reply that arrives for an earlier flow is dropped, so a
/// session from one site can never be saved under another.
class AuthController extends Notifier<AuthFlow> {
  /// Bumped whenever the flow is reset; replies from earlier flows are ignored.
  int _epoch = 0;

  /// The sealed ticket for the second step. Never written anywhere.
  String? _pending;

  /// An invitation link that arrived when it could not be acted on (recovery
  /// codes on screen, or someone signed in). In memory only.
  String? _pendingInvite;

  /// The link waiting for [signOut], if one arrived while it could not be opened.
  String? get pendingInviteLink => _pendingInvite;

  void _setPending(String? link) {
    _pendingInvite = link;
    // Watchers (the "Sign out to accept this invitation" sheet) follow it.
    Future.microtask(() {
      if (ref.mounted) ref.read(pendingInviteProvider.notifier).set(_pendingInvite);
    });
  }

  /// Forgets the waiting link: the person chose "Not now", or the session
  /// ended some way other than their own sign-out (a 401), where a stale
  /// invitation must not turn up later.
  void clearPendingInvite() => _setPending(null);

  @override
  AuthFlow build() {
    // A listener, not a watch: it runs the moment the site changes, so a reply
    // still on its way is already out of date when it arrives.
    ref.listen(siteProvider, (_, _) {
      _setPending(null);
      _reset();
    });
    // The session ended. An explicit sign-out has already taken (and opened) the
    // waiting link by now, so anything left belongs to a session that ended on
    // its own (a refused token).
    ref.listen(authStateProvider, (prev, next) {
      if (prev != null && next == null) _setPending(null);
    });
    _epoch++;
    _pending = null;
    final stored = ref.read(sharedPreferencesProvider).getString(signInModeKey);
    return AuthFlow(mode: stored == 'password' ? SignInMode.password : SignInMode.emailCode);
  }

  bool get _busy => state.busy;

  // ---- first step ----

  /// Remembers whether this phone signs in by emailed code or by password.
  void setMode(SignInMode mode) {
    if (_busy || mode == state.mode) return;
    unawaited(ref.read(sharedPreferencesProvider).setString(signInModeKey, mode == SignInMode.password ? 'password' : 'code'));
    state = state.copyWith(mode: mode, error: null);
  }

  /// Emails a six-digit code (PocketBase one-time password, asked for directly).
  Future<void> sendCode(String email) async {
    final address = email.trim();
    if (_busy) return;
    if (address.isEmpty) {
      state = state.copyWith(error: 'Enter your email address.');
      return;
    }
    final epoch = _epoch;
    state = state.copyWith(busy: true, error: null, email: address);
    try {
      final res = await ref.read(pbProvider).collection('users').requestOTP(address);
      if (epoch != _epoch) return;
      _otpId = res.otpId;
      state = state.copyWith(stage: AuthStage.emailCode, busy: false, otpSentAt: ref.read(authClockProvider)(), attempts: state.attempts + 1);
    } catch (e) {
      if (epoch != _epoch) return;
      state = state.copyWith(busy: false, error: _words(e, otp: true));
    }
  }

  String? _otpId;

  /// Sends the six digits to the server. Does nothing until there are six.
  Future<void> verifyEmailCode(String code) async {
    final otpId = _otpId;
    if (_busy || otpId == null || code.length != 6) return;
    await _firstStep({'action': 'email-code', 'otpId': otpId, 'code': code}, onWrongCode: true);
  }

  Future<void> signInWithPassword(String email, String password) async {
    if (_busy) return;
    final address = email.trim();
    if (address.isEmpty || password.isEmpty) {
      state = state.copyWith(error: 'Enter your email and password.');
      return;
    }
    state = state.copyWith(email: address);
    await _firstStep({'action': 'password', 'email': address, 'password': password});
  }

  Future<void> _firstStep(Map<String, Object?> body, {bool onWrongCode = false}) async {
    final epoch = _epoch;
    state = state.copyWith(busy: true, error: null);
    try {
      final reply = await _login(body);
      if (epoch != _epoch) return;
      await _landed(reply, epoch);
    } catch (e) {
      if (epoch != _epoch) return;
      final blocked = e is ApiError && e.status == 429;
      if (onWrongCode && blocked) {
        // Too many wrong codes: this code is no use any more. Back to the start,
        // where a new one (or the password) can be asked for.
        _otpId = null;
        state = state.copyWith(stage: AuthStage.start, busy: false, error: _words(e));
        return;
      }
      state = state.copyWith(busy: false, error: _words(e), attempts: state.attempts + 1);
    }
  }

  // ---- second step ----

  /// The authenticator code or a recovery code (exactly one).
  Future<void> submitSecondStep({String? code, String? recovery}) async {
    final ticket = _pending;
    if (_busy || ticket == null) return;
    final rec = recovery?.trim() ?? '';
    if (rec.isEmpty && (code ?? '').length != 6) return;
    final epoch = _epoch;
    state = state.copyWith(busy: true, error: null);
    try {
      final reply = await _login({'action': 'verify', 'pending': ticket, if (rec.isNotEmpty) 'recovery': rec else 'code': code});
      if (epoch != _epoch) return;
      final left = reply['recovery_left'];
      if (left is int) {
        ref.read(signInNoticeProvider.notifier).set(
          left == 1 ? '1 recovery code left. Make new ones in Settings.' : '$left recovery codes left. Make new ones in Settings.',
        );
      }
      _complete(reply);
    } catch (e) {
      if (epoch != _epoch) return;
      _secondStepFailed(e);
    }
  }

  /// Starts (or restarts) the first-time authenticator setup for this ticket.
  Future<void> beginSetup() async {
    final ticket = _pending;
    if (_busy || ticket == null) return;
    final epoch = _epoch;
    state = state.copyWith(busy: true, error: null);
    await _setup(ticket, epoch);
  }

  Future<void> _setup(String ticket, int epoch) async {
    try {
      final r = await _login({'action': 'setup', 'pending': ticket});
      if (epoch != _epoch) return;
      final secret = r['secret'];
      final uri = r['uri'];
      if (secret is! String || uri is! String) throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
      state = state.copyWith(stage: AuthStage.setup, busy: false, setupSecret: secret, setupUri: uri);
    } catch (e) {
      if (epoch != _epoch) return;
      _secondStepFailed(e, stage: AuthStage.setup);
    }
  }

  /// Turns two-step sign-in on with the first right code. The session is saved
  /// at once; the recovery codes come back with it and are shown once.
  Future<void> confirmSetup(String code) async {
    final ticket = _pending;
    if (_busy || ticket == null || code.length != 6) return;
    final epoch = _epoch;
    state = state.copyWith(busy: true, error: null);
    try {
      final reply = await _login({'action': 'setup-confirm', 'pending': ticket, 'code': code});
      if (epoch != _epoch) return;
      _complete(reply);
    } catch (e) {
      if (epoch != _epoch) return;
      _secondStepFailed(e);
    }
  }

  /// What the server says for a wrong authenticator or recovery code, which is
  /// also a 401 (`codeFailed` in `lib/os/two-factor.ts`).
  static const _wrongCodePrefix = 'That code is not right';

  void _secondStepFailed(Object e, {AuthStage? stage}) {
    // A 401 that is not "wrong code" means the ticket is no good any more
    // (ran out after ten minutes, or already used): nothing to retry here.
    if (e is ApiError && e.status == 401 && !e.message.startsWith(_wrongCodePrefix)) {
      _pending = null;
      _otpId = null;
      state = AuthFlow(mode: state.mode, email: state.email, error: e.message);
      return;
    }
    state = state.copyWith(stage: stage, busy: false, error: _words(e), attempts: state.attempts + 1);
  }

  // ---- finishing ----

  /// The person saved their recovery codes: leave the sign-in area.
  void finishRecoveryCodes() => _reset();

  /// Back to the first screen, dropping any ticket or code in progress.
  void startOver() {
    if (state.stage == AuthStage.recoveryCodes) return;
    _reset(keepEmail: true);
  }

  void _reset({bool keepEmail = false}) {
    _epoch++;
    _pending = null;
    _otpId = null;
    state = AuthFlow(mode: state.mode, email: keepEmail ? state.email : '');
  }

  /// From the emailed-code screen: back to the email field.
  void useDifferentEmail() => startOver();

  /// Ends the session on this phone. When the phone is registered for
  /// notifications its `devices` row is deleted first, while the session can
  /// still do it, so a signed-out phone gets no more notices. Signing out never
  /// waits more than a few seconds and never fails because of it: a delete
  /// that does not go through (offline, the server down) is remembered and
  /// retried on the next launch and the next sign-in (`DeviceCleanup`). A row
  /// that is already gone (404) counts as deleted.
  Future<void> signOut() async {
    if (_signingOut) return;
    final device = ref.read(currentDeviceIdProvider);
    if (device != null) {
      _signingOut = true;
      final site = ref.read(siteProvider).baseUrl;
      final token = ref.read(authStoreProvider).token;
      var done = false;
      try {
        await ref.read(osApiProvider).delete<Object?>('/devices/${Uri.encodeComponent(device)}').timeout(const Duration(seconds: 5));
        done = true;
      } on ApiError catch (e) {
        done = e.isNotFound;
      } catch (_) {
        done = false;
      } finally {
        _signingOut = false;
      }
      if (!ref.mounted) return;
      if (!done) await ref.read(deviceCleanupProvider).remember(id: device, site: site, token: token);
      if (!ref.mounted) return;
      ref.read(currentDeviceIdProvider.notifier).set(null);
    }
    _endSession();
  }

  var _signingOut = false;

  void _endSession() {
    ref.read(signInNoticeProvider.notifier).set(null);
    ref.read(authStoreProvider).clear();
    _reset();
    final waiting = _pendingInvite;
    if (waiting != null) {
      _setPending(null);
      unawaited(openInviteLink(waiting));
    }
  }

  // ---- invitations and reset links ----

  /// Opens a pasted or tapped invitation link.
  ///
  /// It never disturbs a signed-in person: with recovery codes on screen
  /// ([InviteOpen.deferred]) or any session ([InviteOpen.needsSignOut]) the link
  /// is only kept, and nothing is signed out or switched. Signed out, a link for
  /// the other regional site switches to that site first (nothing is lost); a
  /// link for any address that is not one of the two regions is refused, because
  /// following it would point the sign-in at that address.
  Future<InviteOpen> openInviteLink(String raw) async {
    if (_busy) return InviteOpen.busy;
    final link = InviteLink.parse(raw);
    if (link == null) {
      state = state.copyWith(error: 'That does not look like an invitation link. Paste the whole link from your email.');
      return InviteOpen.notALink;
    }
    if (state.stage == AuthStage.recoveryCodes) {
      _setPending(raw);
      return InviteOpen.deferred;
    }
    // The store, not the auth state: the state follows the store a moment later.
    if (ref.read(authStoreProvider).token.isNotEmpty) {
      _setPending(raw);
      return InviteOpen.needsSignOut;
    }
    final here = Uri.parse(ref.read(siteProvider).baseUrl).authority;
    final there = link.authority;
    if (there != null && there != here) {
      final preset = [Site.us, Site.india].where((s) => Uri.parse(s.baseUrl).authority == there).firstOrNull;
      if (preset == null) {
        state = state.copyWith(
          error: 'This link is for $there. Set that address under Advanced on the sign-in screen first, then open the link again.',
        );
        return InviteOpen.foreignAddress;
      }
      await ref.read(siteProvider.notifier).choose(preset);
    }
    await _loadInvite(link.code);
    return InviteOpen.opened;
  }

  /// Opens an invitation or password-reset link by its code (same rules as
  /// [openInviteLink]).
  Future<InviteOpen> openInvite(String code) => openInviteLink(code);

  /// Looks the link up, then shows the form. Also the "Try again" of a failed lookup.
  Future<void> retryInvite() async {
    final code = state.inviteCode;
    if (code != null && !_busy) await _loadInvite(code);
  }

  Future<void> _loadInvite(String code) async {
    final epoch = ++_epoch;
    _pending = null;
    _otpId = null;
    state = AuthFlow(mode: state.mode, stage: AuthStage.invite, inviteCode: code, inviteLoad: InviteLoad.loading);
    try {
      final j = await ref.read(osApiProvider).get<Map<String, dynamic>>('/people/redeem', query: {'code': code});
      if (epoch != _epoch) return;
      state = state.copyWith(inviteLoad: InviteLoad.ready, invite: InviteInfo.fromJson(j), email: '${j['email'] ?? ''}');
    } catch (e) {
      if (epoch != _epoch) return;
      // Only "not found" or "gone" means the link is dead. Anything else (no
      // connection, a server error, a block) says what happened and can be retried.
      final gone = e is ApiError && (e.status == 404 || e.status == 410);
      state = state.copyWith(inviteLoad: gone ? InviteLoad.invalid : InviteLoad.failed, error: gone ? null : _words(e));
    }
  }

  /// Creates the account (or sets the new password), then signs in with it.
  Future<void> redeemInvite({required String name, required String password, required String confirm}) async {
    final code = state.inviteCode;
    final info = state.invite;
    if (_busy || code == null || info == null) return;
    if (name.trim().isEmpty) {
      state = state.copyWith(error: 'Enter your full name.');
      return;
    }
    if (password.length < 10) {
      state = state.copyWith(error: 'Use at least 10 characters.');
      return;
    }
    if (password != confirm) {
      state = state.copyWith(error: 'Passwords do not match.');
      return;
    }
    final epoch = _epoch;
    state = state.copyWith(busy: true, error: null);
    Map<String, dynamic> done;
    try {
      done = await ref.read(osApiProvider).post<Map<String, dynamic>>(
        '/people/redeem',
        {'code': code, 'name': name.trim(), 'password': password},
      );
    } catch (e) {
      if (epoch != _epoch) return;
      state = state.copyWith(busy: false, error: _words(e, fallback: 'Could not finish setting up your account.'));
      return;
    }
    if (epoch != _epoch) return;
    final email = '${done['email'] ?? info.email}';
    // The link is spent now. Sign in with the new password; a second step, if the
    // firm asks for one, carries on from here.
    state = state.copyWith(busy: false, email: email);
    await _firstStep({'action': 'password', 'email': email, 'password': password});
    if (epoch != _epoch) return;
    if (state.stage == AuthStage.invite && state.error != null) {
      // The account is ready but this sign-in did not go through: say so on the
      // sign-in screen instead of leaving a spent link on screen.
      state = AuthFlow(
        mode: SignInMode.password,
        email: email,
        error: 'Your account is ready. Sign in with your new password.',
      );
    }
  }

  // ---- plumbing ----

  /// POST /api/os/auth/login, answering the JSON object.
  Future<Map<String, dynamic>> _login(Map<String, Object?> body) async {
    final r = await ref.read(osApiProvider).post<Object?>('/auth/login', body);
    if (r is! Map<String, dynamic>) throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
    return r;
  }

  /// A right first step: a session, or the ticket for the second step.
  Future<void> _landed(Map<String, dynamic> reply, int epoch) async {
    final ticket = reply['pending'];
    if (ticket is! String || ticket.isEmpty) {
      _complete(reply);
      return;
    }
    _pending = ticket;
    _otpId = null;
    final email = '${reply['email'] ?? state.email}';
    if (reply['step'] == 'setup') {
      // Make the key before showing the screen, so it opens ready to use.
      state = state.copyWith(busy: true, email: email, secondStepIsSetup: true, attempts: 0);
      await _setup(ticket, epoch);
    } else {
      state = state.copyWith(stage: AuthStage.secondStep, busy: false, email: email, secondStepIsSetup: false, attempts: 0);
    }
  }

  /// Saves the session. A reply with recovery codes keeps the sign-in area up
  /// until they have been seen.
  void _complete(Map<String, dynamic> reply) {
    final token = reply['token'];
    final record = reply['record'];
    if (token is! String || token.isEmpty || record is! Map<String, dynamic>) {
      throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
    }
    // Belt and braces: a session is only ever kept for the site it came from.
    if (ref.read(authStoreProvider).site != ref.read(siteProvider).baseUrl) {
      throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
    }
    final codes = reply['recovery_codes'];
    _pending = null;
    _otpId = null;
    ref.read(authStoreProvider).save(token, RecordModel.fromJson(record));
    // From now on this phone stays on this site, wherever it travels.
    unawaited(rememberSite(ref.read(sharedPreferencesProvider), ref.read(siteProvider)));
    if (codes is List && codes.isNotEmpty) {
      state = state.copyWith(
        stage: AuthStage.recoveryCodes,
        busy: false,
        error: null,
        recoveryCodes: [for (final c in codes) '$c'],
        setupSecret: null,
        setupUri: null,
      );
    } else {
      _reset();
    }
  }

  /// Words for a failed call, from the server when it said something.
  String _words(Object e, {bool otp = false, String? fallback}) {
    if (e is ApiError) {
      if (e.isNetwork) return "Can't reach the firm server. Check your connection and try again.";
      return e.message;
    }
    if (e is ClientException) {
      if (e.statusCode == 0) return "Can't reach the firm server. Check your connection and try again.";
      if (e.statusCode == 429) {
        final said = e.response['message'];
        return said is String && said.trim().isNotEmpty && !said.toLowerCase().contains('too many requests')
            ? said.trim()
            : 'Too many attempts. Wait a few minutes and try again.';
      }
      if (e.statusCode == 400 && otp) return 'Enter a valid email address.';
      if (e.statusCode >= 500) return ApiError.serverMessage;
    }
    return fallback ?? 'That did not work. Try again.';
  }
}

/// An invitation or reset link, from a pasted address or a tapped one:
/// `https://host/invite/CODE`, `https://host/m/invite/CODE`,
/// `councilgptos://invite/CODE`, or the bare code.
class InviteLink {
  const InviteLink(this.code, [this.authority]);

  final String code;

  /// `host` or `host:port` of an http(s) link; null for a bare code or the app's own scheme.
  final String? authority;

  static final _code = RegExp(r'^[A-Za-z0-9_-]{20,200}$');

  static InviteLink? parse(String raw) {
    final text = raw.trim();
    if (_code.hasMatch(text)) return InviteLink(text);
    final uri = Uri.tryParse(text);
    if (uri == null) return null;
    final segs = [for (final s in uri.pathSegments) if (s.isNotEmpty) s];
    String? code;
    if (uri.scheme == 'councilgptos') {
      // councilgptos://invite/CODE: "invite" parses as the host.
      if (uri.host == 'invite' && segs.length == 1) code = segs.single;
    } else if (uri.scheme == 'https' || uri.scheme == 'http') {
      final i = segs.indexOf('invite');
      if (i >= 0 && i == segs.length - 2 && (i == 0 || (i == 1 && segs.first == 'm'))) code = segs[i + 1];
    }
    if (code == null || !_code.hasMatch(code)) return null;
    final web = uri.scheme == 'https' || uri.scheme == 'http';
    return InviteLink(code, web && uri.host.isNotEmpty ? uri.authority.toLowerCase() : null);
  }
}
