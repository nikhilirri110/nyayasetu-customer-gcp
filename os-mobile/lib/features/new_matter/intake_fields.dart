import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../../core/api/api_client.dart' show UploadFile;
import '../../core/format.dart' show calendarDayLabel;
import '../../core/terms.dart';
import '../../data/models.dart';
import 'draft.dart';
import 'new_matter_lists.dart';

/// A field of the new-matter form by the name Lisa uses for it: what
/// `POST /api/os/intake` returns, and (for most of them) what voice fills
/// (`VOICE_FORM_FIELDS` in lib/os/voice-tools.ts). The web's `IntakeField`.
enum IntakeField {
  clientName('client_name', 'Client', NewMatterStep.identity),
  matterName('matter_name', 'Matter name', NewMatterStep.identity),
  matterNumber('matter_number', 'Matter number', NewMatterStep.identity),
  practice('practice', 'Practice', NewMatterStep.identity),
  matterType('matter_type', 'Matter type', NewMatterStep.identity),
  jurisdictions('jurisdictions', 'Jurisdictions', NewMatterStep.identity),
  region('region', 'Data region', NewMatterStep.identity),
  classification('classification', 'Classification', NewMatterStep.identity),
  playbook('playbook', 'Playbook', NewMatterStep.identity),
  responsiblePartner('responsible_partner', 'Responsible partner', NewMatterStep.people),
  team('team', 'Matter team', NewMatterStep.people, short: 'Team'),
  aiPermitted('ai_permitted', 'Does the client permit generative AI on this matter?', NewMatterStep.identity, short: 'AI permitted'),
  consentReference('consent_reference', 'Consent / engagement-letter reference', NewMatterStep.identity, short: 'Consent reference'),
  vendorRestrictions('vendor_restrictions', 'Vendor restrictions', NewMatterStep.identity),
  residency('residency', 'Data residency', NewMatterStep.identity),
  objective('objective', 'Objective', NewMatterStep.objective),
  targetDate('target_date', 'Target date', NewMatterStep.objective),
  buyer('buyer', 'Buyer', NewMatterStep.objective),
  target('target', 'Target', NewMatterStep.objective),
  seller('seller', 'Seller', NewMatterStep.objective),
  price('price', 'Price', NewMatterStep.objective),
  structure('structure', 'Structure', NewMatterStep.objective),
  signingDate('signing_date', 'Signing date', NewMatterStep.objective),
  ccName('cc_name', 'Name', NewMatterStep.objective, short: 'Opposing counsel'),
  ccFirm('cc_firm', 'Firm', NewMatterStep.objective, short: 'Counsel firm'),
  ccEmail('cc_email', 'Email', NewMatterStep.objective, short: 'Counsel email');

  const IntakeField(this.wire, this._label, this.step, {this.short});

  /// The name on the wire (`client_name`).
  final String wire;

  /// The label as the form shows it.
  final String _label;

  /// What it is called, in this site's words ([terms]).
  String get label => terms.apply(_label);

  /// The page of the form it is on.
  final NewMatterStep step;

  /// A label that makes sense on its own where [label] does not ("Name" is opposing counsel's).
  final String? short;

  /// A label that makes sense on its own, in a list of what Lisa filled.
  String get shortLabel => short ?? label;

  static IntakeField? fromWire(Object? raw) {
    for (final f in values) {
      if (f.wire == raw) return f;
    }
    return null;
  }

  bool get isDeal => dealFields.contains(wire);
}

/// The fields voice may fill (`VOICE_FORM_FIELDS`), by wire name.
const voiceFormFields = [
  'client_name',
  'matter_name',
  'matter_number',
  'practice',
  'matter_type',
  'jurisdictions',
  'classification',
  'playbook',
  'responsible_partner',
  'team',
  'objective',
  'target_date',
  'buyer',
  'target',
  'seller',
  'price',
  'structure',
  'signing_date',
  'cc_name',
  'cc_firm',
  'cc_email',
];

enum Confidence {
  high,
  medium,
  low;

  static Confidence fromWire(Object? raw) => switch (raw) {
    'low' => low,
    'medium' => medium,
    _ => high,
  };
}

/// One value Lisa proposes, with the words it came from.
@immutable
class IntakeValue {
  const IntakeValue({required this.field, required this.value, this.confidence = Confidence.high, this.source = '', this.quote = ''});

  final IntakeField field;
  final String value;
  final Confidence confidence;

