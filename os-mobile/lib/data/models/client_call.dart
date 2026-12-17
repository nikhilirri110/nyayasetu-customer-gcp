import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum ClientCallStatus implements WireEnum {
  queued('queued'),
  calling('calling'),
  completed('completed'),
  noAnswer('no_answer'),
  rescheduled('rescheduled'),
  failed('failed'),
  cancelled('cancelled'),
  unknown('');

  const ClientCallStatus(this.wire);

  @override
  final String wire;

  static ClientCallStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// Still to happen or under way: it can be cancelled.
  bool get pending => this == queued || this == calling || this == rescheduled;

  /// Did not get through (or was cancelled): it can be tried again.
  bool get retryable => this == noAnswer || this == failed || this == cancelled;
}

/// One answer the client gave on the call (`answers[]`). [unknown]: the client
/// did not know, so the gap stays open.
typedef ClientCallAnswer = ({String gapId, String answer, String quote, bool unknown});

/// Lisa calling the client for what a matter still needs (collection `client_calls`).
class ClientCall extends OsRecord {
  const ClientCall({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.matter = '',
    this.client = '',
    this.contact = '',
    this.phone = '',
    this.language = '',
    this.requestedBy = '',
    this.gaps = const [],
    this.status = ClientCallStatus.unknown,
    this.scheduledFor,
    this.attempts = 0,
    this.answers = const [],
    this.summary = '',
    this.notifyAdvocate = '',
  });

  factory ClientCall.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return ClientCall(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      matter: f.str('matter'),
      client: f.str('client'),
      contact: f.str('contact'),
      phone: f.str('phone'),
      language: f.str('language'),
      requestedBy: f.str('requested_by'),
      gaps: [
        for (final g in f.list('gaps'))
          if (g is String && g.isNotEmpty) g else if (g is Map && Fields.fromJson(g).str('id').isNotEmpty) Fields.fromJson(g).str('id'),
      ],
      status: ClientCallStatus.fromWire(f.data['status']),
      scheduledFor: f.date('scheduled_for'),
      attempts: f.integer('attempts'),
      answers: f.objects('answers', (a) => (gapId: a.str('gap_id'), answer: a.str('answer'), quote: a.str('quote'), unknown: a.boolean('unknown'))),
      summary: f.str('summary'),
      notifyAdvocate: f.str('notify_advocate'),
    );
  }

  final String firm;
  final String matter;
  final String client;
  final String contact;
  final String phone;

  /// `te`, `hi`, `en` or empty.
  final String language;
  final String requestedBy;

  /// The ids of the gaps Lisa asks about.
  final List<String> gaps;
  final ClientCallStatus status;
  final DateTime? scheduledFor;
  final int attempts;
  final List<ClientCallAnswer> answers;
  final String summary;

  /// `push` or `call`.
  final String notifyAdvocate;

  /// Answers the client actually gave (not the "did not know" ones).
  int get knownAnswers => answers.where((a) => !a.unknown).length;
}

/// The languages Lisa speaks on a client call, by wire value.
const clientLanguages = {'te': 'Telugu', 'hi': 'Hindi', 'en': 'English'};
