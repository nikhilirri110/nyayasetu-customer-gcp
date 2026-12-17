import 'lisa_text.dart' show capabilityLabels;
import 'models.dart';

// How an approval is described, ported from lib/os/approval-display.ts so the
// phone and the web say the same thing. These only decide wording; the server
// and the engine stay the authority on who may approve and what runs.

const _actionLabels = <String, String>{
  'email.send_external': 'Send an email outside the firm',
  'workproduct.approve': 'Sign off final work product',
};

/// What the action is, in a lawyer's words (the capability's label, else the raw name).
String actionLabel(String action) => _actionLabels[action] ?? capabilityLabels[action] ?? action;

/// What kind of consequence approving has.
enum ApprovalKind { externalSend, signoff, other }

ApprovalKind approvalKind(String action) => switch (action) {
  'email.send_external' => ApprovalKind.externalSend,
  'workproduct.approve' => ApprovalKind.signoff,
  _ => ApprovalKind.other,
};

/// Button text and a one-line consequence for the approve decision. Sending and
/// signing off are different acts and read differently.
({String button, String consequence}) approveCopy(String action) => switch (approvalKind(action)) {
  ApprovalKind.externalSend => (button: 'Approve and send', consequence: 'Approving sends this email outside the firm.'),
  ApprovalKind.signoff => (button: 'Approve sign-off', consequence: 'Approving signs off the work product as final. Nothing is sent outside the firm.'),
  ApprovalKind.other => (button: 'Approve', consequence: 'Approving lets Lisa run this step as described.'),
};

// ---------------------------------------------------------------- recipients

const _placeholderLocals = {'recipient', 'email', 'your.email', 'youremail', 'name', 'placeholder', 'tbd', 'xxx', 'someone', 'firstname.lastname', 'first.last'};
const _placeholderDomains = {'example.com', 'example.org', 'example.net', 'domain.com', 'xxx.com'};
const _reservedTlds = ['.example', '.test', '.invalid', '.localhost', '.local'];

// Deliberately basic: one @, no spaces or brackets, a dot in the domain, 2+ letter TLD.
final _emailRe = RegExp(r'^[^\s@<>()\[\]{},;:"]+@[^\s@<>()\[\]{},;:"]+\.[a-z]{2,}$', caseSensitive: false);
final _angle = RegExp(r'<([^<>]*)>\s*$');

/// The address out of `Name <addr>` when it has that shape.
String _addressOf(String raw) {
  final s = raw.trim();
  final m = _angle.firstMatch(s);
  return (m != null ? m[1]! : s).trim();
}

/// True for a basic, plausible email address (not a placeholder).
bool isPlausibleEmail(String? raw) {
  if (raw == null) return false;
  final addr = _addressOf(raw).toLowerCase();
  if (!_emailRe.hasMatch(addr)) return false;
  final at = addr.split('@');
  final local = at[0], domain = at.length > 1 ? at[1] : '';
  if (_placeholderLocals.contains(local)) return false;
  if (_placeholderDomains.contains(domain)) return false;
  if (domain == 'localhost' || _reservedTlds.any(domain.endsWith)) return false;
  return true;
}

/// True when a recipient is empty, a dash, a template token such as `[recipient]`
/// or `<email>`, a reserved example domain, or otherwise not an address.
bool isPlaceholderRecipient(String? raw) => !isPlausibleEmail(raw);

enum RecipientStatus { ok, missing, invalid }

class RecipientState {
  const RecipientState(this.status, this.valid, this.invalid);

  final RecipientStatus status;

  /// Recipients that look like real addresses.
  final List<String> valid;

  /// Non-empty values that are placeholders or not addresses.
  final List<String> invalid;
}

/// Classifies a `to` list. `missing`: nothing usable at all. `invalid`: at least
/// one real address, but also junk to fix before sending. `ok`: every entry plausible.
RecipientState recipientState(Iterable<String?>? list) {
  final entries = [for (final x in list ?? const <String?>[]) (x ?? '').trim()].where((x) => x.isNotEmpty).toList();
  final valid = [for (final x in entries) if (!isPlaceholderRecipient(x)) x];
  final invalid = [for (final x in entries) if (isPlaceholderRecipient(x)) x];
  if (valid.isEmpty) return RecipientState(RecipientStatus.missing, valid, invalid);
  if (invalid.isNotEmpty) return RecipientState(RecipientStatus.invalid, valid, invalid);
  return RecipientState(RecipientStatus.ok, valid, invalid);
}

/// Splits an editable "a, b; c" recipients field into entries.
List<String> splitRecipients(String s) => [for (final x in s.split(RegExp(r'[,;\n]'))) if (x.trim().isNotEmpty) x.trim()];

// ----------------------------------------------------------------- readiness

enum ApprovalState { needsRecipient, awaitingDecision, decided }

/// Which colour a status line takes (`ok`, `judgment`, `blocked`, `muted`).
enum ReadinessTone { ok, judgment, blocked, muted }

class ApprovalReadiness {
  const ApprovalReadiness(this.state, this.label, this.tone, this.detail);

  final ApprovalState state;
  final String label;
  final ReadinessTone tone;
  final String detail;
}

/// How complete a pending approval is. An external email with no usable
/// recipient is incomplete ("Needs a recipient"), never "ready to send".
ApprovalReadiness approvalReadiness(Approval a) {
  if (a.status != ApprovalStatus.pending) return const ApprovalReadiness(ApprovalState.decided, 'Decided', ReadinessTone.muted, '');
  if (approvalKind(a.action) == ApprovalKind.externalSend) {
    final r = recipientState(a.payload.to);
    if (r.status == RecipientStatus.missing) {
      return const ApprovalReadiness(ApprovalState.needsRecipient, 'Needs a recipient', ReadinessTone.blocked, 'No valid recipient. Add one before this email can be approved and sent.');
    }
    if (r.status == RecipientStatus.invalid) {
      return ApprovalReadiness(ApprovalState.needsRecipient, 'Fix recipients', ReadinessTone.blocked, 'Fix or remove: ${r.invalid.join(', ')}');
    }
  }
  final n = a.unresolvedCount;
  return ApprovalReadiness(
    ApprovalState.awaitingDecision,
    'Awaiting review',
    ReadinessTone.judgment,
    n > 0 ? "$n unresolved issue${n == 1 ? '' : 's'} still need a lawyer's judgment" : '',
  );
}

// ------------------------------------------------------------------ approver

/// Mirrors the server rule: only `partner` approvals are role-restricted.
bool canRoleApprove(RequiredRole required, Role? userRole) => required != RequiredRole.partner || userRole == Role.partner;

/// "Partner", "Attorney" (or the region's word for a lawyer), "Any attorney".
String requiredRoleLabel(RequiredRole required, {String lawyer = 'attorney'}) {
  if (required == RequiredRole.partner) return 'Partner';
  final cap = lawyer.isEmpty ? lawyer : lawyer[0].toUpperCase() + lawyer.substring(1);
  if (required == RequiredRole.associate) return cap;
  return 'Any $lawyer';
}

String plural(int n, String one, [String? many]) => '$n ${n == 1 ? one : (many ?? '${one}s')}';

// ---------------------------------------------------------------------- risk

/// The risk badge's words (`RiskBadge` on the web): "C3 · External".
const _riskWords = ['Read-only', 'Internal', 'Internal change', 'External', 'Consequential'];

String riskBadgeLabel(RiskClass risk) {
  final n = risk.level;
  return 'C$n · ${n >= 0 && n < _riskWords.length ? _riskWords[n] : 'Unknown'}';
}
