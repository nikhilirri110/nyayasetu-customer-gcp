/// PocketBase kills a filter past roughly 3.5k characters with a bare 400, so a
/// list of ids is never OR'd into one filter beyond this many.
const maxIdsPerFilter = 50;

/// Filters matching records whose [field] equals any of [ids], one filter per
/// 50 ids. Run each and join the results. Empty and repeated ids are dropped;
/// no ids means no filters (nothing to fetch).
List<String> idFilter(String field, List<String> ids) {
  final want = <String>{...ids.where((id) => id.isNotEmpty)}.toList();
  final out = <String>[];
  for (var i = 0; i < want.length; i += maxIdsPerFilter) {
    final end = i + maxIdsPerFilter < want.length ? i + maxIdsPerFilter : want.length;
    out.add(want.sublist(i, end).map((id) => "$field = '${_quote(id)}'").join(' || '));
  }
  return out;
}

String _quote(String v) => v.replaceAll("'", r"\'");

/// A time as PocketBase writes and compares it: UTC, `2026-10-18 15:45:00.000Z`.
String pbTime(DateTime t) {
  final u = t.toUtc();
  String p(int n, [int w = 2]) => n.toString().padLeft(w, '0');
  return '${p(u.year, 4)}-${p(u.month)}-${p(u.day)} ${p(u.hour)}:${p(u.minute)}:${p(u.second)}.${p(u.millisecond, 3)}Z';
}
