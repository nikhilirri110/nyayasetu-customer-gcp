import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/models.dart' show Classification;

/// The lists the new-matter form offers, by deployment: the web's
/// `lib/os/country.ts`. A deployment is either the US site or the India site;
/// the phone knows which from the site it signed in to (a custom address is
/// treated as the US site, as `lawyerWord` does).
class CountryLists {
  const CountryLists({
    required this.code,
    required this.name,
    required this.regionHint,
    required this.lawyer,
    required this.jurisdictions,
    required this.practices,
    required this.matterTypes,
    required this.residencyOptions,
    required this.defaultResidency,
  });

  /// `US` or `IN`, what a matter's region is.
  final String code;
  final String name;
  final String regionHint;

  /// "attorney" or "lawyer".
  final String lawyer;
  final List<String> jurisdictions;
  final List<String> practices;
  final List<String> matterTypes;
  final List<String> residencyOptions;
  final String defaultResidency;

  String get lawyerCapital => '${lawyer[0].toUpperCase()}${lawyer.substring(1)}';

  static CountryLists get us => CountryLists(
    code: 'US',
    name: 'United States',
    regionHint: '${terms.Matter} data is stored and processed in the United States.',
    lawyer: 'attorney',
    jurisdictions: ['Delaware', 'New York', 'California', 'Texas', 'Federal', 'England & Wales', 'Singapore'],
    practices: [
      'Corporate / M&A',
      'Private equity',
      'Venture / growth equity',
      'Finance',
      'Commercial contracts',
      'Litigation',
      'Regulatory',
      'Real estate',
      'Employment',
      'Immigration',
      'Personal injury',
    ],
    matterTypes: [
      'Buy-side acquisition',
      'Sell-side acquisition',
      'Merger',
      'Minority investment',
      'Financing',
      'Contract portfolio review',
      'Regulatory review',
      'Dispute',
      'Personal injury claim',
      'Immigration petition',
      'Removal defense',
      'Other',
    ],
    residencyOptions: ['United States', 'United States single-region', 'No residency restriction'],
    defaultResidency: 'United States',
  );

  static CountryLists get india => CountryLists(
    code: 'IN',
    name: 'India',
    regionHint: 'This is the India site: ${terms.matters} are Indian ${terms.matters}, stored in India.',
    lawyer: 'lawyer',
    jurisdictions: ['India', 'Delhi', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'Telangana', 'Gujarat', 'West Bengal', 'Singapore', 'England & Wales'],
    practices: [
      'Corporate / M&A',
      'Private equity',
      'Venture / growth equity',
      'Banking & finance',
      'Commercial contracts',
      'Litigation',
      'Arbitration',
      'Insolvency (IBC)',
      'Regulatory',
      'Real estate',
      'Employment',
      'Intellectual property',
      'Tax',
    ],
    matterTypes: [
      'Buy-side acquisition',
      'Sell-side acquisition',
      'Scheme of arrangement',
      'Minority investment',
      'Financing',
      'Contract portfolio review',
      'Regulatory review',
      'Dispute',
      'Arbitration',
      'Writ petition',
      'Insolvency (CIRP)',
      'Other',
    ],
    residencyOptions: ['India', 'India single-region', 'No residency restriction'],
    defaultResidency: 'India',
  );

  static CountryLists of(Site site) => site == Site.india ? india : us;
}

/// The classifications a new matter can take, in the order offered.
const classificationChoices = [Classification.privilegedConfidential, Classification.confidential, Classification.internal];

/// "Privileged & confidential" as the review shows it.
String classificationLabel(Classification c) => switch (c) {
  Classification.privilegedConfidential => 'Privileged & confidential',
  Classification.confidential => 'Confidential',
  Classification.internal => 'Internal',
  Classification.unknown => '',
};

/// "Privileged" on the segmented control, where space is short.
String classificationShort(Classification c) => c == Classification.privilegedConfidential ? 'Privileged' : classificationLabel(c);

/// What Lisa may do unaided for one risk class (`execution_policy.class_N`).
enum ExecutionRule {
  automatic('automatic'),
  approval('approval'),
  blocked('blocked');

  const ExecutionRule(this.wire);

  final String wire;

  static ExecutionRule? fromWire(String? raw) {
    for (final r in values) {
      if (r.wire == raw) return r;
    }
    return null;
  }

  String label(CountryLists c) => switch (this) {
    ExecutionRule.automatic => 'Automatic',
    ExecutionRule.approval => '${c.lawyerCapital} approval',
    ExecutionRule.blocked => 'Blocked',
  };
}

/// One risk class of the execution policy, as the web's `RISK_CLASSES`.
class RiskClassRow {
  const RiskClassRow({
    required this.cls,
    required this.label,
    required this.examples,
    required this.allowed,
    required this.defaultRule,
    this.lockedNote,
    required this.explainFor,
  });

  final int cls;
  final String label;
  final List<String> examples;
  final List<ExecutionRule> allowed;
  final ExecutionRule defaultRule;
  final String? lockedNote;
  final String Function(CountryLists c) explainFor;

  String get key => 'class_$cls';

  /// Only one rule allowed: shown, not chosen.
  bool get locked => allowed.length == 1;
}

String _c0(CountryLists _) => 'Automatic where the user and ${terms.matter} permit access. Nothing leaves or changes.';
String _c1(CountryLists _) => 'Automatic; every output is labeled as Lisa-prepared until a lawyer reviews it.';
String _c2(CountryLists _) => 'Configurable. Require approval where client or firm policy says so.';
String _c3(CountryLists c) => 'Always stops for a named ${c.lawyer}. The approved payload is hashed; any edit after approval voids it.';
String _c4(CountryLists _) => 'Lisa may prepare, but never executes. A hard floor no matter policy can lower.';

List<RiskClassRow> get riskClasses => <RiskClassRow>[
  RiskClassRow(
    cls: 0,
    label: 'Read-only',
    examples: ['Retrieve ${terms.matter} documents', 'Search authorized research', 'Inspect email metadata'],
    allowed: [ExecutionRule.automatic, ExecutionRule.approval],
    defaultRule: ExecutionRule.automatic,
    explainFor: _c0,
  ),
  const RiskClassRow(
    cls: 1,
    label: 'Internal derivation',
    examples: ['Extract facts', 'Create issue table', 'Create internal summary', 'Draft research memo'],
    allowed: [ExecutionRule.automatic, ExecutionRule.approval],
    defaultRule: ExecutionRule.automatic,
    explainFor: _c1,
  ),
  RiskClassRow(
    cls: 2,
    label: 'Internal system change',
    examples: ['Add a ${terms.matter} task', 'Add a deadline', 'Write DMS metadata', 'File an internal draft'],
    allowed: [ExecutionRule.automatic, ExecutionRule.approval],
    defaultRule: ExecutionRule.automatic,
    explainFor: _c2,
  ),
  const RiskClassRow(
    cls: 3,
    label: 'External communication',
    examples: ['Send external email', 'Send client deliverable', 'Update client portal'],
    allowed: [ExecutionRule.approval, ExecutionRule.blocked],
    defaultRule: ExecutionRule.approval,
    lockedNote: 'Cannot be automatic',
    explainFor: _c3,
  ),
  const RiskClassRow(
    cls: 4,
    label: 'Legally consequential',
    examples: ['Court filing', 'Execution / signature', 'Settlement transmission', 'Payment', 'Deletion of held material', 'Conflict waiver'],
    allowed: [ExecutionRule.blocked],
    defaultRule: ExecutionRule.blocked,
    lockedNote: 'Locked: never executed by Lisa',
    explainFor: _c4,
  ),
];
