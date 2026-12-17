import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

/// The exact words the advocate agrees to before Lisa acts on a real site or
/// sends a real document (spec section 9). Never change them on one side only.
const ackText =
    'I have checked this and I want CouncilGPT to proceed. I understand Lisa can make mistakes and I am responsible for what is filed.';

/// What the acknowledgement is for (`acknowledgements.kind`).
enum AckKind implements WireEnum {
  portalSubmit('portal_submit', 'Submit a form'),
  portalUpload('portal_upload', 'Upload documents'),
  portalPay('portal_pay', 'Pay a fee'),
  portalSign('portal_sign', 'Sign'),
  portalAgree('portal_agree', 'Agree to terms'),
  documentOut('document_out', 'Send a document'),
  noAppeal('no_appeal', 'No appeal'),
  unknown('', 'Action');

  const AckKind(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static AckKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum AckStatus implements WireEnum {
  /// Asked for, not yet given (an engine request waiting on the advocate).
  pending('pending'),
  given('given'),
  used('used'),
  void_('void'),
  unknown('');

  const AckStatus(this.wire);

  @override
  final String wire;

  static AckStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A document Lisa will upload or send.
@immutable
class AckDocument {
  const AckDocument({this.name = '', this.sha256 = '', this.pages, this.size, this.source = '', this.url = ''});

  factory AckDocument.fromJson(Fields f) => AckDocument(
    name: f.str('name'),
    sha256: f.str('sha256'),
    pages: f.has('pages') ? f.integer('pages') : null,
    size: f.has('size') ? f.integer('size') : null,
    source: f.str('source'),
    url: f.str('url'),
  );

  final String name;
  final String sha256;
  final int? pages;
  final int? size;

  /// The matter document it came from, for a preview.
  final String source;
  final String url;
}

/// One form field Lisa filled, with the value she will submit.
typedef AckField = ({String label, String value});

/// Exactly what will happen: the site, the action, the fields and values, the
/// documents and the fee (`acknowledgements.payload`).
@immutable
class AckPayload {
  const AckPayload({this.site = '', this.url = '', this.action = '', this.fields = const [], this.documents = const [], this.fee = '', this.summary = '', this.raw = const {}});

  factory AckPayload.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    final rawFields = f.data['fields'];
    final fields = <AckField>[];
    if (rawFields is List) {
      for (final x in rawFields) {
        final g = Fields.fromJson(x);
        final label = [g.str('label'), g.str('name'), g.str('field')].firstWhere((s) => s.isNotEmpty, orElse: () => '');
        if (label.isNotEmpty || g.str('value').isNotEmpty) fields.add((label: label, value: g.str('value')));
      }
    } else if (rawFields is Map) {
      for (final e in rawFields.entries) {
        fields.add((label: '${e.key}', value: e.value == null ? '' : '${e.value}'));
      }
    }
    final fee = f.data['fee'];
    return AckPayload(
      site: f.str('site'),
      url: f.str('url'),
      action: f.str('action'),
      fields: List.unmodifiable(fields),
      documents: f.objects('documents', AckDocument.fromJson),
      fee: fee is Map ? [Fields.fromJson(fee).str('amount'), Fields.fromJson(fee).str('currency')].where((s) => s.isNotEmpty).join(' ') : (fee == null ? '' : '$fee'),
      summary: f.str('summary'),
      raw: f.data,
    );
  }

  final String site;
  final String url;
  final String action;
  final List<AckField> fields;
  final List<AckDocument> documents;
  final String fee;
  final String summary;

  /// The payload as it came, sent back unchanged when acknowledging.
  final Map<String, dynamic> raw;
}

/// An acknowledgement (collection `acknowledgements`).
class Acknowledgement extends OsRecord {
  const Acknowledgement({
    super.id,
    super.created,
    super.updated,
    this.collectionId = '',
    this.collectionName = 'acknowledgements',
    this.matter = '',
    this.user = '',
    this.kind = AckKind.unknown,
    this.text = '',
    this.payload = const AckPayload(),
    this.payloadHash = '',
    this.screenshot = '',
    this.browserTask = '',
    this.status = AckStatus.unknown,
  });

  factory Acknowledgement.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Acknowledgement(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      collectionId: r.collectionId,
      collectionName: r.collectionName,
      matter: f.str('matter'),
      user: f.str('user'),
      kind: AckKind.fromWire(f.data['kind']),
      text: f.str('text'),
      payload: AckPayload.fromJson(f.data['payload']),
      payloadHash: f.str('payload_hash'),
      screenshot: f.str('screenshot'),
      browserTask: f.str('browser_task'),
      status: AckStatus.fromWire(f.data['status']),
    );
  }

  final String collectionId;
  final String collectionName;
  final String matter;
  final String user;
  final AckKind kind;
  final String text;
  final AckPayload payload;
  final String payloadHash;
  final String screenshot;
  final String browserTask;
  final AckStatus status;

  /// Still waiting for the advocate.
  bool get open => status == AckStatus.pending || status == AckStatus.unknown;
}
