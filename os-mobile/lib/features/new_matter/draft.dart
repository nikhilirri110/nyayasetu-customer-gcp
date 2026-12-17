import 'package:flutter/foundation.dart';

import '../../core/api/api_client.dart' show UploadFile;
import '../../core/terms.dart';
import '../../data/models.dart';
import 'new_matter_lists.dart';

/// The pages of the new-matter form, in order (the web's `ALL_STEPS`).
enum NewMatterStep {
  identity('Matter identity', 'Client, number, jurisdictions'),
  people('People & ethical walls', 'Team, partner, screened users'),
  sources('Documents', 'What Lisa reads on this matter'),
  execution('Execution policy', 'What Lisa may do unaided'),
  objective('Objective', 'The outcome Lisa works toward'),
  review('Review & open', 'Confirm before anything is created');

  const NewMatterStep(this._label, this._short);

  final String _label;
  final String _short;

  /// The step's name and its one-line summary, in this site's words ([terms]).
  String get label => terms.apply(_label);
  String get short => terms.apply(_short);

  bool get isReview => this == review;
}

enum ClientMode { existing, newClient }

/// A file going into the matter record when it opens: a document picked for the
/// matter, one read during intake, or the intake transcript and summary.
@immutable
class DraftFile {
  const DraftFile({required this.key, required this.file, required this.size, this.folder = 'uploads', this.origin = 'data_room'});

  /// Identifies the file in the draft, so the same one is not added twice.
  final String key;
  final UploadFile file;
  final int size;
  final String folder;

  /// `data_room` for documents, `intake` for what intake wrote (transcript, summary).
  final String origin;

  String get name => file.name;
}

/// The deal facts the web keeps under `deal`, by the names Lisa and voice use.
const dealFields = ['buyer', 'target', 'seller', 'price', 'structure', 'signing_date', 'cc_name', 'cc_firm', 'cc_email'];

/// Everything the lawyer is about to open a matter with. Nothing is created
/// until the review page's Open matter.
@immutable
class NewMatterDraft {
  const NewMatterDraft({
    this.clientMode = ClientMode.existing,
    this.clientId = '',
    this.clientName = '',
    this.name = '',
    this.number = '',
    required this.practice,
    required this.matterType,
    this.jurisdictions = const [],
    required this.region,
    this.classification = Classification.privilegedConfidential,
    this.playbook = '',
    this.team = const [],
    this.walled = const [],
    this.responsiblePartner = '',
    this.files = const [],
    required this.ai,
    required this.exec,
    this.objective = '',
    this.targetDate = '',
    this.deal = const {},
    this.courtCode = '',
    this.caseNumbers = const [],
  });

  /// A blank form for this deployment, dated [today] (the lawyer's own date).
  factory NewMatterDraft.empty(CountryLists c, DateTime today) => NewMatterDraft(
    practice: 'Corporate / M&A',
    matterType: 'Buy-side acquisition',
    region: c.code,
    ai: {
      'ai_permitted': 'yes',
      'permitted_uses': ['Document review and extraction', 'First drafts for ${c.lawyer} review'],
      'prohibited_uses': ['Model training on client data', 'Sending anything outside the firm without ${c.lawyer} approval'],
      'vendor_restrictions': 'Approved providers only; zero data retention',
      'residency': c.defaultResidency,
      'consent_reference': 'Firm engagement terms',
      'responsible_attorney': '',
      'effective_date': isoDay(today),
    },
    exec: {for (final r in riskClasses) r.key: r.defaultRule.wire},
  );

  final ClientMode clientMode;
  final String clientId;
  final String clientName;
  final String name;
  final String number;
  final String practice;
  final String matterType;
  final List<String> jurisdictions;

  /// `US` or `IN`: always the deployment's country.
  final String region;
  final Classification classification;

  /// Playbook id, or empty for none.
  final String playbook;

  /// User ids on the team besides the person opening the matter.
  final List<String> team;

  /// User ids screened from the matter.
  final List<String> walled;
  final String responsiblePartner;
  final List<DraftFile> files;

