import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

/// One answer in the firm's onboarding questionnaire (collection `firm_intake`).
class FirmIntake extends OsRecord {
  const FirmIntake({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.fieldId = '',
    this.section = '',
    this.question = '',
    this.required = '',
    this.value = '',
    this.allowed = '',
    this.variable = '',
    this.effect = '',
    this.seq = 0,
  });

  factory FirmIntake.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return FirmIntake(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      fieldId: f.str('field_id'),
      section: f.str('section'),
      question: f.str('question'),
      required: f.str('required'),
      value: f.str('value'),
      allowed: f.str('allowed'),
      variable: f.str('variable'),
      effect: f.str('effect'),
      seq: f.integer('seq'),
    );
  }

  final String firm;
  final String fieldId;
  final String section;
  final String question;
  final String required;
  final String value;

  /// The allowed answers, as written.
  final String allowed;
  final String variable;

  /// What the answer changes in the product.
  final String effect;

  /// Order within the questionnaire.
  final int seq;
}
