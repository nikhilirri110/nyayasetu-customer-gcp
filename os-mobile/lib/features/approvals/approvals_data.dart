import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/approval_display.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/tone.dart';

// What the Approvals tab reads and sends. The web's references:
// app/(os)/approvals/page.tsx (the queue), components/os/approvals/* (the card,
// the detail, proposed updates) and the two decision routes under app/api/os.

// ---------------------------------------------------------------- queries

const _approvalFields = 'id,matter,title,status,action,payload,required_role,risk_class,unresolved_count,basis_count,created,updated,decided_at';

/// Every approval still waiting, newest first. Archived matters' approvals stay
/// out of the queue until the matter is restored (the server drops them).
const queuePendingQuery = LiveQuery(
  'approvals',
  filter: 'status = "pending" && matter.status != "archived"',
  sort: '-created',
  fields: _approvalFields,
  all: true,
);

/// The most recent decisions, for the "Decided" part of the queue.
const queueDecidedQuery = LiveQuery(
  'approvals',
  filter: 'status != "pending" && matter.status != "archived"',
  sort: '-updated',
  fields: _approvalFields,
  perPage: 50,
);

/// Proposed updates: every pending one and the last 30 days of decisions (the
/// web's Proposed updates view). [now] is floored to the hour so the query text,
/// and the copy saved for offline use, stays the same within the hour.
LiveQuery proposalsQuery(DateTime now) {
  final t = now.toUtc();
  final hour = DateTime.utc(t.year, t.month, t.day, t.hour).subtract(const Duration(days: 30));
  final since = hour.toIso8601String().replaceFirst('T', ' ');
  return LiveQuery('proposals', filter: 'status = "pending" || decided_at >= "$since"', sort: '-created', perPage: 100);
}

/// The firm's people, to name a decider, the partners on a matter and a task's owner.
const approvalsPeopleQuery = LiveQuery('users', sort: 'name', fields: 'id,name,initials,role,title', all: true);

final approvalsPeopleProvider = Provider<Map<String, OsUser>>((ref) {
  final records = ref.watch(liveListProvider(approvalsPeopleQuery)).value ?? const [];
  return {for (final r in records) r.id: OsUser.fromRecord(r)};
});

// ------------------------------------------------------------------ queue

/// The queue as the screen shows it.
class ApprovalQueue {
  const ApprovalQueue({required this.pending, required this.decided});

  final List<Approval> pending;

  /// Most recent decision first.
  final List<Approval> decided;

  /// Pending emails that cannot be approved until someone adds a recipient.
  int get needRecipient => pending.where((a) => approvalReadiness(a).state == ApprovalState.needsRecipient).length;

  bool get isEmpty => pending.isEmpty && decided.isEmpty;
}

ApprovalQueue buildQueue(List<Approval> pending, List<Approval> decided) {
  DateTime when(Approval a) => a.decidedAt ?? a.updated ?? DateTime.fromMillisecondsSinceEpoch(0);
  return ApprovalQueue(
    pending: [
      for (final a in pending)
        if (a.status.isPending) a,
    ],
    decided: [
      for (final a in decided)
        if (!a.status.isPending) a,
    ]..sort((a, b) => when(b).compareTo(when(a))),
  );
}

// ----------------------------------------------------------------- status

/// "Approved", "Returned to Lisa" and the tone they take (`STATUS_META`).
({String label, Tone tone}) approvalStatusMeta(ApprovalStatus s) => switch (s) {
  ApprovalStatus.pending => (label: 'Pending', tone: Tone.judgment),
  ApprovalStatus.approved => (label: 'Approved', tone: Tone.ok),
  ApprovalStatus.rejected => (label: 'Rejected', tone: Tone.blocked),
  ApprovalStatus.returned => (label: 'Returned to Lisa', tone: Tone.run),
  ApprovalStatus.expired => (label: 'Expired', tone: Tone.muted),
  ApprovalStatus.unknown => (label: 'Unknown', tone: Tone.muted),
};

Tone readinessTone(ReadinessTone t) => switch (t) {
  ReadinessTone.ok => Tone.ok,
  ReadinessTone.judgment => Tone.judgment,
  ReadinessTone.blocked => Tone.blocked,
  ReadinessTone.muted => Tone.muted,
};

/// The data classification, in words.
String classificationLabel(Classification c) => switch (c) {
  Classification.privilegedConfidential => 'Privileged & Confidential',
  Classification.confidential => 'Confidential',
  Classification.internal => 'Internal',
  Classification.unknown => '',
};

/// The approval's summary as the card shows it (an empty "To ." from a draft
/// with no recipient is dropped).
String approvalSummaryText(String summary) => summary.isEmpty ? '' : summary.replaceFirst(RegExp(r'^To \.\s*'), '');

// ----------------------------------------------------------------- policy

const _policyRefs = <String, String>{
  'registry': 'Capability registry',
  'client_ai_policy.ai_permitted': 'Client AI policy',
  'residency.single_region': 'Data residency, single region',
  'professional_supervision': 'Professional supervision',
};

