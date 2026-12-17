import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/terms.dart';

import 'record_reader.dart';

enum ConversationMode implements WireEnum {
  listening('listening'),
  interactive('interactive'),
  unknown('');

  const ConversationMode(this.wire);

  @override
  final String wire;

  static ConversationMode fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Where a conversation is: recording, Lisa reading it, ready to file, filed,
/// or failed. `discarded`: the lawyer set it aside ("Set aside"; the recording
/// and transcript are kept); treat it as closed.
enum ConversationStatus implements WireEnum {
  recording('recording'),
  processing('processing'),
  ready('ready'),
  filed('filed'),
  failed('failed'),
  discarded('discarded'),
  unknown('');

  const ConversationStatus(this.wire);

  @override
  final String wire;

  static ConversationStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Who a voice in the conversation is.
enum SpeakerRole implements WireEnum {
  advocate('advocate'),
  client('client'),
  other('other'),
  unknown('');

  const SpeakerRole(this.wire);

  @override
  final String wire;

  static SpeakerRole fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// "Advocate", "Client", "Other"; empty when not known yet.
  String get label => switch (this) {
    advocate => 'Advocate',
    client => 'Client',
    other => 'Other',
    unknown => '',
  };

  /// The role one tap on a speaker's chip moves to.
  SpeakerRole get next => switch (this) {
    advocate => client,
    client => other,
    other || unknown => advocate,
  };
}

/// One turn of speech (`segments[]`).
@immutable
class ConversationSegment {
  const ConversationSegment({this.index = 0, this.speaker = '', this.role = SpeakerRole.unknown, this.start = 0, this.end = 0, this.text = '', this.lang = ''});

  factory ConversationSegment.fromFields(Fields f) => ConversationSegment(
    index: f.integer('i'),
    speaker: f.str('speaker'),
    role: SpeakerRole.fromWire(f.data['role']),
    start: f.number('start'),
    end: f.number('end'),
    text: f.str('text'),
    lang: f.str('lang'),
  );

  final int index;

  /// The diarization label, `A`, `B`...
  final String speaker;
  final SpeakerRole role;

  /// Seconds from the start of the recording.
  final double start;
  final double end;
  final String text;
  final String lang;
}

/// A voice and the role Lisa (or the lawyer) gave it (`speakers[]`).
@immutable
class ConversationSpeaker {
  const ConversationSpeaker({
    this.label = '',
    this.role = SpeakerRole.unknown,
    this.name = '',
    this.confidence = 0,
    this.nameConfidence = 0,
    this.edited = false,
  });

  factory ConversationSpeaker.fromFields(Fields f) => ConversationSpeaker(
    label: f.str('label'),
    role: SpeakerRole.fromWire(f.data['role']),
    name: f.str('name'),
    confidence: f.number('confidence'),
    // A record made before names were scored has a name only when it was said: shown.
    nameConfidence: f.data['name_confidence'] == null && f.str('name').trim().isNotEmpty ? 1 : f.number('name_confidence'),
    edited: f.boolean('edited'),
  );

  final String label;
  final SpeakerRole role;
  final String name;

  /// How sure Lisa is of the role, 0 to 1.
  final double confidence;

  /// How sure Lisa is of the name, 0 to 1 (`name_confidence`).
  final double nameConfidence;

  /// The lawyer set the role or name by hand; Lisa leaves it as set.
  final bool edited;

  /// Lisa is sure enough of the name to show it (or the lawyer typed it).
  bool get nameShown => name.trim().isNotEmpty && (edited || nameConfidence >= speakerNameConfidence);
}

/// A name shows on a speaker's badge from this confidence (the engine's rule).
const speakerNameConfidence = 0.8;

/// Where Lisa is with a conversation after Send (`progress.stage`). `sending`
/// is never written by the server: the phone shows it from its own queue.
enum ProgressStage implements WireEnum {
  sending('sending'),
  transcribing('transcribing'),
  understanding('understanding'),
  matching('matching'),
  gaps('gaps'),
  done('done'),
  failed('failed'),
  unknown('');

  const ProgressStage(this.wire);

  @override
  final String wire;

  static ProgressStage fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// The stage in words, for the bar.
  String get label => switch (this) {
    sending => 'Sending recording',
    transcribing => 'Transcribing',
    understanding => 'Understanding the conversation',
    matching => 'Checking your ${terms.matters}',
    gaps => 'Finding what is missing',
    done || failed || unknown => '',
  };

