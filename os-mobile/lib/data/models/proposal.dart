import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'common.dart';
import 'record_reader.dart';

/// What a proposal would do if approved.
enum ProposalChange implements WireEnum {
  addDeadline('add_deadline'),
  updateDeadline('update_deadline'),
  addTask('add_task'),
  attachSource('attach_source'),
  linkEvent('link_event'),
  linkEmail('link_email'),
  updateStatus('update_status'),
  addNote('add_note'),
  publishKnowledge('publish_knowledge'),
  unknown('');

  const ProposalChange(this.wire);

  @override
  final String wire;

  static ProposalChange fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Where the proposal came from.
enum ProposalSource implements WireEnum {
  email('email'),
  hearingNote('hearing_note'),
  closure('closure'),
  calendar('calendar'),
  voice('voice'),
  system('system'),
  unknown('');

  const ProposalSource(this.wire);

  @override
  final String wire;

  static ProposalSource fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum ProposalStatus implements WireEnum {
  pending('pending'),
  approved('approved'),
  rejected('rejected'),
  expired('expired'),
  failed('failed'),
  unknown('');

  const ProposalStatus(this.wire);

  @override
  final String wire;

  static ProposalStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A quote that backs a proposal.
@immutable
class ProposalEvidence {
  const ProposalEvidence({this.quote = '', this.source = '', this.locator = ''});

  factory ProposalEvidence.fromFields(Fields f) =>
      ProposalEvidence(quote: f.str('quote'), source: f.str('source'), locator: f.str('locator'));

  final String quote;
  final String source;
  final String locator;
}

/// A change Lisa suggests and a lawyer accepts or declines (collection `proposals`).
class Proposal extends OsRecord {
  const Proposal({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.matter = '',
    this.user = '',
    this.sourceKind = ProposalSource.unknown,
    this.sourceId = '',
    this.change = ProposalChange.unknown,
    this.title = '',
    this.payload = const {},
    this.rationale = '',
    this.evidence = const [],
    this.confidence = 0,
    this.requiredRole = RequiredRole.unknown,
    this.status = ProposalStatus.unknown,
    this.decidedBy = '',
    this.decidedAt,
    this.result = const {},
    this.error = '',
  });

  factory Proposal.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Proposal(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      matter: f.str('matter'),
      user: f.str('user'),
      sourceKind: ProposalSource.fromWire(f.data['source_kind']),
      sourceId: f.str('source_id'),
      change: ProposalChange.fromWire(f.data['change']),
      title: f.str('title'),
      payload: f.map('payload'),
      rationale: f.str('rationale'),
      evidence: f.objects('evidence', ProposalEvidence.fromFields),
      confidence: f.number('confidence'),
      requiredRole: RequiredRole.fromWire(f.data['required_role']),
      status: ProposalStatus.fromWire(f.data['status']),
      decidedBy: f.str('decided_by'),
      decidedAt: f.date('decided_at'),
      result: f.map('result'),
      error: f.str('error'),
    );
  }

  final String firm;
  final String matter;
  final String user;
  final ProposalSource sourceKind;
  final String sourceId;
  final ProposalChange change;
  final String title;

  /// The change's details; the keys depend on [change] (`title`, `due`, `all_day` ...).
  final Map<String, dynamic> payload;
  final String rationale;
  final List<ProposalEvidence> evidence;

  /// 0 to 1.
  final double confidence;
  final RequiredRole requiredRole;
  final ProposalStatus status;
  final String decidedBy;
  final DateTime? decidedAt;
  final Map<String, dynamic> result;
  final String error;
}
