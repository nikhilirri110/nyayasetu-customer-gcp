import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';
import 'tabular.dart';

enum WorkProductKind implements WireEnum {
  diligenceMemo('diligence_memo', 'Diligence memo'),
  consentMatrix('consent_matrix', 'Consent matrix'),
  issueRegister('issue_register', 'Issue register'),
  reviewPack('review_pack', 'Review pack'),
  emailDraft('email_draft', 'Email draft'),
  closingChecklist('closing_checklist', 'Closing checklist'),
  researchNote('research_note', 'Research note'),
  changeReport('change_report', 'Change report'),
  tabularReview('tabular_review', 'Tabular review'),
  closureReport('closure_report', 'Closure report'),
  lessonsLearned('lessons_learned', 'Lessons learned'),
  hearingBundle('hearing_bundle', 'Hearing bundle'),
  other('other', 'Work product'),
  unknown('', 'Work product');

  const WorkProductKind(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static WorkProductKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum WorkProductStatus implements WireEnum {
  draft('draft'),
  inReview('in_review'),
  approved('approved'),
  delivered('delivered'),
  superseded('superseded'),
  unknown('');

  const WorkProductStatus(this.wire);

  @override
  final String wire;

  static WorkProductStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum WorkAuthor implements WireEnum {
  lisa('lisa'),
  user('user'),
  unknown('');

  const WorkAuthor(this.wire);

  @override
  final String wire;

  static WorkAuthor fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A memo, matrix, register or draft Lisa produced (collection `work_products`).
class WorkProduct extends OsRecord {
  const WorkProduct({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.kind = WorkProductKind.unknown,
    this.title = '',
    this.status = WorkProductStatus.unknown,
    this.version = 0,
    this.content = '',
    this.tabular,
    this.isBrief = false,
    this.briefDocuments = 0,
    this.file = '',
    this.plan = '',
    this.step = '',
    this.citationsTotal = 0,
    this.citationsVerified = 0,
    this.author = WorkAuthor.unknown,
    this.approvedBy = '',
    this.approvedAt,
  });

  factory WorkProduct.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    final data = Fields.fromJson(f.data['data']);
    return WorkProduct(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      kind: WorkProductKind.fromWire(f.data['kind']),
      title: f.str('title'),
      status: WorkProductStatus.fromWire(f.data['status']),
      version: f.integer('version'),
      content: f.str('content'),
      tabular: TabularReview.fromData(f.data['data']),
      isBrief: data.boolean('brief'),
      briefDocuments: data.integer('documents'),
      file: f.str('file'),
      plan: f.str('plan'),
      step: f.str('step'),
      citationsTotal: f.integer('citations_total'),
      citationsVerified: f.integer('citations_verified'),
      author: WorkAuthor.fromWire(f.data['author']),
      approvedBy: f.str('approved_by'),
      approvedAt: f.date('approved_at'),
    );
  }

  final String matter;
  final WorkProductKind kind;
  final String title;
  final WorkProductStatus status;
  final int version;

  /// Markdown. Citations are `[[E:<evidenceId>]]` (see `parseCitations`).
  final String content;

  /// The grid, when the work product has one.
  final TabularReview? tabular;

  /// The matter brief (`data.brief`): Lisa's read-through of the whole file.
  final bool isBrief;

  /// How many documents the brief was written from.
  final int briefDocuments;

  /// The stored Word file name; empty when there is none.
  final String file;
  final String plan;
  final String step;
  final int citationsTotal;
  final int citationsVerified;
  final WorkAuthor author;
  final String approvedBy;
  final DateTime? approvedAt;

  /// Every citation checked against its source.
  bool get fullyVerified => citationsTotal > 0 && citationsVerified == citationsTotal;
}
