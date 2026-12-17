import 'package:pocketbase/pocketbase.dart';

import '../../core/terms.dart';

import 'record_reader.dart';

/// How a quote was matched back to the document.
enum EvidenceMatch implements WireEnum {
  exact('exact'),
  normalized('normalized'),
  fuzzy('fuzzy'),
  unverified('unverified'),
  unknown('');

  const EvidenceMatch(this.wire);

  @override
  final String wire;

  static EvidenceMatch fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// What kind of support a citation gives (`AUTHORITY_LABEL` on the web).
enum AuthorityType implements WireEnum {
  clientDocument('client_document', 'Matter evidence'),
  firmPrecedent('firm_precedent', 'Firm precedent'),
  primaryAuthority('primary_authority', 'Primary authority'),
  persuasiveAuthority('persuasive_authority', 'Persuasive authority'),
  secondarySource('secondary_source', 'Secondary source'),
  modelInference('model_inference', 'Lisa inference'),
  unknown('', 'Source');

  const AuthorityType(this.wire, this._label);

  @override
  final String wire;
  final String _label;

  /// What it is called, in this site's words ([terms]).
  String get label => terms.apply(_label);

  static AuthorityType fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A quote tied to a place in a document (collection `evidence`).
class Evidence extends OsRecord {
  const Evidence({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.issue = '',
    this.workProduct = '',
    this.source = '',
    this.version = '',
    this.locator = '',
    this.page = 0,
    this.quote = '',
    this.start = 0,
    this.end = 0,
    this.match = EvidenceMatch.unknown,
    this.authorityType = AuthorityType.unknown,
    this.citation = '',
    this.url = '',
    this.court = '',
    this.note = '',
    this.verified = false,
    this.humanReviewed = false,
    this.reviewedBy = '',
    this.reviewedAt,
  });

  factory Evidence.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Evidence(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      issue: f.str('issue'),
      workProduct: f.str('work_product'),
      source: f.str('source'),
      version: f.str('version'),
      locator: f.str('locator'),
      page: f.integer('page'),
      quote: f.str('quote'),
      start: f.integer('start'),
      end: f.integer('end'),
      match: EvidenceMatch.fromWire(f.data['match']),
      authorityType: AuthorityType.fromWire(f.data['authority_type']),
      citation: f.str('citation'),
      url: f.str('url'),
      court: f.str('court'),
      note: f.str('note'),
      verified: f.boolean('verified'),
      humanReviewed: f.boolean('human_reviewed'),
      reviewedBy: f.str('reviewed_by'),
      reviewedAt: f.date('reviewed_at'),
    );
  }

  final String matter;
  final String issue;
  final String workProduct;
  final String source;
  final String version;
  final String locator;
  final int page;
  final String quote;

  /// Character offsets into the document's text; both 0 when the quote could not be placed.
  final int start;
  final int end;
  final EvidenceMatch match;
  final AuthorityType authorityType;
  final String citation;
  final String url;
  final String court;
  final String note;
  final bool verified;
  final bool humanReviewed;
  final String reviewedBy;
  final DateTime? reviewedAt;
}
