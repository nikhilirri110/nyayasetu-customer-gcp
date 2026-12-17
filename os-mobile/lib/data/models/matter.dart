import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'causelist_item.dart' show CourtCode;
import 'client.dart';
import 'closure_state.dart';
import 'common.dart';
import 'matter_health.dart';
import 'policy.dart';
import 'record_reader.dart';

enum MatterStatus implements WireEnum {
  onboarding('onboarding'),
  active('active'),
  onHold('on_hold'),
  closed('closed'),
  archived('archived'),
  deleted('deleted'),
  unknown('');

  const MatterStatus(this.wire);

  @override
  final String wire;

  static MatterStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum Classification implements WireEnum {
  privilegedConfidential('privileged_confidential'),
  confidential('confidential'),
  internal('internal'),
  unknown('');

  const Classification(this.wire);

  @override
  final String wire;

  static Classification fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// What Lisa is doing on a matter right now.
enum LisaState implements WireEnum {
  idle('idle'),
  planning('planning'),
  running('running'),
  waiting('waiting'),
  blocked('blocked'),
  unknown('');

  const LisaState(this.wire);

  @override
  final String wire;

  static LisaState fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

@immutable
class CounterpartyCounsel {
  const CounterpartyCounsel({this.name = '', this.firm = '', this.email = ''});

  final String name;
  final String firm;
  final String email;
}

/// Deal terms on a transactional matter. All text, as the lawyer typed it.
@immutable
class Deal {
  const Deal({
    this.buyer = '',
    this.target = '',
    this.seller = '',
    this.price = '',
    this.structure = '',
    this.signingDate = '',
    this.governingLaw = '',
    this.counterpartyCounsel,
  });

  factory Deal.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    final cc = f.sub('counterparty_counsel');
    return Deal(
      buyer: f.str('buyer'),
      target: f.str('target'),
      seller: f.str('seller'),
      price: f.str('price'),
      structure: f.str('structure'),
      signingDate: f.str('signing_date'),
      governingLaw: f.str('governing_law'),
      counterpartyCounsel: cc == null
          ? null
          : CounterpartyCounsel(name: cc.str('name'), firm: cc.str('firm'), email: cc.str('email')),
    );
  }

  final String buyer;
  final String target;
  final String seller;
  final String price;
  final String structure;
  final String signingDate;
  final String governingLaw;
  final CounterpartyCounsel? counterpartyCounsel;
}

/// A matter (collection `matters`).
class Matter extends OsRecord {
  const Matter({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.client = '',
    this.name = '',
    this.number = '',
    this.practice = '',
    this.matterType = '',
    this.jurisdictions = const [],
    this.region = Region.unknown,
    this.classification = Classification.unknown,
    this.objective = '',
    this.targetDate,
    this.status = MatterStatus.unknown,
    this.legalHold = false,
    this.legalHoldNote = '',
    this.archivedAt,
    this.closedAt,
    this.deletedAt,
    this.closure,
    this.cnr = '',
    this.phase = '',
    this.team = const [],
    this.responsiblePartner = '',
    this.walledUsers = const [],
    this.executionPolicy = const ExecutionPolicy(),
    this.clientAiPolicy = const ClientAiPolicy(),
    this.deal = const Deal(),
    this.playbook = '',
    this.health = MatterHealth.empty,
    this.lisaState = LisaState.unknown,
    this.lisaNote = '',
    this.lastActivity,
    this.summary = '',
    this.createdBy = '',
    this.courtCode = CourtCode.none,
    this.caseNumbers = const [],
  });

  factory Matter.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Matter(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      client: f.str('client'),
      name: f.str('name'),
      number: f.str('number'),
      practice: f.str('practice'),
      matterType: f.str('matter_type'),
      jurisdictions: f.strings('jurisdictions'),
      region: Region.fromWire(f.data['region']),
      classification: Classification.fromWire(f.data['classification']),
      objective: f.str('objective'),
      targetDate: f.date('target_date'),
      status: MatterStatus.fromWire(f.data['status']),
      legalHold: f.boolean('legal_hold'),
      legalHoldNote: f.str('legal_hold_note'),
      archivedAt: f.date('archived_at'),
      closedAt: f.date('closed_at'),
      deletedAt: f.date('deleted_at'),
      closure: f.sub('closure') == null ? null : ClosureState.fromJson(f.data['closure']),
      cnr: f.str('cnr'),
      phase: f.str('phase'),
      team: f.strings('team'),
      responsiblePartner: f.str('responsible_partner'),
      walledUsers: f.strings('walled_users'),
      executionPolicy: ExecutionPolicy.fromJson(f.data['execution_policy']),
      clientAiPolicy: ClientAiPolicy.fromJson(f.data['client_ai_policy']),
      deal: Deal.fromJson(f.data['deal']),
      playbook: f.str('playbook'),
      health: MatterHealth.fromJson(f.data['health']),
      lisaState: LisaState.fromWire(f.data['lisa_state']),
      lisaNote: f.str('lisa_note'),
      lastActivity: f.date('last_activity'),
      summary: f.str('summary'),
      createdBy: f.str('created_by'),
      courtCode: CourtCode.fromWire(f.data['court_code']),
      caseNumbers: f.strings('case_numbers'),
    );
  }

  final String firm;
  final String client;
  final String name;

  /// The firm's own reference for the matter.
  final String number;
  final String practice;
  final String matterType;
  final List<String> jurisdictions;
  final Region region;
  final Classification classification;
  final String objective;
  final DateTime? targetDate;
  final MatterStatus status;

  /// A legal hold blocks deleting and purging.
  final bool legalHold;
  final String legalHoldNote;
  final DateTime? archivedAt;
  final DateTime? closedAt;
  final DateTime? deletedAt;
  final ClosureState? closure;

  /// India: the eCourts case number record.
  final String cnr;
  final String phase;
  final List<String> team;
  final String responsiblePartner;

  /// People kept out of this matter by an ethical wall.
  final List<String> walledUsers;
  final ExecutionPolicy executionPolicy;
  final ClientAiPolicy clientAiPolicy;
  final Deal deal;
  final String playbook;

  /// Never null: a matter with no health yet reads as all zeros.
  final MatterHealth health;
  final LisaState lisaState;
  final String lisaNote;
  final DateTime? lastActivity;
  final String summary;
  final String createdBy;

  /// The court whose cause list Lisa reads for this matter (India).
  final CourtCode courtCode;

  /// The matter's case numbers, normalised `TYPE/NUM/YEAR` (`WP/1234/2026`).
  final List<String> caseNumbers;

  /// The target date as a calendar day. Stored at 12:00 UTC and shown as the UTC
  /// date, like the web; never convert [targetDate] to the phone's zone.
  CalendarDay? get targetDay => CalendarDay.ofUtc(targetDate);

  bool get isOpen => status == MatterStatus.onboarding || status == MatterStatus.active || status == MatterStatus.onHold;
}