  /// Name of the source it came from ("Call recording, 2:14 PM"), or empty.
  final String source;

  /// The words in the source the value was taken from.
  final String quote;
}

@immutable
class IntakeParty {
  const IntakeParty({required this.name, this.role = '', this.note = ''});

  final String name;
  final String role;
  final String note;
}

@immutable
class IntakeDate {
  const IntakeDate({required this.what, required this.date, this.deadline = false});

  final String what;
  final String date;
  final bool deadline;
}

@immutable
class IntakeQuestion {
  const IntakeQuestion({required this.question, this.why = ''});

  final String question;
  final String why;
}

/// What `POST /api/os/intake` answers: Lisa's reading of the intake material.
@immutable
class IntakeResult {
  const IntakeResult({
    this.reply = '',
    this.summary = '',
    this.fields = const [],
    this.parties = const [],
    this.facts = const [],
    this.dates = const [],
    this.questions = const [],
  });

  factory IntakeResult.fromJson(Object? json) {
    final m = json is Map ? json : const {};
    String s(Map x, String k) => x[k] is String ? x[k] as String : '';
    List<Map> list(String k) => [
      if (m[k] is List)
        for (final e in m[k] as List)
          if (e is Map) e,
    ];
    return IntakeResult(
      reply: s(m, 'reply'),
      summary: s(m, 'summary'),
      fields: [
        for (final f in list('fields'))
          if (IntakeField.fromWire(f['field']) case final field?)
            IntakeValue(
              field: field,
              value: s(f, 'value'),
              confidence: Confidence.fromWire(f['confidence']),
              source: s(f, 'source_name'),
              quote: s(f, 'quote'),
            ),
      ],
      parties: [
        for (final p in list('parties'))
          if (s(p, 'name').trim().isNotEmpty) IntakeParty(name: s(p, 'name'), role: s(p, 'role'), note: s(p, 'note')),
      ],
      facts: [
        if (m['facts'] is List)
          for (final f in m['facts'] as List)
            if (f is String && f.trim().isNotEmpty) f,
      ],
      dates: [
        for (final d in list('dates'))
          if (s(d, 'what').trim().isNotEmpty) IntakeDate(what: s(d, 'what'), date: s(d, 'date'), deadline: d['deadline'] == true),
      ],
      questions: [
        for (final q in list('questions'))
          if (s(q, 'question').trim().isNotEmpty) IntakeQuestion(question: s(q, 'question'), why: s(q, 'why')),
      ],
    );
  }

  final String reply;
  final String summary;
  final List<IntakeValue> fields;
  final List<IntakeParty> parties;
  final List<String> facts;
  final List<IntakeDate> dates;
  final List<IntakeQuestion> questions;
}

/// The firm's people, clients and playbooks, for turning names into ids.
@immutable
class FirmDirectory {
  const FirmDirectory({this.clients = const [], this.users = const [], this.playbooks = const []});

  final List<FirmClient> clients;
  final List<OsUser> users;
  final List<Playbook> playbooks;

  String userName(String id) {
    for (final u in users) {
      if (u.id == id) return u.name;
    }
    return '';
  }

  FirmClient? client(String id) {
    for (final c in clients) {
      if (c.id == id) return c;
    }
    return null;
  }

  Playbook? playbookById(String id) {
    for (final p in playbooks) {
      if (p.id == id) return p;
    }
    return null;
  }
}

String _lc(String s) => s.toLowerCase().replaceAll(RegExp(r'[.,]'), '').replaceAll(RegExp(r'\s+'), ' ').trim();

/// The item named [name]: an exact match first, then one whose name contains the other.
T? _pick<T>(Iterable<T> items, String name, String Function(T) nameOf) {
  final n = _lc(name);
  if (n.isEmpty) return null;
  for (final i in items) {
    if (_lc(nameOf(i)) == n) return i;
  }
  for (final i in items) {
    final g = _lc(nameOf(i));
    if (g.length > 3 && (g.contains(n) || n.contains(g))) return i;
  }
  return null;
}

List<String> _listOf(String v) => [
  for (final s in v.split(RegExp(r';|\n')))
    if (s.trim().isNotEmpty) s.trim(),
];

