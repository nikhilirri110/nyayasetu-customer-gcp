import 'package:flutter/foundation.dart';

import 'record_reader.dart';

/// What an identity number is (`users.advocate_ids[].kind`).
enum AdvocateIdKind implements WireEnum {
  enrolment('enrolment', 'Bar Council enrolment number'),
  tshcCode('tshc_code', 'Telangana High Court advocate code'),
  aphcCode('aphc_code', 'AP High Court advocate code'),
  other('other', 'Other'),
  unknown('', 'Other');

  const AdvocateIdKind(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static AdvocateIdKind fromWire(Object? raw) => wireEnum(values, raw, unknown);

  /// The kinds a person can pick.
  static const choices = [enrolment, tshcCode, aphcCode, other];

  /// An example of the format, for the field's hint.
  String get hint => switch (this) {
    enrolment => 'TS/1234/2015',
    tshcCode => 'Advocate code',
    aphcCode => 'Advocate code',
    _ => 'Number',
  };
}

/// An identity number as the advocate typed it, with its normalised form for
/// matching (`ts 1234 2015`, `TS-1234-2015` and `TS/1234/2015` are one number).
@immutable
class AdvocateId {
  const AdvocateId({required this.kind, required this.value, this.label = '', this.storedNorm});

  factory AdvocateId.fromJson(Fields f) =>
      AdvocateId(kind: AdvocateIdKind.fromWire(f.data['kind']), value: f.str('value'), label: f.str('label'), storedNorm: f.str('norm'));

  final AdvocateIdKind kind;
  final String value;

  /// For kind "other": what the number is.
  final String label;
  /// The normal form as stored, when the server sent one.
  final String? storedNorm;

  /// The stored normal form, else worked out from [value].
  String get norm => (storedNorm == null || storedNorm!.isEmpty) ? normalizeAdvocateId(value) : storedNorm!;

  Map<String, Object?> toJson() => {
    'kind': kind == AdvocateIdKind.unknown ? AdvocateIdKind.other.wire : kind.wire,
    if (label.trim().isNotEmpty) 'label': label.trim(),
    'value': value.trim(),
    'norm': normalizeAdvocateId(value),
  };

  @override
  bool operator ==(Object other) => other is AdvocateId && other.kind == kind && other.value == value && other.label == label;

  @override
  int get hashCode => Object.hash(kind, value, label);
}

/// Upper case, every run of separators (spaces, dashes, dots, slashes,
/// underscores, commas, colons) made one `/`, nothing at either end. Leading
/// zeros stay: `TS/0123/2015` is not `TS/123/2015`.
String normalizeAdvocateId(String raw) {
  final up = raw.trim().toUpperCase();
  return up.replaceAll(RegExp(r'[\s\-_./\\,:;|]+'), '/').replaceAll(RegExp(r'^/+|/+$'), '');
}

/// Which court an advocate practises in (`users.courts[].code`).
enum PracticeCourtCode implements WireEnum {
  tshc('TSHC', 'Telangana High Court'),
  aphc('APHC', 'AP High Court'),
  district('district', 'District courts'),
  unknown('', 'Court');

  const PracticeCourtCode(this.wire, this.label);

  @override
  final String wire;
  final String label;

  static PracticeCourtCode fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A court the advocate practises in. The primary one decides which cause
/// lists and portals come first.
@immutable
class PracticeCourt {
  const PracticeCourt({required this.code, required this.name, this.district = '', this.primary = false});

  factory PracticeCourt.fromJson(Fields f) => PracticeCourt(
    code: PracticeCourtCode.fromWire(f.data['code']),
    name: f.str('name'),
    district: f.str('district'),
    primary: f.boolean('primary'),
  );

  final PracticeCourtCode code;
  final String name;
  final String district;
  final bool primary;

  PracticeCourt copyWith({bool? primary, String? name}) => PracticeCourt(code: code, name: name ?? this.name, district: district, primary: primary ?? this.primary);

  /// What to show: the name, else the court's own label.
  String get title => name.trim().isNotEmpty ? name.trim() : code.label;

  /// Same court (by code, district and name), whatever its primary flag.
  bool sameAs(PracticeCourt o) => o.code == code && o.district.toLowerCase() == district.toLowerCase() && o.title.toLowerCase() == title.toLowerCase();

  Map<String, Object?> toJson() => {
    'code': code.wire,
    if (district.trim().isNotEmpty) 'district': district.trim(),
    'name': title,
    'primary': primary,
  };

  @override
  bool operator ==(Object other) => other is PracticeCourt && sameAs(other) && other.primary == primary;

  @override
  int get hashCode => Object.hash(code, district.toLowerCase(), title.toLowerCase(), primary);
}
