import 'package:pocketbase/pocketbase.dart';

import '../../core/terms.dart';

import '../../data/models.dart';

// What Admin reads about the firm beyond the shared `Firm` model, and the
// static governance facts the web's Trust center shows
// (components/os/admin/model-governance.tsx, registry-data.ts).

/// Who may do what in Admin, as the web's governance center decides it.
class AdminRights {
  const AdminRights(this.role);

  final Role role;

  bool get isAdmin => role == Role.admin;

  /// Firm controls and compliance controls: admins and partners.
  bool get canEditFirm => role == Role.admin || role == Role.partner;

  /// What phone notifications show: administrators alone.
  bool get canEditPushPrivacy => isAdmin;

  /// Billing and data exports are shown to admins only.
  bool get seesBilling => isAdmin;
  bool get seesData => isAdmin;
}

/// A firm switch in Model governance: the `POST /api/os/firm` key, its label,
/// and what it means on and off.
class FirmToggle {
  const FirmToggle(this.key, this.label, this.on, this.off, {this.adminOnly = false});

  final String key;
  final String label;
  final String on;
  final String off;

  /// Only an administrator may change it (the server enforces the same).
  final bool adminOnly;
}

/// The switches, in the web's order. The copy is the web's, with the words the
/// phone avoids replaced.
List<FirmToggle> firmToggles({required bool india}) => [
  const FirmToggle(
    'decision_checks',
    'Calibrated decision checks (Jev)',
    'Each issue gets a calibrated support and consent check. Weakly supported issues go to the Council, never to a lawyer as settled.',
    'No third-party check model is called. Issues go straight to evidence verification and the Council.',
  ),
  FirmToggle(
    'independent_council',
    'Independent Council reviewer',
    'High-severity and ambiguous issues are re-read by a second model family (GPT-6, US Azure, zero retention). Disagreement is shown, never averaged away.',
    'The Council runs on Claude only. No ${terms.matter} text goes to a second model provider.',
  ),
  FirmToggle(
    'voice_agent',
    'Lisa voice',
    'Speech runs on Gemini Live in a Google US region${india ? ', outside India' : ''}, with no training on firm data. Voice cannot approve or send, and never touches restricted or region-locked matters.',
    'The voice button is hidden. No audio leaves the firm.',
  ),
  FirmToggle(
    'knowledge_graph',
    'Knowledge graph',
    'Lisa maps each ${terms.matter} into people, organisations, events, laws and claims, with verified quotes. A one-off model cost per ${terms.matter}.',
    'No graph is built. The Graph tab is hidden and Lisa answers from document passages only.',
  ),
  FirmToggle(
    'web_browser',
    "Lisa's browser",
    'Each ${terms.matter} gets its own browser that Lisa can work in on the web (court portals, agency sites, forms). Lawyers watch it live and can take over from the phone or a computer. She stops for CAPTCHAs and logins, and before anything is submitted, paid, filed or sent.',
    'Lisa does not browse the web. The Browser tab and page are hidden.',
  ),
  const FirmToggle(
    'email_triage',
    'Email triage',
    'Lawyers connect their own mailbox. Lisa sorts new mail and drafts replies; nothing is sent.',
    'No mailbox can be connected. The Inbox is hidden.',
  ),
  const FirmToggle(
    'calendar',
    'Calendar',
    'Lawyers can connect their own calendar (read only unless they choose to add events) and see hearings, deadlines, tasks and clashes in one place.',
    'No calendar can be connected. The Calendar page is hidden.',
  ),
  const FirmToggle(
    'daily_brief',
    'Daily brief and reminders',
    'Lawyers can turn on a morning and end-of-day brief, and email reminders 3 days and 1 day before hearings and filing deadlines.',
    'No briefs or reminders are sent.',
  ),
  const FirmToggle(
    'hearing_capture',
    'Hearing notes',
    'Lawyers add notes after a hearing; Lisa proposes the next date, deadlines and tasks with the quote behind each. Nothing changes until someone approves.',
    'No hearing notes. Dates and tasks are added by hand.',
  ),
  FirmToggle(
    'closure_workflow',
    '${terms.Matter} closure',
    'Closing a ${terms.matter} is a checklist, with a closure report and lessons learned drafted by Lisa for review.',
    '${terms.Matters} close without a checklist.',
  ),
  FirmToggle(
    'knowledge_cards',
    'Knowledge cards',
    'A closed ${terms.matter} suggests one anonymised lesson for the whole firm. It is searchable only after a knowledge lawyer, partner or admin approves it.',
    'Lessons stay inside each ${terms.matter}.',
  ),
  FirmToggle(
    'push_show_matter',
    'Show the ${terms.matter} reference in phone notifications',
    "A notification on a lawyer's phone carries the ${terms.matter}'s short reference, so it can show on a lock screen. Nothing else about the ${terms.matter}, client or documents is ever included.",
    'Phone notifications only say that something needs attention. They never name a ${terms.matter}, client or document.',
    adminOnly: true,
  ),
  FirmToggle(
    'single_region',
    'Require single-region processing',
    india
        ? "Every ${terms.matter} stays in India. Until Claude on AWS Bedrock in Mumbai is live, Lisa's model steps fail closed."
        : 'Every ${terms.matter} stays in its own region. Where Claude is not pinned there, model steps fail closed.',
    "Residency follows each client's policy.",
  ),
];

const _workflowFlags = {'email_triage', 'calendar', 'daily_brief', 'hearing_capture', 'closure_workflow', 'knowledge_cards'};