  /// The client's AI policy as the server stores it (`client_ai_policy`).
  final Map<String, Object?> ai;

  /// `class_0`..`class_4` to `automatic` / `approval` / `blocked`.
  final Map<String, String> exec;
  final String objective;

  /// `2027-05-12`, or empty.
  final String targetDate;

  /// [dealFields] to their values; missing means empty.
  final Map<String, String> deal;

  /// India: the court (`TSHC`, `APHC`, `other`) and case numbers, from a
  /// cause-list entry the advocate said is their case ("This is my case").
  final String courtCode;
  final List<String> caseNumbers;

  String dealValue(String field) => deal[field] ?? '';

  String get aiPermitted => '${ai['ai_permitted'] ?? ''}';
  String get residency => '${ai['residency'] ?? ''}';

  NewMatterDraft copyWith({
    ClientMode? clientMode,
    String? clientId,
    String? clientName,
    String? name,
    String? number,
    String? practice,
    String? matterType,
    List<String>? jurisdictions,
    Classification? classification,
    String? playbook,
    List<String>? team,
    List<String>? walled,
    String? responsiblePartner,
    List<DraftFile>? files,
    Map<String, Object?>? ai,
    Map<String, String>? exec,
    String? objective,
    String? targetDate,
    Map<String, String>? deal,
    String? courtCode,
    List<String>? caseNumbers,
  }) => NewMatterDraft(
    clientMode: clientMode ?? this.clientMode,
    clientId: clientId ?? this.clientId,
    clientName: clientName ?? this.clientName,
    name: name ?? this.name,
    number: number ?? this.number,
    practice: practice ?? this.practice,
    matterType: matterType ?? this.matterType,
    jurisdictions: jurisdictions ?? this.jurisdictions,
    region: region,
    classification: classification ?? this.classification,
    playbook: playbook ?? this.playbook,
    team: team ?? this.team,
    walled: walled ?? this.walled,
    responsiblePartner: responsiblePartner ?? this.responsiblePartner,
    files: files ?? this.files,
    ai: ai ?? this.ai,
    exec: exec ?? this.exec,
    objective: objective ?? this.objective,
    targetDate: targetDate ?? this.targetDate,
    deal: deal ?? this.deal,
    courtCode: courtCode ?? this.courtCode,
    caseNumbers: caseNumbers ?? this.caseNumbers,
  );

  /// With one deal fact changed.
  NewMatterDraft withDeal(String field, String value) => copyWith(deal: {...deal, field: value});

  /// With [patch] laid over the AI policy.
  NewMatterDraft withAi(Map<String, Object?> patch) => copyWith(ai: {...ai, ...patch});

  /// With [client] chosen, and the data handling it has on file (as picking it on the web does).
  NewMatterDraft withClient(FirmClient client) {
    final next = copyWith(clientMode: ClientMode.existing, clientId: client.id);
    final policy = clientPolicyPatch(client.aiPolicy);
    return policy == null ? next : next.withAi(policy);
  }
}

/// What a client's policy on file lays over the form, or null when it has none.
Map<String, Object?>? clientPolicyPatch(ClientAiPolicy p) {
  final has =
      p.aiPermitted != AiPermission.unknown ||
      p.permittedUses.isNotEmpty ||
      p.prohibitedUses.isNotEmpty ||
      p.vendorRestrictions.isNotEmpty ||
      p.residency.isNotEmpty ||
      p.consentReference.isNotEmpty ||
      p.responsibleAttorney.isNotEmpty ||
      p.effectiveDay != null;
  if (!has) return null;
  return {
    if (p.aiPermitted != AiPermission.unknown) 'ai_permitted': p.aiPermitted.wire,
    'permitted_uses': p.permittedUses,
    'prohibited_uses': p.prohibitedUses,
    if (p.vendorRestrictions.isNotEmpty) 'vendor_restrictions': p.vendorRestrictions,
    if (p.residency.isNotEmpty) 'residency': p.residency,
    if (p.consentReference.isNotEmpty) 'consent_reference': p.consentReference,
    if (p.responsibleAttorney.isNotEmpty) 'responsible_attorney': p.responsibleAttorney,
    if (p.effectiveDay != null) 'effective_date': p.effectiveDay.toString(),
  };
}