/// The field's value in the form, as text, for comparing and showing.
String currentValue(NewMatterDraft d, IntakeField f, FirmDirectory dir) => switch (f) {
  IntakeField.clientName => d.clientMode == ClientMode.existing ? (dir.client(d.clientId)?.name ?? '') : d.clientName,
  IntakeField.matterName => d.name,
  IntakeField.matterNumber => d.number,
  IntakeField.practice => d.practice,
  IntakeField.matterType => d.matterType,
  IntakeField.jurisdictions => d.jurisdictions.join('; '),
  IntakeField.region => d.region,
  IntakeField.classification => d.classification.wire,
  IntakeField.playbook => dir.playbookById(d.playbook)?.name ?? '',
  IntakeField.responsiblePartner => dir.userName(d.responsiblePartner),
  IntakeField.team => [for (final id in d.team) dir.userName(id)].where((n) => n.isNotEmpty).join('; '),
  IntakeField.aiPermitted => d.aiPermitted,
  IntakeField.consentReference => '${d.ai['consent_reference'] ?? ''}',
  IntakeField.vendorRestrictions => '${d.ai['vendor_restrictions'] ?? ''}',
  IntakeField.residency => d.residency,
  IntakeField.objective => d.objective,
  IntakeField.targetDate => d.targetDate,
  _ => d.dealValue(f.wire),
};

/// True when the form still shows [blank]'s value for [f]: nobody chose anything.
bool isDefault(NewMatterDraft d, IntakeField f, FirmDirectory dir, NewMatterDraft blank) => currentValue(d, f, dir) == currentValue(blank, f, dir);

/// A change to one field, and the value as the form will show it.
typedef FieldPatch = ({NewMatterDraft Function(NewMatterDraft d) apply, String shown});

const _monthWords = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/// `2027-05-12` from "2027-05-12", "May 12, 2027", "12 May 2027" or "12 May, 2027"; null otherwise.
CalendarDay? parseLooseDay(String raw) {
  final v = raw.trim();
  final iso = CalendarDay.tryParse(v);
  if (iso != null && RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(v)) return iso;
  int? month(String w) {
    final i = _monthWords.indexOf(w.toLowerCase().substring(0, w.length < 3 ? w.length : 3));
    return i < 0 ? null : i + 1;
  }

  CalendarDay? make(int y, int? m, int d) {
    if (m == null) return null;
    final check = DateTime.utc(y, m, d);
    return check.month == m && check.day == d ? CalendarDay(y, m, d) : null;
  }

  final mdy = RegExp(r'^([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$').firstMatch(v);
  if (mdy != null) return make(int.parse(mdy[3]!), month(mdy[1]!), int.parse(mdy[2]!));
  final dmy = RegExp(r'^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})$').firstMatch(v);
  if (dmy != null) return make(int.parse(dmy[3]!), month(dmy[2]!), int.parse(dmy[1]!));
  return null;
}

