import 'citations.dart' show dedash;

/// Fallback for a value with no label yet: "data_privacy" reads "Data privacy".
String humanize(String? s) {
  final t = (s ?? '').replaceAll(RegExp(r'[._]+'), ' ').trim();
  return t.isEmpty ? '' : t[0].toUpperCase() + t.substring(1);
}

/// What each of Lisa's capabilities is called to a lawyer (`CAPABILITY_LABEL` on the web).
const capabilityLabels = <String, String>{
  'source.ingest': 'Index',
  'document.classify': 'Classify',
  'diligence.review': 'Review',
  'evidence.verify': 'Verify',
  'council.review': 'Council',
  'research.authority': 'Research',
  'judgment.collect': 'Judgment',
  'consent.matrix': 'Consent matrix',
  'issue.register': 'Issue register',
  'deadlines.track': 'Calendar',
  'memo.draft': 'Draft memo',
  'review_pack.prepare': 'Review pack',
  'workproduct.approve': 'Partner sign-off',
  'email.draft': 'Draft email',
  'email.send_external': 'Send email',
  'change.report': 'What changed',
  'matter.monitor': 'Monitor',
};

String capabilityLabel(String capability) => capabilityLabels[capability] ?? humanize(capability);

final _pointer = RegExp(r'\s*\((duplicate(?: of)?|see|same as|cf\.?|also)\s*:?\s*([a-z0-9]{15})\)', caseSensitive: false);
final _bareId = RegExp(r'\b(?=[a-z0-9]{15}\b)(?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{15}\b');

/// Lisa's older notes point at other issues by record id ("duplicate: 82adv...");
/// the phone has no register reference to show, so the pointer is dropped.
/// Same as the web's `cleanRefs` without a lookup.
String cleanRefs(String? text) => dedash(text ?? '')
    .replaceAll(_pointer, '')
    .replaceAll(_bareId, '')
    .replaceAll(RegExp(r'\(\s*\)'), '')
    .replaceAll(RegExp(r'[ \t]{2,}'), ' ')
    .replaceAllMapped(RegExp(r'[ \t]+([,.;:)])'), (m) => m[1]!)
    .trim();

final _modelTag = RegExp(r'\s·\s(?:anthropic|openai|google|typesafe|claude|gpt|gemini)[\w./:-]*(?:\s\(ZDR\))?', caseSensitive: false);

/// An audit line without the model that wrote it (`plainSummary` on the web).
/// The part of an activity summary after its actor. Many summaries are written
/// as "Jordan Smith reopened ..." and the row already starts with the actor's
/// name, which would read "Jordan Smith Jordan Smith reopened ..." (the web's
/// `summaryAfterActor`).
String summaryAfterActor(String summary, String actor) {
  final a = actor.trim();
  return a.isNotEmpty && summary.startsWith('$a ') ? summary.substring(a.length + 1) : summary;
}

String plainSummary(String summary, {String model = ''}) {
  var s = summary;
  if (model.isNotEmpty) s = s.split(' · $model').join();
  return dedash(s).replaceAll(_modelTag, '');
}
