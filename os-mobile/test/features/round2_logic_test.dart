import 'package:councilgpt_os/core/api/api_client.dart' show UploadFile;
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/causelist/confirm_screen.dart' show newMatterFromCauselist;
import 'package:councilgpt_os/features/closing/closing_logic.dart';
import 'package:councilgpt_os/features/hearing_update/hearing_update_logic.dart';
import 'package:councilgpt_os/core/site.dart' show Site;
import 'package:councilgpt_os/features/new_matter/draft.dart' show NewMatterDraft, matterRequestBody;
import 'package:councilgpt_os/features/new_matter/new_matter_lists.dart' show CountryLists;
import 'package:councilgpt_os/features/portals/portals.dart';
import 'package:councilgpt_os/features/identity/identity_logic.dart';
import 'package:councilgpt_os/features/journey/journey_logic.dart';
import 'package:councilgpt_os/features/notes/note_markdown.dart';
import 'package:fleather/fleather.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

MatterEvent ev(String id, String date, {String kind = 'hearing_listed', String status = 'confirmed', Map<String, dynamic> data = const {}}) =>
    MatterEvent.fromRecord(RecordModel.fromJson({'id': id, 'matter': 'm1', 'date': '$date 12:00:00.000Z', 'kind': kind, 'status': status, 'title': id, 'data': data}));

Deadline hearing(String id, String date, {String status = 'open', String origin = 'causelist', String verifiedBy = 'u1', String hall = '', String item = '', List<String> outcome = const []}) =>
    Deadline.fromRecord(RecordModel.fromJson({
      'id': id,
      'matter': 'm1',
      'kind': 'hearing',
      'status': status,
      'due': '$date 12:00:00.000Z',
      'all_day': true,
      'origin': origin,
      'verified_by': verifiedBy,
      'court_hall': hall,
      'item_no': item,
      'outcome': outcome,
    }));

