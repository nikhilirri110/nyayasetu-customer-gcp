import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum MessageRole implements WireEnum {
  user('user'),
  lisa('lisa'),
  unknown('');

  const MessageRole(this.wire);

  @override
  final String wire;

  static MessageRole fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum MessageStatus implements WireEnum {
  pending('pending'),
  running('running'),
  complete('complete'),
  failed('failed'),
  unknown('');

  const MessageStatus(this.wire);

  @override
  final String wire;

  static MessageStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// Lisa is still writing it.
  bool get isInFlight => this == pending || this == running;
}

/// A passage Lisa quoted from a document in a chat answer (`messages.citations`).
///
/// Chat answers mark these `[P1]`, `[P2]`, ...; [key] is that mark without the brackets.
@immutable
class MessageCitation {
  const MessageCitation({
    this.key = '',
    this.evidence = '',
    this.source = '',
    this.locator = '',
    this.quote = '',
    this.label = '',
    this.verified = false,
    this.start,
    this.end,
  });

  factory MessageCitation.fromFields(Fields f) => MessageCitation(
    key: f.str('key'),
    evidence: f.str('evidence'),
    source: f.str('source'),
    locator: f.str('locator'),
    quote: f.str('quote'),
    label: f.str('label'),
    verified: f.boolean('verified'),
    start: f.has('start') ? f.integer('start') : null,
    end: f.has('end') ? f.integer('end') : null,
  );

  final String key;
  final String evidence;
  final String source;
  final String locator;
  final String quote;
  final String label;
  final bool verified;

  /// Character offsets into the document's text; null when Lisa could not place the passage.
  final int? start;
  final int? end;
}

/// A button or note under a chat answer. [kind] says which: `objective` (run
/// [objective] as a plan), `ask` (a follow-up question), `verification` (the
/// accuracy check, with its [status]), `remembered` (a matter memory, [scope]
/// `firm` when suggested as a firm standard), `imported`, `graph`, `graph_skipped`.
@immutable
class MessageAction {
  const MessageAction({this.label = '', this.href = '', this.kind = '', this.objective = '', this.status = '', this.scope = ''});

  factory MessageAction.fromFields(Fields f) => MessageAction(
    label: f.str('label'),
    href: f.str('href'),
    kind: f.str('kind'),
    objective: f.str('objective'),
    status: f.str('status'),
    scope: f.str('scope'),
  );

  final String label;
  final String href;
  final String kind;

  /// For `objective`: the objective to give Lisa (the label is the button's words).
  final String objective;

  /// For `verification`: `verified`, `corrected`, `partly_verified` and the like.
  final String status;

  /// For `remembered`: `firm` when suggested as a firm standard.
  final String scope;
}

/// A file attached to a chat message.
@immutable
class MessageAttachment {
  const MessageAttachment({this.source = '', this.name = '', this.size = 0, this.mime = ''});

  factory MessageAttachment.fromFields(Fields f) => MessageAttachment(
    source: f.str('source'),
    name: f.str('name'),
    size: f.integer('size'),
    mime: f.str('mime'),
  );

  /// The document record the file became.
  final String source;
  final String name;
  final int size;
  final String mime;
}

/// One message in a matter's chat with Lisa (collection `messages`).
class Message extends OsRecord {
  const Message({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.role = MessageRole.unknown,
    this.content = '',
    this.citations = const [],
    this.actions = const [],
    this.status = MessageStatus.unknown,
    this.user = '',
    this.error = '',
    this.costUsd = 0,
    this.attachments = const [],
  });

  factory Message.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Message(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      role: MessageRole.fromWire(f.data['role']),
      content: f.str('content'),
      citations: f.objects('citations', MessageCitation.fromFields),
      actions: f.objects('actions', MessageAction.fromFields),
      status: MessageStatus.fromWire(f.data['status']),
      user: f.str('user'),
      error: f.str('error'),
      costUsd: f.number('cost_usd'),
      attachments: f.objects('attachments', MessageAttachment.fromFields),
    );
  }

  final String matter;
  final MessageRole role;

  /// Markdown. Evidence is marked `[[E:<id>]]` and passages `[P1]`; see `lib/data/citations.dart`.
  final String content;
  final List<MessageCitation> citations;
  final List<MessageAction> actions;
  final MessageStatus status;
  final String user;
  final String error;
  final double costUsd;
  final List<MessageAttachment> attachments;
}
