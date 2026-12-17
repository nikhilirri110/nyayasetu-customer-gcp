// Tolerant reading of PocketBase records.
//
// Live data is only as good as the server's last migration: a field can be
// missing, null, empty, or (for relations) a string where a list is expected.
// Every model reads through [Fields] so none of those crash a screen.

import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

/// An enum whose values are the server's strings.
abstract interface class WireEnum {
  String get wire;
}

/// The value in [values] whose wire string is [raw], or [fallback] (every
/// model enum has an `unknown` value to pass here, so a new server value shows
/// up as "unknown" instead of failing).
T wireEnum<T extends WireEnum>(List<T> values, Object? raw, T fallback) {
  if (raw is! String) return fallback;
  for (final v in values) {
    if (v.wire == raw) return v;
  }
  return fallback;
}

/// A PocketBase timestamp as a UTC [DateTime]. Reads both
/// `2026-10-18 12:00:00.000Z` (PocketBase, with a space) and
/// `2026-10-18T12:00:00Z` (ISO). A value with no zone, or only a date, is read
/// as UTC too, so a deadline never moves by the phone's time zone. Null when
/// empty or unreadable.
DateTime? parseStamp(Object? raw) {
  if (raw is! String) return null;
  final s = raw.trim();
  if (s.isEmpty) return null;
  final d = DateTime.tryParse(s.replaceFirst(' ', 'T'));
  if (d == null) return null;
  if (d.isUtc) return d;
  return DateTime.utc(d.year, d.month, d.day, d.hour, d.minute, d.second, d.millisecond, d.microsecond);
}

/// Typed reads from one record's data. Missing, null or wrongly typed values
/// come back as the type's empty value (`''`, 0, false, empty list or map).
@immutable
class Fields {
  const Fields(this.data);

  factory Fields.of(RecordModel record) => Fields(record.data);

  /// Reads any decoded JSON object; anything else reads as empty.
  factory Fields.fromJson(Object? json) =>
      Fields(json is Map ? Map<String, dynamic>.from(json) : const <String, dynamic>{});

  final Map<String, dynamic> data;

  bool has(String key) => data[key] != null;

  String str(String key) {
    final v = data[key];
    if (v is String) return v;
    if (v is num || v is bool) return v.toString();
    return '';
  }

  int integer(String key) {
    final v = data[key];
    if (v is int) return v;
    if (v is double) return v.isFinite ? v.round() : 0;
    if (v is String) {
      final i = int.tryParse(v);
      if (i != null) return i;
      final d = double.tryParse(v);
      return (d != null && d.isFinite) ? d.round() : 0;
    }
    return 0;
  }

  double number(String key) {
    final v = data[key];
    if (v is num) return v.isFinite ? v.toDouble() : 0;
    if (v is String) {
      final d = double.tryParse(v);
      return (d != null && d.isFinite) ? d : 0;
    }
    return 0;
  }

  bool boolean(String key) {
    final v = data[key];
    if (v is bool) return v;
    if (v is num) return v != 0;
    if (v is String) return v == 'true' || v == '1';
    return false;
  }

  /// A multi-value field. PocketBase returns a bare string for a single
  /// relation and a list for a multiple one; both read as a list.
  List<String> strings(String key) {
    final v = data[key];
    if (v is List) return List.unmodifiable(v.whereType<String>().where((s) => s.isNotEmpty));
    if (v is String && v.isNotEmpty) return List.unmodifiable([v]);
    return const [];
  }

  DateTime? date(String key) => parseStamp(data[key]);

  /// A JSON object field; empty when missing or not an object.
  Map<String, dynamic> map(String key) {
    final v = data[key];
    return v is Map ? Map.unmodifiable(Map<String, dynamic>.from(v)) : const {};
  }

  /// The object in [key], or null when missing or not an object.
  Fields? sub(String key) {
    final v = data[key];
    return v is Map ? Fields.fromJson(v) : null;
  }

  /// A JSON array field; empty when missing or not an array.
  List<dynamic> list(String key) {
    final v = data[key];
    return v is List ? List.unmodifiable(v) : const [];
  }

  /// A JSON array of objects, each read by [build]. Entries that are not
  /// objects are skipped.
  List<T> objects<T>(String key, T Function(Fields f) build) {
    final v = data[key];
    if (v is! List) return const [];
    return List.unmodifiable([for (final e in v) if (e is Map) build(Fields.fromJson(e))]);
  }

  T enumOf<T extends WireEnum>(String key, List<T> values, T fallback) => wireEnum(values, data[key], fallback);
}

/// What every record has.
@immutable
abstract class OsRecord {
  const OsRecord({this.id = '', this.created, this.updated});

  final String id;
  final DateTime? created;
  final DateTime? updated;
}