/// An engine policy reference ("execution_policy.class_3") in plain words.
String policyRefLabel(String ref) {
  final m = RegExp(r'^execution_policy\.class_(\d)$').firstMatch(ref);
  if (m != null) return '${terms.Matter} policy, class ${m[1]}';
  final known = _policyRefs[ref];
  if (known != null) return known;
  if (ref.isEmpty) return ref;
  return (ref[0].toUpperCase() + ref.substring(1)).replaceAll(RegExp(r'[._]+'), ' ');
}

/// The policy line split into its sentence and the rule it cites:
/// "Class 3 needs approval (execution_policy.class_3)" reads as the sentence
/// over "Matter policy, class 3".
({String text, String ref}) policyParts(String policy) {
  final s = dedash(policy).trim();
  final m = RegExp(r'^(.*?)\s*\(([a-z_]+(?:\.[a-z0-9_]+)*)\)\s*$', caseSensitive: false).firstMatch(s);
  if (m != null && RegExp(r'[._]').hasMatch(m[2]!)) return (text: m[1]!.trim(), ref: policyRefLabel(m[2]!));
  if (RegExp(r'^[a-z_]+(?:\.[a-z0-9_]+)+$', caseSensitive: false).hasMatch(s)) return (text: '', ref: policyRefLabel(s));
  return (text: s, ref: '');
}

// --------------------------------------------------------------- approver

/// The partners who may approve a partner-only item: partners on the matter's
/// team, and its responsible partner.
List<OsUser> partnersOn(Matter? matter, Iterable<OsUser> people) {
  if (matter == null) return const [];
  final team = matter.team.toSet();
  return [
    for (final u in people)
      if (u.role == Role.partner && (team.contains(u.id) || u.id == matter.responsiblePartner)) u,
  ];
}

String _article(String lawyer) => RegExp(r'^[aeiou]', caseSensitive: false).hasMatch(lawyer) ? 'an' : 'a';
String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

/// Who may say yes, for the card's Reviewer row: "Partner on the matter: Jordan Smith".
String reviewerText(RequiredRole role, List<OsUser> partners, {required String lawyer}) => switch (role) {
  RequiredRole.partner => 'Partner on the ${terms.matter}${partners.isEmpty ? '' : ': ${partners.map((p) => p.name).join(', ')}'}',
  RequiredRole.associate => '${_cap(lawyer)} on the ${terms.matter}',
  _ => 'Any $lawyer on the ${terms.matter}',
};

/// Why the Approve button is greyed out for someone who may not approve:
/// "Needs a partner: Jordan Smith, Priya Patel".
String needsApproverText(RequiredRole role, List<OsUser> partners, {required String lawyer}) => switch (role) {
  RequiredRole.partner => 'Needs a partner${partners.isEmpty ? ' on the matter' : ': ${partners.map((p) => p.name).join(', ')}'}',
  RequiredRole.associate => 'Needs ${_article(lawyer)} $lawyer on the ${terms.matter}',
  _ => 'Any $lawyer on the ${terms.matter} may approve',
};

/// "an attorney" / "a lawyer", for a decision with no name to show.
String someLawyer(String lawyer) => '${_article(lawyer)} $lawyer';

// ------------------------------------------------------------------ email

/// The email as it can be edited before approving: recipients as one line each.
class EmailDraft {
  const EmailDraft({this.to = '', this.cc = '', this.subject = '', this.body = ''});

  factory EmailDraft.of(ApprovalPayload p) => EmailDraft(to: p.to.join(', '), cc: p.cc.join(', '), subject: p.subject, body: p.body);

  final String to;
  final String cc;
  final String subject;
  final String body;

  EmailDraft copyWith({String? to, String? cc, String? subject, String? body}) =>
      EmailDraft(to: to ?? this.to, cc: cc ?? this.cc, subject: subject ?? this.subject, body: body ?? this.body);

  @override
  bool operator ==(Object other) => other is EmailDraft && other.to == to && other.cc == cc && other.subject == subject && other.body == body;

  @override
  int get hashCode => Object.hash(to, cc, subject, body);
}

/// The `edits` the approval route takes, or null when nothing was changed (the
/// web sends all four fields once anything differs).
Map<String, Object>? emailEdits(EmailDraft original, EmailDraft draft) {
  if (original == draft) return null;
  return {'to': splitRecipients(draft.to), 'cc': splitRecipients(draft.cc), 'subject': draft.subject, 'body': draft.body};
}

// --------------------------------------------------------------- decision

enum Decision {
  approve('approve'),
  returnToLisa('return'),
  reject('reject');

  const Decision(this.wire);

  final String wire;
}

/// Records the decision: `POST /api/os/approvals/:id`. The server answers 409
/// "Already approved" (or rejected, returned) when someone decided first.
Future<void> decideApproval(OsApi api, String id, Decision decision, {String note = '', Map<String, Object>? edits}) =>
    api.post<Object?>('/approvals/${Uri.encodeComponent(id)}', {'decision': decision.wire, 'note': note.trim(), 'edits': ?edits});