/// The firm record as Model governance reads it.
class FirmGovernance {
  const FirmGovernance({this.name = '', this.modelPolicy = const {}, this.singleRegion = false, this.pushShowMatter = false, this.defaults = const {}, this.residencyNote = '', this.updated = ''});

  factory FirmGovernance.fromRecord(RecordModel r) {
    final settings = r.data['settings'];
    final s = settings is Map ? settings : const {};
    final mp = s['model_policy'];
    final residency = s['residency'];
    final policy = s['default_execution_policy'];
    return FirmGovernance(
      name: '${r.data['name'] ?? ''}',
      modelPolicy: mp is Map ? Map<String, Object?>.from(mp) : const {},
      singleRegion: residency is Map && residency['single_region'] == true,
      residencyNote: residency is Map ? '${residency['note'] ?? ''}' : '',
      pushShowMatter: r.data['push_show_matter'] == true,
      defaults: policy is Map ? {for (final e in policy.entries) '${e.key}': '${e.value}'} : const {},
      updated: '${r.data['updated'] ?? ''}',
    );
  }

  final String name;
  final Map<String, Object?> modelPolicy;
  final bool singleRegion;
  final bool pushShowMatter;
  final Map<String, String> defaults;
  final String residencyNote;
  final String updated;

  /// A switch's stored value, with the engine's defaults: voice, browser and
  /// the lawyer workflows are off unless turned on; the rest on unless turned off.
  bool value(String key) {
    if (key == 'single_region') return singleRegion;
    if (key == 'push_show_matter') return pushShowMatter;
    if (key == 'voice_agent' || key == 'web_browser' || _workflowFlags.contains(key)) return modelPolicy[key] == true;
    return modelPolicy[key] != false;
  }

  /// The firm's default rule for a risk class, with the web's defaults.
  ExecutionRule ruleFor(int cls) {
    const fallback = ['automatic', 'automatic', 'automatic', 'approval', 'blocked'];
    return ExecutionRule.fromWire(defaults['class_$cls'] ?? fallback[cls]);
  }
}

/// A risk class row: label, what the class covers, and its floor.
class RiskClassRow {
  const RiskClassRow(this.cls, this.label, this.explain, {this.floor});

  final int cls;
  final String label;
  final String explain;
  final String? floor;
}

List<RiskClassRow> get riskClassRows => [
  RiskClassRow(0, 'Read-only', 'Automatic where the user and ${terms.matter} permit access. Nothing leaves or changes.'),
  const RiskClassRow(1, 'Internal derivation', 'Automatic; every output is labelled as Lisa-prepared until a lawyer reviews it.'),
  const RiskClassRow(2, 'Internal system change', 'Configurable. Require approval where client or firm policy says so.'),
  const RiskClassRow(3, 'External communication', 'Always stops for a named lawyer. The approved payload is hashed; any edit after approval voids it.', floor: 'Cannot be automatic'),
  const RiskClassRow(4, 'Legally consequential', 'Lisa may prepare, but never executes. A hard floor no matter policy can lower.', floor: 'Locked: never executed by Lisa'),
];

String ruleLabel(ExecutionRule r) => switch (r) {
  ExecutionRule.automatic => 'Automatic',
  ExecutionRule.approval => 'Lawyer approval',
  ExecutionRule.blocked => 'Blocked',
  ExecutionRule.unknown => 'Not set',
};

/// One model this deployment calls (`GET /api/os/deployment`).
class DeployedModel {
  const DeployedModel({required this.id, required this.family, required this.role, required this.where, required this.running, this.toggle});

  final String id;
  final String family;
  final String role;
  final String where;
  final bool running;

  /// The firm switch that turns it off, if any.
  final String? toggle;
}

List<DeployedModel> deployedModels(Map<String, dynamic> d) {
  Map m(Object? v) => v is Map ? v : const {};
  final claude = m(d['claude']);
  final reviewer = m(d['reviewer']);
  final decisions = m(d['decisions']);
  final voice = m(d['voice']);
  final transcription = m(d['transcription']);
  return [
    for (final model in (claude['models'] as List? ?? const []).whereType<Map>())
      DeployedModel(
        id: '${model['id'] ?? ''}',
        family: 'Anthropic Claude',
        role: [for (final r in (model['roles'] as List? ?? const [])) '$r'].join(', '),
        where: '${claude['where'] ?? ''}',
        running: true,
      ),
    DeployedModel(
      id: '${reviewer['model'] ?? ''}'.isEmpty ? 'openai/gpt-6-sol' : '${reviewer['model']}',
      family: 'OpenAI GPT-6',
      role: 'Independent Council reviewer',
      where: 'OpenRouter, US',
      running: reviewer['running'] == true,
      toggle: 'independent_council',
    ),
    DeployedModel(id: '${decisions['model'] ?? ''}', family: 'TypeSafe Jev', role: 'Calibrated decision checks', where: 'OpenRouter, US', running: decisions['running'] == true, toggle: 'decision_checks'),
    DeployedModel(id: '${voice['model'] ?? ''}', family: 'Google Gemini Live', role: 'Lisa voice (speech only; answers come from Claude)', where: '${voice['where'] ?? ''}', running: true, toggle: 'voice_agent'),
    DeployedModel(
      id: '${transcription['model'] ?? ''}',
      family: transcription['region'] == 'LOCAL' ? 'Whisper' : 'Google Gemini',
      role: 'Transcribing intake recordings',
      where: '${transcription['where'] ?? ''}',
      running: true,
    ),
  ];
}

/// Seeded records sometimes carry an em dash; the phone never shows one.
String noDash(String s) => s.split(String.fromCharCode(0x2014)).map((p) => p.trim()).join(': ');
