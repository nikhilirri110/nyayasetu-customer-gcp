import 'package:councilgpt_os/data/citations.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

void main() {
  test('citations_numbered_by_first_appearance', () {
    const md = 'Rent is capped [[E:abc123]]. Notice is 30 days [[E:zz9]], see also [[E:abc123]] and [[E:k2]].';
    final refs = parseCitations(md);

    expect(refs.map((r) => r.id), ['abc123', 'zz9', 'abc123', 'k2']);
    // A repeat keeps the number of its first appearance; the next new one continues the count.
    expect(refs.map((r) => r.number), [1, 2, 1, 3]);
    expect(citationNumbers(md), {'abc123': 1, 'zz9': 2, 'k2': 3});
  });

  test('citations_report_where_each_mark_sits', () {
    const md = 'A [[E:one]] B [[E:two]]';
    final refs = parseCitations(md);

    expect(md.substring(refs[0].start, refs[0].end), '[[E:one]]');
    expect(md.substring(refs[1].start, refs[1].end), '[[E:two]]');
  });

  test('citations_ignore_marks_the_web_ignores', () {
    // Same pattern as lisa-markdown.tsx: lowercase letters and digits only, double brackets.
    expect(parseCitations('[[E:ABC]] [E:abc] [[E:]] [[S:src1|s1]] [[E:a-b]] no marks'), isEmpty);
    expect(parseCitations(''), isEmpty);
  });

  test('clean_markdown_drops_issue_marks_and_long_dashes', () {
    final dash = String.fromCharCode(0x2014);
    expect(dedash('Term $dash 30 days'), 'Term, 30 days');
    expect(dedash('fee${dash}free'), 'fee, free');
    expect(dedash(dash), '-');
    expect(cleanLisaMarkdown('See [I:abc123] here [[E:x1]]'), 'See  here [[E:x1]]');
    expect(cleanLisaMarkdown('a $dash b [[E:x1]]').contains(dash), isFalse);
  });

  test('message_citations_map_to_passages_like_the_lisa_tab', () {
    final m = Message.fromRecord(
      RecordModel.fromJson({
        'id': 'm1',
        'role': 'lisa',
        'content': 'Rent is capped [P1] and notice is 30 days [P2].',
        'citations': [
          {'key': 'P1', 'source': 's1', 'start': 0, 'end': 40, 'label': 'Lease s.4'},
          {'key': 'P2', 'source': 's1', 'locator': 'Clause 9'},
          {'key': 'P3'},
          {'source': 's2'},
          'not an object',
        ],
      }),
    );

    final passages = passagesOf(m);

    expect(passages.map((p) => p.key), ['P1', 'P2']);
    expect(passages[0].label, 'Lease s.4');
    expect(passages[0].start, 0, reason: 'an offset of 0 is a real offset');
    expect(passages[1].label, 'Clause 9', reason: 'label falls back to the locator');
    expect(passages[1].start, -1);
    expect(passages[1].end, -1);
  });
}