/// The change [raw] makes to field [f], or null when it does not fit the form
/// (a practice the deployment does not offer, a person who is not at the firm).
FieldPatch? patchFor(NewMatterDraft d, IntakeField f, String raw, FirmDirectory dir, CountryLists lists) {
  final v = raw.trim();
  if (v.isEmpty) return null;
  switch (f) {
    case IntakeField.clientName:
      final c = _pick(dir.clients, v, (x) => x.name);
      if (c != null) return (apply: (x) => x.withClient(c), shown: c.name);
      return (apply: (x) => x.copyWith(clientMode: ClientMode.newClient, clientName: v, clientId: ''), shown: '$v (new client)');
    case IntakeField.matterName:
      return (apply: (x) => x.copyWith(name: v), shown: v);
    case IntakeField.matterNumber:
      return (apply: (x) => x.copyWith(number: v), shown: v);
    case IntakeField.practice:
      final p = _pick(lists.practices, v, (x) => x);
      return p == null ? null : (apply: (x) => x.copyWith(practice: p), shown: p);
    case IntakeField.matterType:
      final t = _pick(lists.matterTypes, v, (x) => x);
      return t == null ? null : (apply: (x) => x.copyWith(matterType: t), shown: t);
    case IntakeField.jurisdictions:
      final j = _listOf(v);
      return j.isEmpty ? null : (apply: (x) => x.copyWith(jurisdictions: j), shown: j.join(', '));
    case IntakeField.region:
      // The region is the deployment's country, never taken from intake.
      return null;
    case IntakeField.classification:
      for (final c in classificationChoices) {
        if (c.wire == v || _lc(classificationLabel(c)) == _lc(v) || _lc(classificationShort(c)) == _lc(v)) {
          return (apply: (x) => x.copyWith(classification: c), shown: classificationLabel(c));
        }
      }
      return null;
    case IntakeField.playbook:
      final p = _pick(dir.playbooks, v, (x) => x.name);
      return p == null ? null : (apply: (x) => x.copyWith(playbook: p.id), shown: p.name);
    case IntakeField.responsiblePartner:
      final u = _pick(dir.users.where((x) => x.role == Role.partner || x.role == Role.associate), v, (x) => x.name);
      return u == null ? null : (apply: (x) => x.copyWith(responsiblePartner: u.id), shown: u.name);
    case IntakeField.team:
      final ids = [
        for (final n in _listOf(v))
          if (_pick(dir.users, n, (x) => x.name)?.id case final id? when id != d.responsiblePartner) id,
      ];
      if (ids.isEmpty) return null;
      final all = {...d.team, ...ids}.toList();
      return (
        apply: (x) => x.copyWith(team: {...x.team, ...ids}.where((id) => !x.walled.contains(id)).toList()),
        shown: all.map(dir.userName).where((n) => n.isNotEmpty).join(', '),
      );
    case IntakeField.aiPermitted:
      final l = _lc(v);
      final a = ['yes', 'no', 'conditional'].where(l.startsWith).firstOrNull;
      if (a == null) return null;
      return (apply: (x) => x.withAi({'ai_permitted': a}), shown: a == 'yes' ? 'Yes' : (a == 'no' ? 'No' : 'Conditional'));
    case IntakeField.consentReference:
      return (apply: (x) => x.withAi({'consent_reference': v}), shown: v);
    case IntakeField.vendorRestrictions:
      return (apply: (x) => x.withAi({'vendor_restrictions': v}), shown: v);
    case IntakeField.residency:
      final r = _pick(lists.residencyOptions, v, (x) => x);
      return r == null ? null : (apply: (x) => x.withAi({'residency': r}), shown: r);
    case IntakeField.objective:
      return (apply: (x) => x.copyWith(objective: v), shown: v);
    case IntakeField.targetDate:
      final day = parseLooseDay(v);
      return day == null ? null : (apply: (x) => x.copyWith(targetDate: day.iso), shown: calendarDayLabel(day));
    case IntakeField.buyer ||
        IntakeField.target ||
        IntakeField.seller ||
        IntakeField.price ||
        IntakeField.structure ||
        IntakeField.signingDate ||
        IntakeField.ccName ||
        IntakeField.ccFirm ||
        IntakeField.ccEmail:
      return (apply: (x) => x.withDeal(f.wire, v), shown: v);
  }
}

/// A value Lisa put in the form, with the words it came from.
@immutable
class AppliedField {
  const AppliedField({required this.field, required this.shown, this.confidence = Confidence.high, this.quote = '', this.source = ''});

  final IntakeField field;
  final String shown;
  final Confidence confidence;
  final String quote;
  final String source;

  NewMatterStep get step => field.step;
}

/// A value Lisa heard for a field the lawyer had already filled differently: offered, never written over.
@immutable
class FieldSuggestion extends AppliedField {
  const FieldSuggestion({required super.field, required super.shown, super.confidence, super.quote, super.source, required this.current, required this.apply});

  /// What the field holds now.
  final String current;
  final NewMatterDraft Function(NewMatterDraft d) apply;
}

/// The outcome of laying Lisa's values over the form.
class IntakeApplication {
  const IntakeApplication({required this.draft, required this.applied, required this.suggestions, required this.owned, required this.unused});

  final NewMatterDraft draft;
  final List<AppliedField> applied;
  final List<FieldSuggestion> suggestions;

  /// What Lisa last wrote, per field.
  final Map<IntakeField, String> owned;

  /// Values that did not fit the form or were already there.
  final List<IntakeValue> unused;
}

