import 'package:flutter/foundation.dart';

import 'record_reader.dart';

enum ColumnType implements WireEnum {
  yesNo('yes_no'),
  text('text'),
  date('date'),
  amount('amount'),
  unknown('');

  const ColumnType(this.wire);

  @override
  final String wire;

  static ColumnType fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// One question the grid asks of every document.
@immutable
class TabularColumn {
  const TabularColumn({this.key = '', this.question = '', this.type = ColumnType.unknown});

  factory TabularColumn.fromFields(Fields f) =>
      TabularColumn(key: f.str('key'), question: f.str('question'), type: ColumnType.fromWire(f.data['type']));

  final String key;
  final String question;
  final ColumnType type;
}

/// One answer in the grid.
@immutable
class TabularCell {
  const TabularCell({
    this.answer = '',
    this.note = '',
    this.evidence = '',
    this.verified = false,
    this.locator = '',
    this.probabilityYes,
    this.screen = false,
  });

  factory TabularCell.fromFields(Fields f) => TabularCell(
    answer: f.str('answer'),
    note: f.str('note'),
    evidence: f.str('evidence'),
    verified: f.boolean('verified'),
    locator: f.str('locator'),
    probabilityYes: f.has('p') ? f.number('p') : null,
    screen: f.boolean('screen'),
  );

  final String answer;
  final String note;

  /// The evidence record behind the answer; empty when Lisa had no quote to give.
  final String evidence;
  final bool verified;
  final String locator;

  /// For a fast-screened yes/no answer, the model's probability of "yes" (0 to 1);
  /// null when the answer was not screened (the web's `p`).
  final double? probabilityYes;

  /// The answer came from the fast screen, not a full read of the document.
  final bool screen;
}

/// One document's answers.
@immutable
class TabularRow {
  const TabularRow({this.source = '', this.document = '', this.counterparty = '', this.cells = const {}, this.error = ''});

  factory TabularRow.fromFields(Fields f) {
    final cells = f.map('cells');
    return TabularRow(
      source: f.str('source'),
      document: f.str('document'),
      counterparty: f.str('counterparty'),
      cells: Map.unmodifiable({
        for (final e in cells.entries) e.key: TabularCell.fromFields(Fields.fromJson(e.value)),
      }),
      error: f.str('error'),
    );
  }

  final String source;
  final String document;
  final String counterparty;

  /// Column key to answer.
  final Map<String, TabularCell> cells;

  /// Set when Lisa could not read this document.
  final String error;
}

/// The grid a `tabular_review` work product carries in its `data`:
/// documents down the side, questions across the top.
@immutable
class TabularReview {
  const TabularReview({this.columns = const [], this.rows = const [], this.fastScreen = false});

  /// Reads a work product's `data`. Null when it holds no rows, like the web's `hasRows`.
  static TabularReview? fromData(Object? data) {
    final f = Fields.fromJson(data);
    final rows = f.objects('rows', TabularRow.fromFields);
    if (rows.isEmpty) return null;
    return TabularReview(
      columns: f.objects('columns', TabularColumn.fromFields),
      rows: rows,
      fastScreen: f.boolean('fast_screen'),
    );
  }

  final List<TabularColumn> columns;
  final List<TabularRow> rows;
  final bool fastScreen;
}
