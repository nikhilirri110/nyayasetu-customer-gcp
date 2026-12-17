import 'package:flutter/material.dart';

import '../../data/citations.dart' show dedash;
import '../../data/lisa_text.dart' show humanize;
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/tone.dart';

// The issue register's small words and pills, as the web's `bits.tsx` has them.

const topicLabels = <String, String>{
  'change_of_control': 'Change of control',
  'assignment': 'Assignment',
  'consent': 'Consent',
  'termination': 'Termination rights',
  'termination_fee': 'Termination fee',
  'exclusivity': 'Exclusivity',
  'non_compete': 'Non-compete',
  'ip_ownership': 'IP ownership',
  'indebtedness': 'Indebtedness',
  'employment': 'Employment / CoC payments',
  'real_estate': 'Real estate',
  'litigation': 'Litigation',
  'regulatory': 'Regulatory',
  'mfn': 'MFN',
  'liability': 'Liability',
  'other': 'Other',
};

String topicLabel(String topic) => topicLabels[topic] ?? humanize(topic);

/// An issue's status in words and tone (the web's `STATUS_LABEL`).
(String, Tone) issueStatusView(IssueStatus s) => switch (s) {
  IssueStatus.open => ('Open', Tone.muted),
  IssueStatus.needsJudgment => ('Needs judgment', Tone.judgment),
  IssueStatus.resolved => ('Decided', Tone.ok),
  IssueStatus.accepted => ('Risk accepted', Tone.ok),
  IssueStatus.dismissed => ('Dismissed', Tone.muted),
  IssueStatus.superseded => ('Superseded', Tone.muted),
  IssueStatus.unknown => ('Issue', Tone.muted),
};

/// The order the register lists issues in: what needs a lawyer first.
int issueStatusRank(IssueStatus s) => switch (s) {
  IssueStatus.needsJudgment => 0,
  IssueStatus.open => 1,
  IssueStatus.resolved => 2,
  IssueStatus.accepted => 3,
  IssueStatus.dismissed => 4,
  IssueStatus.superseded => 5,
  IssueStatus.unknown => 9,
};

int severityRank(Severity s) => switch (s) {
  Severity.high => 0,
  Severity.medium => 1,
  Severity.low => 2,
};

bool isDecided(IssueStatus s) => s == IssueStatus.resolved || s == IssueStatus.accepted || s == IssueStatus.dismissed;

/// New or changed since the last version of the document.
bool isChanged(Issue i) => i.change == IssueChange.added || i.change == IssueChange.changed;

class IssueStatusPill extends StatelessWidget {
  const IssueStatusPill({super.key, required this.status});

  final IssueStatus status;

  @override
  Widget build(BuildContext context) {
    final (label, tone) = issueStatusView(status);
    return Pill(label: label, tone: tone);
  }
}

/// Whether the clause needs consent. Nothing for "not applicable".
class ConsentPill extends StatelessWidget {
  const ConsentPill({super.key, required this.value});

  final ConsentRequired value;

  @override
  Widget build(BuildContext context) => switch (value) {
    ConsentRequired.yes => const Pill(label: 'Consent: yes', tone: Tone.blocked),
    ConsentRequired.ambiguous => const Pill(label: 'Consent: ambiguous', tone: Tone.judgment),
    ConsentRequired.no => const Pill(label: 'Consent: no'),
    _ => const SizedBox.shrink(),
  };
}

/// "New" or "Changed" since the last version; nothing otherwise.
class ChangeBadge extends StatelessWidget {
  const ChangeBadge({super.key, required this.change, this.note = ''});

  final IssueChange change;
  final String note;

  @override
  Widget build(BuildContext context) {
    if (change != IssueChange.added && change != IssueChange.changed) return const SizedBox.shrink();
    final pill = Pill(label: change == IssueChange.added ? 'NEW' : 'CHANGED', tone: Tone.run);
    return note.isEmpty ? pill : Tooltip(message: dedash(note), triggerMode: TooltipTriggerMode.tap, child: pill);
  }
}

/// The action an issue asks for, and Lisa's "why this needs you", split apart.
({String action, String why}) splitWhy(String actionRequired) {
  final parts = actionRequired.split(RegExp(r'\n+\s*Why this needs you:\s*', caseSensitive: false));
  return (action: parts.first.trim(), why: parts.skip(1).join(' ').trim());
}