void main() {
  group('name spelling suggestions', () {
    test('the spec examples from "Hemanth Kumar T"', () {
      final s = suggestNameSpellings('Hemanth Kumar T');
      expect(s.first, 'Hemanth Kumar T');
      expect(s, containsAll(['Hemanth Kumar T', 'T. Hemanth Kumar', 'T.H. Kumar']));
    });

    test('initials first gives the same spellings', () {
      expect(suggestNameSpellings('T. Hemanth Kumar'), containsAll(['T. Hemanth Kumar', 'Hemanth Kumar T', 'T.H. Kumar']));
    });

    test('a full surname is read both ways', () {
      final s = suggestNameSpellings('Thota Hemanth Kumar', max: 20);
      expect(s, containsAll(['Thota Hemanth Kumar', 'Hemanth Kumar Thota', 'T. Hemanth Kumar', 'Hemanth Kumar T', 'T.H. Kumar']));
    });

    test('no repeats, nothing already saved, and a cap', () {
      final s = suggestNameSpellings('hemanth kumar t', except: ['T. HEMANTH KUMAR']);
      expect(s.where((x) => x.toLowerCase().replaceAll('.', '').replaceAll(' ', '') == 'themanthkumar'), isEmpty);
      expect({for (final x in s) x.toLowerCase()}.length, s.length);
      expect(suggestNameSpellings('A B C D E F G H', max: 3).length, lessThanOrEqualTo(3));
      expect(suggestNameSpellings('   '), isEmpty);
      expect(suggestNameSpellings('Ravi'), ['Ravi']);
    });
  });

  group('identity numbers', () {
    test('one number however it is typed', () {
      expect(normalizeAdvocateId('ts 1234 2015'), 'TS/1234/2015');
      expect(normalizeAdvocateId('TS-1234-2015'), 'TS/1234/2015');
      expect(normalizeAdvocateId('TS/1234/2015'), 'TS/1234/2015');
      expect(normalizeAdvocateId(' tg.0123 / 2019 '), 'TG/0123/2019', reason: 'leading zeros stay');
      expect(normalizeAdvocateId('12345'), '12345');
      expect(sameAdvocateId('ap 77 2001', 'AP/77/2001'), isTrue);
      expect(sameAdvocateId('AP/077/2001', 'AP/77/2001'), isFalse);
    });

    test('kept as typed with the normal form, added once', () {
      const a = AdvocateId(kind: AdvocateIdKind.enrolment, value: 'ts 1234 2015');
      expect(a.toJson(), {'kind': 'enrolment', 'value': 'ts 1234 2015', 'norm': 'TS/1234/2015'});
      final list = addAdvocateId(addAdvocateId(const [], a), const AdvocateId(kind: AdvocateIdKind.enrolment, value: 'TS-1234-2015'));
      expect(list, hasLength(1));
      const other = AdvocateId(kind: AdvocateIdKind.other, label: 'Bar association', value: 'HBA 9');
      expect(other.toJson()['label'], 'Bar association');
    });

    test('the older enrolment number joins the list', () {
      final u = OsUser.fromRecord(RecordModel.fromJson({'id': 'u1', 'enrolment_no': 'TS/1/2010', 'advocate_ids': [{'kind': 'tshc_code', 'value': '55'}]}));
      expect(u.allAdvocateIds.map((a) => a.kind), [AdvocateIdKind.enrolment, AdvocateIdKind.tshcCode]);
      expect(u.identityDone, isTrue);
    });

    test('courts keep one primary, first', () {
      const tshc = PracticeCourt(code: PracticeCourtCode.tshc, name: 'Telangana High Court');
      final hyd = PracticeCourt(code: PracticeCourtCode.district, district: 'Hyderabad', name: districtCourtName('Hyderabad', telangana: true));
      var courts = addCourt(const [], tshc);
      courts = addCourt(courts, hyd);
      expect(courts.first.primary, isTrue);
      expect(courts.last.primary, isFalse);
      courts = makePrimary(courts, hyd);
      expect(courts.first.district, 'Hyderabad');
      expect(courts.where((c) => c.primary), hasLength(1));
      courts = removeCourt(courts, courts.first);
      expect(courts.single.primary, isTrue);
      final body = identityBody(names: [' T. Hemanth Kumar ', ''], ids: const [AdvocateId(kind: AdvocateIdKind.enrolment, value: 'TS 1 2010')], courts: courts, portalMobile: ' 98480 00000 ');
      expect(body['names'], ['T. Hemanth Kumar']);
      expect((body['advocate_ids']! as List).single, {'kind': 'enrolment', 'value': 'TS 1 2010'}, reason: 'the server normalises; its schema is strict');
      expect((body['courts']! as List).single, containsPair('primary', true));
      expect(body['portal_mobile'], '98480 00000');
    });
  });

  group('journey', () {
    const today = CalendarDay(2026, 10, 20);

    test('past latest first, future soonest first, dismissed hidden', () {
      final j = buildJourney(
        today: today,
        events: [
          ev('old', '2026-09-01', kind: 'opened'),
          ev('mid', '2026-10-10', kind: 'hearing_outcome'),
          ev('far', '2026-12-01'),
          ev('soon', '2026-10-24'),
          ev('gone', '2026-10-25', status: 'dismissed'),
          ev('guess', '2026-10-19', kind: 'adjourned_suggested', status: 'suggested'),
        ],
      );
      expect(j.upcoming.map((e) => e.id), ['soon', 'far']);
      expect(j.past.map((e) => e.id), ['guess', 'mid', 'old']);
      expect(j.suggestions, 1);
    });

    test('what is scheduled today is ahead; what already happened today is history', () {
      final j = buildJourney(
        today: today,
        events: [ev('listed', '2026-10-20', kind: 'hearing_listed'), ev('recorded', '2026-10-20', kind: 'conversation')],
      );
      expect(j.upcoming.map((e) => e.id), ['listed']);
      expect(j.past.map((e) => e.id), ['recorded']);
    });

    test('next date: earliest confirmed date from today, with where', () {
      final j = buildJourney(
        today: today,
        events: [
          ev('far', '2026-12-01'),
          ev('guess', '2026-10-21', status: 'suggested'),
          ev('outcome', '2026-10-10', kind: 'hearing_outcome', data: {'next_date': '2026-10-24', 'court_hall': '21', 'item_no': '14'}),
        ],
        deadlines: [hearing('d1', '2026-10-24'), hearing('lisa', '2026-10-22', origin: 'extracted', verifiedBy: '')],
      );
      expect(j.next!.day, const CalendarDay(2026, 10, 24));
      expect(nextLine(j.next), 'Next: 24 Oct, Court Hall 21, item 14');
    });

    test('a listed hearing on the dates counts; none says so', () {
      final j = buildJourney(today: today, events: const [], deadlines: [hearing('d1', '2026-10-20', hall: 'CH 3', item: '7'), hearing('done', '2026-10-21', status: 'met')]);
      expect(nextLine(j.next), 'Next: 20 Oct, CH 3, item 7');
      expect(nextLine(buildJourney(today: today, events: const []).next), 'No next date. Add it');
    });

    test('outcomes read from wire values or labels', () {
      expect(outcomeLabels(['adjourned', 'Notice issued', 'odd']), 'Adjourned, Notice issued, odd');
      expect(eventDetailLine(ev('x', '2026-10-10', kind: 'hearing_outcome', data: {'outcomes': ['adjourned'], 'next_date': '2026-10-24', 'court_hall': '5'})), 'Court Hall 5 · Adjourned · next 24 Oct');
    });
  });

  group('hearing update form', () {
    HearingUpdateDraft draft() => HearingUpdateDraft(matterId: 'm1', hearingId: 'd1', heldOn: const CalendarDay(2026, 10, 20));

    test('needs an outcome and a next date (or "not given")', () {
      final d = draft();
      expect(d.problem, 'Pick what happened.');
      d.outcomes.add(HearingOutcome.adjourned);
      expect(d.problem, contains('next date'));
      d.nextDate = const CalendarDay(2026, 10, 20);
      expect(d.problem, 'The next date must be after the hearing.');
      d.nextDate = const CalendarDay(2026, 10, 24);
      expect(d.valid, isTrue);
      d.nextDate = null;
      d.nextNotGiven = true;
      expect(d.valid, isTrue);
    });

    test('disposed needs no next date', () {
      final d = draft()..outcomes.add(HearingOutcome.disposed);
      expect(d.valid, isTrue);
      expect(d.disposed, isTrue);
    });

    test('the payload', () {
      final d = draft()
        ..outcomes.addAll([HearingOutcome.noticeIssued, HearingOutcome.adjourned])
        ..nextDate = const CalendarDay(2026, 11, 3)
        ..courtHall = ' 21 '
        ..itemNo = '14'
        ..note = '# Heard\n\nCounsel sought time.'
        ..idea = 'Cite **Rule 5**';
      d.noteFiles.add(const UploadFile(name: 'p.jpg', path: '/tmp/p.jpg'));
      final p = d.payload();
      expect(p.fields, {
        'hearing': 'd1',
        'held_on': '2026-10-20',
        'next_date': '2026-11-03',
        'court_hall': '21',
        'item_no': '14',
        'note': '# Heard\n\nCounsel sought time.',
        'idea': 'Cite **Rule 5**',
      });
      expect(p.lists['outcomes'], ['adjourned', 'notice_issued'], reason: 'in the order offered');
      expect(p.files.single.field, 'note_files');
      final disposed = draft()
        ..outcomes.add(HearingOutcome.disposed)
        ..nextDate = const CalendarDay(2026, 11, 3);
      expect(disposed.payload().fields.containsKey('next_date'), isFalse);
    });

    test('hearings to update: open ones in court order, the linked one first', () {
      final list = hearingsToUpdate([
        hearing('b', '2026-10-20', hall: '5', item: '2'),
        hearing('a', '2026-10-20', hall: '2', item: '9'),
        hearing('done', '2026-10-20', hall: '1', outcome: ['adjourned']),
      ], first: 'b');
      expect(list.map((h) => h.id), ['b', 'a']);
      expect(hearingsToUpdate([hearing('done', '2026-10-20', outcome: ['adjourned'])], first: 'done').single.id, 'done');
    });
  });

  group('note markdown', () {
    String round(String md) => deltaToMarkdown(markdownToDelta(md));

    test('round trip of every supported block and style', () {
      const md = '# Hearing on 20 Oct\n\n'
          'The bench was **not** in a hurry, _really_ and ~~not~~ `CRP 12`.\n\n'
          '## Next steps\n\n'
          '- Collect the sale deed\n'
          '- Ask the clerk\n\n'
          '1. File counter\n'
          '2. Serve notice\n\n'
          '- [ ] Call the client\n'
          '- [x] Pay the fee\n\n'
          '> The court said time is of essence\n\n'
          'See [the order](https://tshc.gov.in/order.pdf) today.\n\n'
          '![Photo of the board](attachment:board.jpg)\n\n'
          '[order.pdf](attachment:order.pdf)\n\n'
          '---\n\n'
          '```\nline one\nline two\n```';
      expect(round(md), md);
    });

    test('images and files on their own line become embeds', () {
      final ops = markdownToDelta('![x](attachment:a.jpg)\n\n[report](attachment:r.pdf)').toList();
      expect((ops[0].data as Map)['_type'], 'image');
      expect((ops[0].data as Map)['source'], 'attachment:a.jpg');
      expect((ops[2].data as Map)['_type'], 'file');
      expect((ops[2].data as Map)['name'], 'report');
    });

    test('nested styles and escapes survive', () {
      expect(round('**bold _and italic_ bold**'), '**bold _and italic_ bold**');
      expect(round(r'2 \* 3 is not \_italic\_'), r'2 \* 3 is not \_italic\_');
      expect(round(r'\# not a heading'), r'\# not a heading');
      expect(round('***both***'), isNotEmpty);
    });

    test('a document built in the editor comes out as Markdown', () {
      final doc = ParchmentDocument();
      doc.insert(0, 'Plan');
      doc.format(0, 4, ParchmentAttribute.bold);
      doc.insert(4, '\nfirst');
      doc.format(5, 5, ParchmentAttribute.block.checkList);
      doc.insert(doc.length - 1, '\n');
      doc.insert(doc.length - 1, BlockEmbed.image('attachment:p.jpg'));
      expect(noteMarkdown(doc), '**Plan**\n\n- [ ] first\n\n![](attachment:p.jpg)');
    });

    test('web markdown with star italics and soft breaks reads', () {
      final md = round('Some *italic* text\nand a second line');
      expect(md, 'Some _italic_ text\n\nand a second line');
    });

    test('attachment names and lookups', () {
      expect(safeAttachmentName('Photo 18 Oct 2026 14.32.JPG'), 'Photo_18_Oct_2026_14.32.jpg');
      expect(safeAttachmentName('(scan).pdf'), 'scan.pdf');
      expect(uniqueAttachmentName('p.jpg', ['P.jpg', 'p_2.jpg']), 'p_3.jpg');
      expect(attachmentRefs('![a](attachment:x.jpg) and [b](attachment:y.pdf) ![c](attachment:x.jpg)'), ['x.jpg', 'y.pdf']);
      expect(resolveAttachment('board.jpg', ['board_ab12cd34ef.jpg', 'other.png']), 'board_ab12cd34ef.jpg');
      expect(resolveAttachment('board.jpg', ['board.jpg']), 'board.jpg');
      expect(resolveAttachment('missing.jpg', ['board.jpg']), isNull);
      expect(isImageName('a.HEIC'), isTrue);
      expect(isImageName('a.pdf'), isFalse);
    });
  });

  group('round 2 wiring', () {
    test("'This is my case' opens a new matter with the server's prefill", () {
      final item = CauselistItem.fromRecord(RecordModel.fromJson({'id': 'i1', 'court_code': 'TSHC', 'case_number': 'WP/9/2026', 'petitioner': 'A', 'respondent': 'B'}));
      final url = Uri.parse(newMatterFromCauselist({'name': 'Lakshmi v. State', 'court_code': 'APHC', 'case_numbers': ['WP/1234/2026']}, item));
      expect(url.path, '/matters/new');
      expect(url.queryParameters, {'case_numbers': 'WP/1234/2026', 'court': 'APHC', 'name': 'Lakshmi v. State'});
      expect(Uri.parse(newMatterFromCauselist(null, item)).queryParameters, {'case_numbers': 'WP/9/2026', 'court': 'TSHC', 'name': 'A v. B'});
    });

    test('the new matter carries the court and case number to POST /matters', () {
      final d = NewMatterDraft.empty(CountryLists.of(Site.india), DateTime(2026, 10, 20)).copyWith(courtCode: 'TSHC', caseNumbers: ['WP/1/2026']);
      final body = matterRequestBody(d);
      expect(body['court_code'], 'TSHC');
      expect(body['case_numbers'], ['WP/1/2026']);
      expect(matterRequestBody(NewMatterDraft.empty(CountryLists.of(Site.india), DateTime(2026, 10, 20))).containsKey('case_numbers'), isFalse);
    });

    test("court portals: the server's ids and order, and its GET /portal shape", () {
      expect([for (final p in portalsFor(court: CourtCode.tshc)) p.id], ['hcservices', 'tshc_csis', 'efiling3', 'tshc_causelist']);
      expect([for (final p in portalsFor(court: CourtCode.other)) p.id], ['ecourts_services', 'efiling3', 'ecourts_pay']);
      final p = Portal.fromJson({
        'id': 'efiling3', 'name': 'eCourts eFiling 3.0', 'for': 'Online filing', 'courts': ['TSHC'],
        'urls': {'efiling': 'https://filing.ecourts.gov.in/pdedev/'}, 'needs': ['captcha', 'otp', 'oath_video', 'something_new'],
      });
      expect((p.id, p.status, p.file), ('efiling3', false, true));
      expect(p.needs, [PortalNeed.captcha, PortalNeed.otp, PortalNeed.oathVideo]);
    });

    test('remedies from closing deadlines leave out follow-ups; the server list adds the outer date', () {
      RecordModel dl(String id, String rule, {bool confirmed = false}) => RecordModel.fromJson({
        'id': id, 'matter': 'm1', 'kind': 'filing', 'status': 'open', 'due': '2026-11-17 12:00:00.000Z', 'origin': 'closing', 'rule': rule, 'confirmed': confirmed, 'title': 'Last day: Writ appeal',
      });
      final fromDates = remediesFromDates([dl('d1', 'writ_appeal', confirmed: true), dl('d2', 'followup:caveat')]);
      expect([for (final r in fromDates) (r.deadline, r.name, r.outerDate)], [('d1', 'Writ appeal', null)]);
      final server = [Remedy.fromJson({'rule': 'writ_appeal', 'remedy': 'Writ appeal', 'safe_date': '2026-11-17', 'outer_date': '2026-12-01', 'deadline': 'd1', 'confirmed': false})];
      final shown = mergeRemedies(server, fromDates).single;
      expect((shown.outerDate?.iso, shown.confirmed), ('2026-12-01', true));
    });
  });
}
