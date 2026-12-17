import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum InboxCategory implements WireEnum {
  newLead('new_lead'),
  existingMatter('existing_matter'),
  courtOrRegistry('court_or_registry'),
  opposingCounsel('opposing_counsel'),
  internal('internal'),
  spamOrPhishing('spam_or_phishing'),
  newsletter('newsletter'),
  other('other'),
  unclassified('unclassified'),
  unknown('');

  const InboxCategory(this.wire);

  @override
  final String wire;

  /// An empty value has not been sorted yet.
  static InboxCategory fromWire(Object? raw) =>
      (raw == null || raw == '') ? unclassified : wireEnum(values, raw, unknown);
}

enum InboxQueue implements WireEnum {
  leads('leads'),
  matters('matters'),
  quarantine('quarantine'),
  other('other'),
  none(''),
  unknown('?');

  const InboxQueue(this.wire);

  @override
  final String wire;

  static InboxQueue fromWire(Object? raw) => raw == null ? none : wireEnum(values, raw, unknown);
}

enum InboxStatus implements WireEnum {
  fresh('new'),
  reviewed('reviewed'),
  imported('imported'),
  rejected('rejected'),
  archived('archived'),
  unknown('');

  const InboxStatus(this.wire);

  @override
  final String wire;

  static InboxStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A matter Lisa thinks an email belongs to.
@immutable
class InboxCandidate {
  const InboxCandidate({this.matter = '', this.name = '', this.score = 0, this.reasons = const []});

  factory InboxCandidate.fromFields(Fields f) => InboxCandidate(
    matter: f.str('matter'),
    name: f.str('name'),
    score: f.number('score'),
    reasons: f.strings('reasons'),
  );

  final String matter;
  final String name;
  final double score;
  final List<String> reasons;
}

@immutable
class InboxAttachment {
  const InboxAttachment({this.id = '', this.name = '', this.size = 0, this.mime = '', this.risky = ''});

  factory InboxAttachment.fromFields(Fields f) => InboxAttachment(
    id: f.str('id'),
    name: f.str('name'),
    size: f.integer('size'),
    mime: f.str('mime'),
    risky: f.str('risky'),
  );

  final String id;
  final String name;
  final int size;
  final String mime;

  /// Why the file looks unsafe; empty when it does not.
  final String risky;
}

@immutable
class InboxDeadline {
  const InboxDeadline({this.title = '', this.dueText = '', this.due});

  factory InboxDeadline.fromFields(Fields f) =>
      InboxDeadline(title: f.str('title'), dueText: f.str('due_text'), due: f.date('due'));

  final String title;
  final String dueText;
  final DateTime? due;
}

/// Lisa's read of an email.
@immutable
class InboxRead {
  const InboxRead({
    this.summary = const [],
    this.requests = const [],
    this.deadlines = const [],
    this.reply = '',
    this.injectionWarning = '',
    this.draftUrl = '',
    this.at,
    this.hasReply = false,
  });

  factory InboxRead.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return InboxRead(
      summary: f.strings('summary'),
      requests: f.strings('requests'),
      deadlines: f.objects('deadlines', InboxDeadline.fromFields),
      reply: f.str('reply'),
      injectionWarning: f.str('injection_warning'),
      draftUrl: f.str('draft_url'),
      at: f.date('at'),
      hasReply: f.data['reply'] is String,
    );
  }

  final List<String> summary;
  final List<String> requests;
  final List<InboxDeadline> deadlines;

  /// A suggested reply.
  final String reply;

  /// Lisa wrote a reply (possibly empty); without one there is nothing to draft.
  final bool hasReply;

  /// Set when the email tried to give Lisa instructions.
  final String injectionWarning;
  final String draftUrl;

  /// When Lisa read it.
  final DateTime? at;
}

/// An email in the lawyer's triage inbox (collection `inbox_items`).
class InboxItem extends OsRecord {
  const InboxItem({
    super.id,
    super.created,
    super.updated,
    this.connector = '',
    this.threadId = '',
    this.fromEmail = '',
    this.fromName = '',
    this.to = const [],
    this.cc = const [],
    this.subject = '',
    this.snippet = '',
    this.receivedAt,
    this.attachments = const [],
    this.webLink = '',
    this.category = InboxCategory.unclassified,
    this.urgency = 0,
    this.needsReply = false,
    this.candidates = const [],
    this.matter = '',
    this.queue = InboxQueue.none,
    this.status = InboxStatus.unknown,
    this.quarantineReason = '',
    this.read,
    this.signals = const [],
    this.triagedBy = '',
    this.decisionModel = '',
    this.decisionSkipped = '',
  });

  factory InboxItem.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return InboxItem(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      connector: f.str('connector'),
      threadId: f.str('thread_id'),
      fromEmail: f.str('from_email'),
      fromName: f.str('from_name'),
      to: f.strings('to'),
      cc: f.strings('cc'),
      subject: f.str('subject'),
      snippet: f.str('snippet'),
      receivedAt: f.date('received_at'),
      attachments: f.objects('attachments', InboxAttachment.fromFields),
      webLink: f.str('web_link'),
      category: InboxCategory.fromWire(f.data['category']),
      urgency: f.integer('urgency'),
      needsReply: f.boolean('needs_reply'),
      candidates: f.objects('candidates', InboxCandidate.fromFields),
      matter: f.str('matter'),
      queue: InboxQueue.fromWire(f.data['queue']),
      status: InboxStatus.fromWire(f.data['status']),
      quarantineReason: f.str('quarantine_reason'),
      read: f.sub('read') == null ? null : InboxRead.fromJson(f.data['read']),
      signals: [
        for (final s in f.objects('signals', (s) => s.str('detail')))
          if (s.isNotEmpty) s,
      ],
      triagedBy: f.str('triaged_by'),
      decisionModel: f.sub('decision')?.str('model') ?? '',
      decisionSkipped: f.sub('decision')?.str('skipped') ?? '',
    );
  }

  final String connector;
  final String threadId;
  final String fromEmail;
  final String fromName;
  final List<String> to;
  final List<String> cc;
  final String subject;
  final String snippet;
  final DateTime? receivedAt;
  final List<InboxAttachment> attachments;
  final String webLink;
  final InboxCategory category;

  /// How soon it needs an answer; higher is sooner.
  final int urgency;
  final bool needsReply;
  final List<InboxCandidate> candidates;

  /// The matter the email is filed on; empty when not filed.
  final String matter;
  final InboxQueue queue;
  final InboxStatus status;
  final String quarantineReason;
  final InboxRead? read;

  /// Why the rules sorted it where they did, one line each.
  final List<String> signals;

  /// Who sorted it: `rules`, `model`, `lawyer` or `pending`.
  final String triagedBy;

  /// The decision model that helped sort it, when one did.
  final String decisionModel;

  /// Why the decision model was not asked, when it was not.
  final String decisionSkipped;

  /// The sender as a person would write it: the name, else the address.
  String get sender => fromName.isNotEmpty ? fromName : fromEmail;
}