/// `2026-10-18` for the local date of [t].
String isoDay(DateTime t) => '${t.year.toString().padLeft(4, '0')}-${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')}';

/// The shortest objective `POST /matters/:id/objective` takes.
const minObjectiveLength = 8;

final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

/// What stops [step] from being complete, keyed by field (`client`, `name`,
/// `number`, `jurisdictions`, `partner`, `cc_email`), in the web's words.
Map<String, String> validateStep(NewMatterStep step, NewMatterDraft d) {
  final e = <String, String>{};
  switch (step) {
    case NewMatterStep.identity:
      if (d.clientMode == ClientMode.existing && d.clientId.isEmpty) e['client'] = 'Choose a client, or add a new one.';
      if (d.clientMode == ClientMode.newClient && d.clientName.trim().length < 2) e['client'] = 'Enter the client’s legal name.';
      if (d.name.trim().length < 2) e['name'] = 'Name the ${terms.matter}.';
      if (d.number.trim().isEmpty) e['number'] = 'A ${terms.firmNumberLower} is required for billing and the audit trail.';
      if (d.jurisdictions.isEmpty) e['jurisdictions'] = 'Add at least one governing jurisdiction.';
    case NewMatterStep.people:
      if (d.responsiblePartner.isEmpty) e['partner'] = 'Name the responsible partner. Partner-level approvals route to them.';
    case NewMatterStep.objective:
      // The server takes an objective of a sentence or more; a word or two would open the matter and then fail.
      final objective = d.objective.trim();
      if (objective.isNotEmpty && objective.length < minObjectiveLength) e['objective'] = 'Describe the outcome in a sentence, or leave it for later.';
      final cc = d.dealValue('cc_email').trim();
      if (cc.isNotEmpty && !_email.hasMatch(cc)) e['cc_email'] = 'That email address doesn’t look right.';
    case NewMatterStep.sources || NewMatterStep.execution || NewMatterStep.review:
      break;
  }
  return e;
}

/// Every gap before the review page, as "Step: what is missing".
List<String> missingBeforeReview(NewMatterDraft d) => [
  for (final s in NewMatterStep.values)
    if (!s.isReview)
      for (final msg in validateStep(s, d).values) '${s.label}: $msg',
];

/// The body of `POST /api/os/matters`, as the web's wizard sends it.
Map<String, Object?> matterRequestBody(NewMatterDraft d) {
  final ccName = d.dealValue('cc_name').trim();
  final ccFirm = d.dealValue('cc_firm').trim();
  final ccEmail = d.dealValue('cc_email').trim();
  final deal = <String, Object?>{
    for (final f in dealFields)
      if (!f.startsWith('cc_') && d.dealValue(f).trim().isNotEmpty) f: d.dealValue(f).trim(),
    if (ccName.isNotEmpty || ccFirm.isNotEmpty || ccEmail.isNotEmpty) 'counterparty_counsel': {'name': ccName, 'firm': ccFirm, 'email': ccEmail},
  };
  return {
    if (d.clientMode == ClientMode.existing) 'client_id': d.clientId else 'client_name': d.clientName.trim(),
    'name': d.name.trim(),
    'number': d.number.trim(),
    'practice': d.practice,
    'matter_type': d.matterType,
    'jurisdictions': d.jurisdictions,
    'region': d.region,
    'classification': d.classification.wire,
    'team': d.team,
    'walled_users': d.walled,
    if (d.responsiblePartner.isNotEmpty) 'responsible_partner': d.responsiblePartner,
    'client_ai_policy': d.ai,
    'execution_policy': d.exec,
    if (d.targetDate.isNotEmpty) 'target_date': d.targetDate,
    'deal': deal,
    if (d.playbook.isNotEmpty) 'playbook': d.playbook,
    if (d.courtCode.isNotEmpty) 'court_code': d.courtCode,
    if (d.caseNumbers.isNotEmpty) 'case_numbers': d.caseNumbers,
  };
}