/// Lays [values] over [d]. A field that is empty, untouched since the form
/// opened, or still holding what Lisa last wrote ([owned]) takes the new value;
/// a field the lawyer changed is left alone and the value becomes a suggestion.
IntakeApplication applyIntake(
  NewMatterDraft d,
  List<IntakeValue> values,
  FirmDirectory dir,
  Map<IntakeField, String> owned,
  NewMatterDraft blank,
  CountryLists lists,
) {
  var draft = d;
  final applied = <AppliedField>[];
  final suggestions = <FieldSuggestion>[];
  final unused = <IntakeValue>[];
  final nextOwned = {...owned};
  for (final v in values) {
    final cur = currentValue(draft, v.field, dir);
    final p = patchFor(draft, v.field, v.value, dir, lists);
    if (p == null) {
      unused.add(v);
      continue;
    }
    final mine = cur.isEmpty || owned[v.field] == cur || isDefault(draft, v.field, dir, blank);
    if (!mine) {
      final next = currentValue(p.apply(draft), v.field, dir);
      if (_lc(next) != _lc(cur)) {
        suggestions.add(
          FieldSuggestion(field: v.field, shown: p.shown, confidence: v.confidence, quote: v.quote, source: v.source, current: cur, apply: p.apply),
        );
      } else {
        unused.add(v);
      }
      continue;
    }
    draft = p.apply(draft);
    nextOwned[v.field] = currentValue(draft, v.field, dir);
    applied.add(AppliedField(field: v.field, shown: p.shown, confidence: v.confidence, quote: v.quote, source: v.source));
  }
  return IntakeApplication(draft: draft, applied: applied, suggestions: suggestions, owned: nextOwned, unused: unused);
}

/// Parties that are already firm clients: a conflict check starts here.
List<(IntakeParty, FirmClient)> conflictHits(IntakeResult? r, FirmDirectory dir, String clientId) => [
  if (r != null)
    for (final p in r.parties)
      if (p.role != 'client')
        if (_pick(dir.clients, p.name, (c) => c.name) case final c? when c.id != clientId) (p, c),
];

// ---------------------------------------------------------------- what goes into the record

/// One transcript Lisa has read: a call recorded here or an uploaded recording.
typedef SpokenSource = ({String name, String text, double? seconds});

final _emDash = RegExp('\u2014');
String _esc(String s) => s.replaceAll(_emDash, ', ');

const _monthLong = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

DraftFile _md(String key, String name, String body) {
  final bytes = Uint8List.fromList(utf8.encode(body));
  return DraftFile(
    key: key,
    file: UploadFile(name: name, bytes: bytes),
    size: bytes.length,
    folder: 'intake',
    origin: 'intake',
  );
}

/// The intake transcript (recordings and the lawyer's notes) and Lisa's intake
/// summary, as Markdown documents that join the matter record when it opens.
List<DraftFile> intakeFiles(List<SpokenSource> spoken, IntakeResult? r, List<String> notes, DateTime when, CountryLists lists) {
  final date = '${_monthLong[when.month - 1]} ${when.day}, ${when.year}';
  final out = <DraftFile>[];
  final heard = spoken.where((s) => s.text.trim().isNotEmpty).toList();
  if (heard.isNotEmpty || notes.isNotEmpty) {
    final parts = [
      for (final s in heard)
        '## ${_esc(s.name)}\n\n${s.seconds != null && s.seconds! > 0 ? 'Length: ${(s.seconds! / 60).round() == 0 ? '<1' : (s.seconds! / 60).round()} min. ' : ''}'
            'Machine transcript. Names and figures may be misheard; check against the recording notes.\n\n${_esc(s.text.trim())}',
      if (notes.isNotEmpty) '## Lawyer\'s notes\n\n${notes.map((n) => '- ${_esc(n)}').join('\n')}',
    ];
    out.add(_md('intake:transcript', 'Intake transcript.md', '# Intake transcript\n\n$date\n\n${parts.join('\n\n')}\n'));
  }
  if (r != null && (r.summary.isNotEmpty || r.facts.isNotEmpty)) {
    String sec(String t, List<String> lines) => lines.isEmpty ? '' : '## $t\n\n${lines.join('\n')}\n\n';
    final body = StringBuffer('# Intake summary\n\nPrepared by Lisa from the intake material on $date. Lisa-prepared, for ${lists.lawyer} review.\n\n')
      ..write(r.summary.isNotEmpty ? '## Summary\n\n${_esc(r.summary)}\n\n' : '')
      ..write(sec('Parties', [for (final p in r.parties) '- ${_esc(p.name)} (${p.role})${p.note.isNotEmpty ? ': ${_esc(p.note)}' : ''}']))
      ..write(sec('Key facts', [for (final f in r.facts) '- ${_esc(f)}']))
      ..write(sec('Dates and deadlines', [for (final x in r.dates) '- ${x.deadline ? '**Deadline** ' : ''}${_esc(x.what)}: ${_esc(x.date)}']))
      ..write(sec('Open questions', [for (final q in r.questions) '- ${_esc(q.question)} (${_esc(q.why)})']));
    out.add(_md('intake:summary', 'Intake summary.md', '${body.toString().trim()}\n'));
  }
  return out;
}
