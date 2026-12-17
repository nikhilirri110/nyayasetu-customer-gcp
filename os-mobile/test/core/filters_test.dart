import 'package:councilgpt_os/core/pb/filters.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('id_filter_chunks_at_50', () {
    final ids = List.generate(120, (i) => 'id${i.toString().padLeft(13, '0')}');
    final filters = idFilter('matter', ids);
    expect(filters.length, 3);
    expect(filters.map((f) => ' || '.allMatches(f).length + 1), [50, 50, 20]);
    for (final f in filters) {
      expect(f.length, lessThan(3500));
      expect(f, startsWith("matter = '"));
    }
    // Every id lands in exactly one filter.
    for (final id in ids) {
      expect(filters.where((f) => f.contains("'$id'")).length, 1);
    }
  });

  test('id_filter edge cases', () {
    expect(idFilter('x', const []), isEmpty);
    expect(idFilter('x', ['a']), ["x = 'a'"]);
    expect(idFilter('x', ['a', '', 'a', 'b']), ["x = 'a' || x = 'b'"]);
    expect(idFilter('x', List.generate(50, (i) => 'i$i')).length, 1);
    expect(idFilter('x', List.generate(51, (i) => 'i$i')).length, 2);
    expect(idFilter('x', ["a'b"]), [r"x = 'a\'b'"]);
  });

  test('pbTime writes UTC in the PocketBase format', () {
    expect(pbTime(DateTime.utc(2026, 10, 18, 15, 45, 7, 9)), '2026-10-18 15:45:07.009Z');
    expect(pbTime(DateTime.utc(2026, 1, 2, 3, 4, 5, 6, 789)), '2026-01-02 03:04:05.006Z');
    final local = DateTime(2026, 10, 18, 15, 45);
    expect(pbTime(local), pbTime(local.toUtc()));
  });
}