  /// Lisa is still working on it.
  bool get running => this == sending || this == transcribing || this == understanding || this == matching || this == gaps;
}

/// `progress`: {stage, pct, eta_seconds, updated}.
@immutable
class ConversationProgress {
  const ConversationProgress({this.stage = ProgressStage.unknown, this.pct = 0, this.etaSeconds, this.updated});

  static ConversationProgress? fromJson(Object? json) {
    if (json is! Map) return null;
    final f = Fields.fromJson(json);
    final stage = ProgressStage.fromWire(f.data['stage']);
    if (stage == ProgressStage.unknown) return null;
    final eta = f.data['eta_seconds'];
    return ConversationProgress(stage: stage, pct: f.number('pct').clamp(0, 100).toDouble(), etaSeconds: eta is num ? eta.toDouble() : null, updated: f.date('updated'));
  }

  final ProgressStage stage;

  /// 0 to 100.
  final double pct;

  /// Roughly how long is left, as of [updated]; null when not known.
  final double? etaSeconds;
  final DateTime? updated;

  /// Seconds left at [now]: the estimate less the time since it was written.
  double? secondsLeft(DateTime now) {
    final eta = etaSeconds;
    if (eta == null) return null;
    final since = updated == null ? 0 : now.difference(updated!).inMilliseconds / 1000;
    final left = eta - (since < 0 ? 0 : since);
    return left < 0 ? 0 : left;
  }
}

/// Where a question Lisa suggested stands.
enum SuggestionState implements WireEnum {
  open('open'),
  asked('asked'),
  dismissed('dismissed');

  const SuggestionState(this.wire);

  @override
  final String wire;

  static SuggestionState fromWire(Object? raw) => wireEnum(values, raw, open);
}

/// A question the advocate may not have asked yet (`suggestions[]`).
@immutable
class ConversationSuggestion {
  const ConversationSuggestion({required this.id, this.question = '', this.why = '', this.state = SuggestionState.open});

  factory ConversationSuggestion.fromFields(Fields f) =>
      ConversationSuggestion(id: f.str('id'), question: f.str('question'), why: f.str('why'), state: SuggestionState.fromWire(f.data['state']));

  final String id;
  final String question;
  final String why;
  final SuggestionState state;

  ConversationSuggestion withState(SuggestionState s) => ConversationSuggestion(id: id, question: question, why: why, state: s);
}

/// One value Lisa took from the conversation, with the words it came from.
@immutable
class ExtractedValue {
  const ExtractedValue({required this.field, this.value = '', this.quote = '', this.confidence = ''});

  final String field;
  final String value;
  final String quote;
  final String confidence;
}

/// What Lisa took from the conversation (`extraction`): the intake result's
/// shape plus `court`, `court_code`, `case_type`, `case_numbers[]`, `cnr`,
/// `client_phone`, `client_language`, `client_name`, `matter_name`,
/// `counterparty`, and `candidates[]` (the near matters when `match` is null).
@immutable
class ConversationExtraction {
  const ConversationExtraction({
    this.summary = '',
    this.fields = const [],
    this.facts = const [],
    this.parties = const [],
    this.court = '',
    this.courtCode = '',
    this.caseType = '',
    this.caseNumbers = const [],
    this.cnr = '',
    this.clientPhone = '',
    this.clientLanguage = '',
    this.clientName = '',
    this.matterName = '',
    this.counterparty = '',
    this.candidates = const [],
    this.quotes = const {},
  });

  factory ConversationExtraction.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    final rawQuotes = f.data['quotes'];
    return ConversationExtraction(
      summary: f.str('summary'),
      fields: f
          .objects('fields', (x) => ExtractedValue(field: x.str('field'), value: x.str('value'), quote: x.str('quote'), confidence: x.str('confidence')))
          .where((v) => v.field.isNotEmpty)
          .toList(),
      facts: [
        for (final x in f.list('facts'))
          if (x is String && x.trim().isNotEmpty) x,
      ],
      parties: f.objects('parties', (x) => (name: x.str('name'), role: x.str('role'))).where((p) => p.name.trim().isNotEmpty).toList(),
      court: f.str('court'),
      courtCode: f.str('court_code'),
      caseType: f.str('case_type'),
      caseNumbers: f.strings('case_numbers'),
      cnr: f.str('cnr'),
      clientPhone: f.str('client_phone'),
      clientLanguage: f.str('client_language'),
      clientName: f.str('client_name'),
      matterName: f.str('matter_name'),
      counterparty: f.str('counterparty'),
      candidates: [for (final c in f.list('candidates')) ?ConversationMatch.fromJson(c)],
      quotes: {
        if (rawQuotes is Map)
          for (final e in rawQuotes.entries)
            if (e.value is String && (e.value as String).trim().isNotEmpty) '${e.key}': e.value as String,
      },
    );
  }

