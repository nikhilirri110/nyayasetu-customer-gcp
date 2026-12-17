import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum BrowserTaskStatus implements WireEnum {
  queued('queued', 'Starting'),
  running('running', 'Working'),
  waiting('waiting', 'Needs you'),
  done('done', 'Done'),
  failed('failed', 'Did not finish'),
  stopped('stopped', 'Stopped'),
  unknown('', 'Unknown');

  const BrowserTaskStatus(this.wire, this.label);

  @override
  final String wire;

  /// As the web's browser workspace words it.
  final String label;

  static BrowserTaskStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// Lisa is still on it (or waiting for the lawyer).
  bool get isLive => this == queued || this == running || this == waiting;
}

enum BrowserStepKind implements WireEnum {
  action('action'),
  note('note'),
  ask('ask'),
  lawyer('lawyer'),
  result('result'),
  error('error'),
  unknown('');

  const BrowserStepKind(this.wire);

  @override
  final String wire;

  static BrowserStepKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum BrowserAskKind implements WireEnum {
  captcha('captcha'),
  login('login'),
  approval('approval'),
  question('question'),
  stuck('stuck'),

  /// An acknowledgement before a submit, upload, payment, signature or agreement.
  ack('ack'),
  unknown('');

  const BrowserAskKind(this.wire);

  @override
  final String wire;

  static BrowserAskKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// One thing Lisa did or said while browsing.
@immutable
class BrowserStep {
  const BrowserStep({this.at, this.kind = BrowserStepKind.unknown, this.text = ''});

  factory BrowserStep.fromFields(Fields f) =>
      BrowserStep(at: f.date('at'), kind: BrowserStepKind.fromWire(f.data['kind']), text: f.str('text'));

  final DateTime? at;
  final BrowserStepKind kind;
  final String text;
}

/// What Lisa is waiting for the lawyer to do.
@immutable
class BrowserAsk {
  const BrowserAsk({this.kind = BrowserAskKind.unknown, this.message = '', this.at, this.ack = ''});

  factory BrowserAsk.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return BrowserAsk(kind: BrowserAskKind.fromWire(f.data['kind']), message: f.str('message'), at: f.date('at'), ack: f.str('ack'));
  }

  final BrowserAskKind kind;
  final String message;
  final DateTime? at;

  /// For an acknowledgement: its id (`/acks/:id`).
  final String ack;
}

/// A job Lisa is doing in a web browser (collection `browser_tasks`).
class BrowserTask extends OsRecord {
  const BrowserTask({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.goal = '',
    this.startUrl = '',
    this.status = BrowserTaskStatus.unknown,
    this.steps = const [],
    this.ask,
    this.result = '',
    this.error = '',
    this.url = '',
    this.costUsd = 0,
    this.finishedAt,
  });

  factory BrowserTask.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return BrowserTask(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      goal: f.str('goal'),
      startUrl: f.str('start_url'),
      status: BrowserTaskStatus.fromWire(f.data['status']),
      steps: f.objects('steps', BrowserStep.fromFields),
      ask: f.sub('ask') == null ? null : BrowserAsk.fromJson(f.data['ask']),
      result: f.str('result'),
      error: f.str('error'),
      url: f.str('url'),
      costUsd: f.number('cost_usd'),
      finishedAt: f.date('finished_at'),
    );
  }

  /// Empty for a task outside any matter.
  final String matter;
  final String goal;
  final String startUrl;
  final BrowserTaskStatus status;
  final List<BrowserStep> steps;

  /// Only meaningful while [status] is waiting.
  final BrowserAsk? ask;

  /// Markdown.
  final String result;
  final String error;

  /// The page the browser is on.
  final String url;
  final double costUsd;
  final DateTime? finishedAt;
}