/// What the toast says once the decision is recorded.
String decisionToast(Decision d, {required bool email}) => switch (d) {
  Decision.approve => email ? 'Approved. Lisa is sending exactly this email' : 'Approved and recorded',
  Decision.returnToLisa => 'Returned to Lisa with your note',
  Decision.reject => 'Rejected',
};

// -------------------------------------------------------------- proposals

/// Where a proposal came from.
String proposalSourceLabel(ProposalSource s) => switch (s) {
  ProposalSource.email => 'From an email',
  ProposalSource.hearingNote => 'From hearing notes',
  ProposalSource.calendar => 'From your calendar',
  ProposalSource.closure => 'From the closure',
  ProposalSource.voice => 'From a call with Lisa',
  _ => 'From Lisa',
};

({String label, Tone tone}) proposalStatusMeta(ProposalStatus s) => switch (s) {
  ProposalStatus.pending => (label: 'Pending', tone: Tone.judgment),
  ProposalStatus.approved => (label: 'Approved', tone: Tone.ok),
  ProposalStatus.rejected => (label: 'Declined', tone: Tone.muted),
  ProposalStatus.expired => (label: 'Expired', tone: Tone.muted),
  ProposalStatus.failed => (label: 'Failed', tone: Tone.blocked),
  ProposalStatus.unknown => (label: 'Unknown', tone: Tone.muted),
};

bool proposalIsDate(Proposal p) => p.change == ProposalChange.addDeadline || p.change == ProposalChange.updateDeadline;
bool proposalIsTask(Proposal p) => p.change == ProposalChange.addTask;

final _ymd = RegExp(r'^\d{4}-\d{2}-\d{2}$');

/// A plain date ("2026-10-20") or an all-day item is a day, not midnight UTC:
/// shown and edited as a date. A task's due is always a day.
bool proposalDateOnly(Proposal p) => proposalIsTask(p) || p.payload['all_day'] == true || _ymd.hasMatch('${p.payload['due'] ?? ''}');

/// The proposal's due as the editor holds it: a date-only value is the stored
/// day (`YYYY-MM-DD`, from the UTC date), a timed one the instant in local time.
/// Null when there is none or it does not parse.
({DateTime value, bool dateOnly})? proposalDue(Proposal p) {
  final raw = '${p.payload['due'] ?? ''}'.trim();
  if (raw.isEmpty) return null;
  final dateOnly = proposalDateOnly(p);
  if (_ymd.hasMatch(raw)) {
    final parts = raw.split('-').map(int.parse).toList();
    return (value: DateTime(parts[0], parts[1], parts[2]), dateOnly: true);
  }
  final t = DateTime.tryParse(raw);
  if (t == null) return null;
  if (dateOnly) {
    final u = t.toUtc();
    return (value: DateTime(u.year, u.month, u.day), dateOnly: true);
  }
  return (value: t.toLocal(), dateOnly: false);
}

String _two(int n) => n.toString().padLeft(2, '0');

/// How the route takes a due: `YYYY-MM-DD` for a day, ISO 8601 UTC for a time.
String proposalDueWire(DateTime value, {required bool dateOnly}) =>
    dateOnly ? '${value.year}-${_two(value.month)}-${_two(value.day)}' : value.toUtc().toIso8601String();

/// The corrections the lawyer made, as `edits` for `POST /proposals/:id`. Only
/// what changed is sent; only dates and tasks can be corrected.
Map<String, String> proposalEdits(Proposal p, {String? title, DateTime? due, String? assignee}) {
  final edits = <String, String>{};
  if (!proposalIsDate(p) && !proposalIsTask(p)) return edits;
  final t = title?.trim();
  if (t != null && t.isNotEmpty && t != '${p.payload['title'] ?? ''}') edits['title'] = t;
  final current = proposalDue(p);
  if (due != null) {
    final dateOnly = current?.dateOnly ?? proposalDateOnly(p);
    final wire = proposalDueWire(due, dateOnly: dateOnly);
    final was = current == null ? null : proposalDueWire(current.value, dateOnly: current.dateOnly);
    if (wire != was) edits['due'] = wire;
  }
  if (proposalIsTask(p) && assignee != null && assignee != '${p.payload['assignee'] ?? ''}') edits['assignee'] = assignee;
  return edits;
}

/// Who may decide a proposal, as far as the phone can tell (the server checks
/// the matter team too). Null when the person may; otherwise why not.
String? proposalBlockedReason(Proposal p, Role? role) {
  final senior = role == Role.partner || role == Role.admin;
  if (p.requiredRole == RequiredRole.partner && !senior) return 'A partner must approve this';
  if (p.change == ProposalChange.publishKnowledge && !(senior || role == Role.knowledge)) {
    return 'A knowledge lawyer, partner or admin must approve this';
  }
  return null;
}

/// Records the decision on a proposal: `POST /api/os/proposals/:id`.
Future<void> decideProposal(OsApi api, String id, {required bool approve, Map<String, String> edits = const {}}) => api.post<Object?>(
  '/proposals/${Uri.encodeComponent(id)}',
  {'action': approve ? 'approve' : 'reject', if (approve && edits.isNotEmpty) 'edits': edits},
);