  final String summary;
  final List<ExtractedValue> fields;
  final List<String> facts;
  final List<({String name, String role})> parties;

  /// The court as said ("the Telangana High Court").
  final String court;

  /// `TSHC`, `APHC`, `other` or empty: the court as Lisa read it.
  final String courtCode;
  final String caseType;
  final List<String> caseNumbers;
  final String cnr;
  final String clientPhone;

  /// `te`, `hi`, `en` or empty.
  final String clientLanguage;
  final String clientName;
  final String matterName;
  final String counterparty;

  /// Up to three near matters (score 0.5 or more), offered when Lisa was not
  /// sure enough to name one (no strong match, or two too close to call).
  final List<ConversationMatch> candidates;

  /// The words each value outside [fields] came from (client_phone,
  /// case_numbers, court, counterparty, case_type), verbatim from a turn.
  final Map<String, String> quotes;

  bool get isEmpty => fields.isEmpty && court.isEmpty && caseType.isEmpty && caseNumbers.isEmpty && clientPhone.isEmpty;

  /// The quote for [field] among [fields], else from [quotes], or empty.
  String quoteFor(String field) {
    final q = fields.where((v) => v.field == field).firstOrNull?.quote ?? '';
    return q.isNotEmpty ? q : quotes[field] ?? '';
  }
}

/// The existing matter the conversation sounds like (`match`), or one of the
/// near ones (`extraction.candidates[]`), with the matter's name and number.
@immutable
class ConversationMatch {
  const ConversationMatch({this.matter = '', this.score = 0, this.reasons = const [], this.name = '', this.number = ''});

  static ConversationMatch? fromJson(Object? json) {
    if (json is! Map) return null;
    final f = Fields.fromJson(json);
    if (f.str('matter').isEmpty) return null;
    return ConversationMatch(matter: f.str('matter'), score: f.number('score'), reasons: f.strings('reasons'), name: f.str('name'), number: f.str('number'));
  }

  final String matter;

  /// 0 to 1.
  final double score;
  final List<String> reasons;

  /// The matter's name and number, as the server read them.
  final String name;
  final String number;

  /// At or above this Lisa offers the match first (spec 2.1).
  static const threshold = 0.80;

  bool get strong => score >= threshold;

  /// "Reddy v. State, WP/1234/2026"; empty when the server sent no name.
  String get title => [name.trim(), number.trim()].where((s) => s.isNotEmpty).join(', ');
}

/// Something the matter still needs, as a plain question (`gaps[]`).
@immutable
class ConversationGap {
  const ConversationGap({
    required this.id,
    this.field = '',
    this.question = '',
    this.questionClient = '',
    this.why = '',
    this.answered = false,
    this.answer = '',
    this.quote = '',
    this.source = '',
  });

  factory ConversationGap.fromFields(Fields f) => ConversationGap(
    id: f.str('id'),
    field: f.str('field'),
    question: f.str('question'),
    questionClient: f.str('question_client'),
    why: f.str('why'),
    answered: f.boolean('answered'),
    answer: f.str('answer'),
    quote: f.str('quote'),
    source: f.str('source'),
  );

  final String id;
  final String field;

  /// For the advocate.
  final String question;

  /// As Lisa asks the client, in the client's language.
  final String questionClient;
  final String why;
  final bool answered;
  final String answer;
  final String quote;

  /// Where the answer came from (`client_call`, `conversation`...).
  final String source;
}

/// A recorded piece of the conversation (`audio[]`).
@immutable
class ConversationAudio {
  const ConversationAudio({this.source = '', this.file = '', this.seconds = 0});

  final String source;
  final String file;
  final double seconds;
}

/// A conversation Lisa listened to (collection `conversations`).
class Conversation extends OsRecord {
  const Conversation({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.matter = '',
    this.startedBy = '',
    this.mode = ConversationMode.unknown,
    this.status = ConversationStatus.unknown,
    this.languages = const [],
    this.segments = const [],
    this.speakers = const [],
    this.summary = '',
    this.extraction = const ConversationExtraction(),
    this.match,
    this.gaps = const [],
    this.audio = const [],
    this.error = '',
    this.discardedAt,
    this.discardedBy = '',
    this.prevStatus = ConversationStatus.unknown,
    this.progress,
    this.suggestions = const [],
  });

  factory Conversation.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Conversation(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      matter: f.str('matter'),
      startedBy: f.str('started_by'),
      mode: ConversationMode.fromWire(f.data['mode']),
      status: ConversationStatus.fromWire(f.data['status']),
      languages: f.strings('languages'),
      segments: [...f.objects('segments', ConversationSegment.fromFields)]..sort((a, b) => a.index.compareTo(b.index)),
      speakers: f.objects('speakers', ConversationSpeaker.fromFields),
      summary: f.str('summary'),
      extraction: ConversationExtraction.fromJson(f.data['extraction']),
      match: ConversationMatch.fromJson(f.data['match']),
      gaps: f.objects('gaps', ConversationGap.fromFields).where((g) => g.id.isNotEmpty).toList(),
      audio: f.objects('audio', (x) => ConversationAudio(source: x.str('source'), file: x.str('file'), seconds: x.number('seconds'))),
      error: f.str('error'),
      discardedAt: f.date('discarded_at'),
      discardedBy: f.str('discarded_by'),
      prevStatus: ConversationStatus.fromWire(f.data['prev_status']),
      progress: ConversationProgress.fromJson(f.data['progress']),
      suggestions: f.objects('suggestions', ConversationSuggestion.fromFields).where((s) => s.id.isNotEmpty && s.question.trim().isNotEmpty).toList(),
    );
  }

  final String firm;

  /// The matter it was started in or filed to; empty until filed.
  final String matter;
  final String startedBy;
  final ConversationMode mode;
  final ConversationStatus status;
  final List<String> languages;
  final List<ConversationSegment> segments;
  final List<ConversationSpeaker> speakers;
  final String summary;
  final ConversationExtraction extraction;
  final ConversationMatch? match;
  final List<ConversationGap> gaps;
  final List<ConversationAudio> audio;
  final String error;

  /// When it was discarded (moved to Recently discarded), and by whom.
  final DateTime? discardedAt;
  final String discardedBy;

  /// The status before it was discarded; a restore goes back to it.
  final ConversationStatus prevStatus;

  /// Where Lisa is after Send; null before (or from an older server).
  final ConversationProgress? progress;

  /// Questions Lisa suggested the advocate ask, with where each stands.
  final List<ConversationSuggestion> suggestions;

  /// The speaker entry for [label], when Lisa (or the lawyer) wrote one.
  ConversationSpeaker? speaker(String label) {
    for (final s in speakers) {
      if (s.label == label) return s;
    }
    return null;
  }

  /// How long the recording is, in seconds: the pieces' lengths, else the last word heard.
  double get lengthSeconds {
    final pieces = audio.fold<double>(0, (sum, a) => sum + a.seconds);
    if (pieces > 0) return pieces;
    return segments.fold<double>(0, (end, s) => s.end > end ? s.end : end);
  }

  /// The role of [speaker]: the speakers list first (the lawyer's swap lands
  /// there), else the segment's own.
  SpeakerRole roleOf(String speaker, [SpeakerRole fallback = SpeakerRole.unknown]) {
    for (final s in speakers) {
      if (s.label == speaker && s.role != SpeakerRole.unknown) return s.role;
    }
    return fallback;
  }

  /// Every voice heard, in the order first heard, with its current role.
  List<ConversationSpeaker> get voices {
    final out = <String, ConversationSpeaker>{};
    for (final s in speakers) {
      if (s.label.isNotEmpty) out[s.label] = s;
    }
    for (final seg in segments) {
      if (seg.speaker.isNotEmpty && !out.containsKey(seg.speaker)) out[seg.speaker] = ConversationSpeaker(label: seg.speaker, role: seg.role);
    }
    return out.values.toList();
  }

  List<ConversationGap> get openGaps => [for (final g in gaps) if (!g.answered) g];

  /// A listened (or interactive) conversation. The same collection holds
  /// Lisa's call memory, whose records have no `mode`; those are never shown.
  bool get isFeature => mode != ConversationMode.unknown;

  /// Set aside or filed: nothing more to decide on it.
  bool get closed => status == ConversationStatus.filed || status == ConversationStatus.discarded;
}
