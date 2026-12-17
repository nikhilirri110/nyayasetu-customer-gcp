import 'package:councilgpt_os/app/routes.dart';
import 'package:councilgpt_os/core/links/deep_links.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/causelist/causelist_data.dart';
import 'package:councilgpt_os/features/listening/conversation_data.dart';
import 'package:councilgpt_os/features/settings/phone_line_page.dart' show dialCodeOf, prettyPhoneNumber, formatNational;
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

Map<String, dynamic> item(String id, {String date = '2026-10-19', String court = 'TSHC', String hall = '3', String no = '14', String matter = '', List<String> users = const []}) => {
  'id': id,
  'collectionName': 'causelist_items',
  'date': '$date 00:00:00.000Z',
  'court_code': court,
  'court_hall': hall,
  'item_no': no,
  'matter': matter,
  'users': users,
  'bench': ['Justice A. Rao', 'Justice K. Lakshmi'],
  'petitioner': 'Ravi Kumar',
  'respondent': 'State of Telangana',
  'case_number': 'WP/1234/2026',
};

void main() {
  group('conversation record (contract shape)', () {
    final record = RecordModel.fromJson({
      'id': 'c1',
      'collectionName': 'conversations',
      'mode': 'listening',
      'status': 'ready',
      'matter': '',
      'segments': [
        {'i': 1, 'speaker': 'B', 'role': 'client', 'start': 4.0, 'end': 9.5, 'text': 'Naa land case gurinchi sir', 'lang': 'te'},
        {'i': 0, 'speaker': 'A', 'role': 'advocate', 'start': 0, 'end': 4, 'text': 'Tell me what happened.', 'lang': 'en'},
      ],
      'speakers': [
        {'label': 'A', 'role': 'advocate', 'confidence': 0.9},
        {'label': 'B', 'role': 'client', 'name': 'Ravi', 'confidence': 0.8},
      ],
      'summary': 'Ravi Kumar wants to challenge the revenue order.',
      'extraction': {
        'fields': [
          {'field': 'client_name', 'value': 'Ravi Kumar', 'quote': 'my name is Ravi Kumar'},
        ],
        'court': 'Telangana High Court',
        'case_type': 'Writ petition',
        'case_numbers': ['WP/1234/2026'],
        'client_phone': '+919848022338',
      },
      'match': {'matter': 'm1', 'score': 0.86, 'reasons': ['Same client', 'Same case number']},
      'gaps': [
        {'id': 'g1', 'field': 'order_date', 'question': 'When was the order passed?', 'why': 'Limitation runs from it.', 'answered': false},
        {'id': 'g2', 'field': 'fir', 'question': 'FIR number?', 'answered': true, 'answer': '123/2026', 'quote': 'FIR 123', 'source': 'client_call'},
      ],
    });

    test('reads segments in order, speakers, match, gaps and the extra intake fields', () {
      final c = Conversation.fromRecord(record);
      expect(c.mode, ConversationMode.listening);
      expect(c.status, ConversationStatus.ready);
      expect(c.segments.map((s) => s.speaker), ['A', 'B'], reason: 'sorted by i');
      expect(c.roleOf('B'), SpeakerRole.client);
      expect(c.voices.map((v) => v.label), ['A', 'B']);
      expect(c.match!.strong, isTrue);
      expect(c.openGaps.map((g) => g.id), ['g1']);
      expect(c.extraction.caseNumbers, ['WP/1234/2026']);
      expect(c.extraction.clientPhone, '+919848022338');
      expect(c.extraction.quoteFor('client_name'), 'my name is Ravi Kumar');
    });

    test('a match under 0.80 is not offered; one tap moves a role on', () {
      expect(const ConversationMatch(matter: 'm1', score: 0.79).strong, isFalse);
      expect(const ConversationMatch(matter: 'm1', score: 0.80).strong, isTrue);
      expect(ConversationMatch.fromJson(null), isNull);
      expect(SpeakerRole.advocate.next, SpeakerRole.client);
      expect(SpeakerRole.client.next, SpeakerRole.other);
      expect(SpeakerRole.unknown.next, SpeakerRole.advocate);
    });

    test('the collection name lives in one constant', () {
      expect(conversationsCollection, 'conversations');
      expect(matterConversationsQuery('m1').collection, conversationsCollection);
    });
  });

  group('client calls and phones', () {
    test('client_calls rows read, cancelled included', () {
      final c = ClientCall.fromRecord(RecordModel.fromJson({
        'id': 'k1',
        'matter': 'm1',
        'status': 'cancelled',
        'gaps': ['g1', 'g2'],
        'answers': [
          {'gap_id': 'g1', 'answer': '12 Sept 2026', 'quote': 'twelfth September'},
        ],
      }));
      expect(c.status, ClientCallStatus.cancelled);
      expect(c.status.pending, isFalse);
      expect(c.gaps, ['g1', 'g2']);
      expect(c.answers.single.gapId, 'g1');
      expect(ClientCallStatus.rescheduled.pending, isTrue);
      expect(c.status.retryable, isTrue);
    });

    test('an answer the client did not know is not counted as written', () {
      final c = ClientCall.fromRecord(RecordModel.fromJson({
        'id': 'k1',
        'status': 'completed',
        'gaps': [
          {'id': 'g1', 'field': 'order_date', 'question': 'When?', 'why': '', 'conversation': 'c1'},
          {'id': 'g2', 'field': 'fir', 'question': 'FIR?', 'why': '', 'conversation': 'c1'},
        ],
        'answers': [
          {'gap_id': 'g1', 'answer': '12 Sept 2026', 'quote': 'twelfth September', 'at': '2026-10-19'},
          {'gap_id': 'g2', 'answer': '', 'quote': 'I do not know', 'unknown': true, 'at': '2026-10-19'},
        ],
      }));
      expect(c.gaps, ['g1', 'g2']);
      expect(c.knownAnswers, 1);
      expect(c.answers.last.unknown, isTrue);
      expect(c.status.retryable, isFalse);
    });

    test('phone numbers become +91 E.164', () {
      expect(normalizePhone('98480 22338'), '+919848022338');
      expect(normalizePhone('098480 22338'), '+919848022338');
      expect(normalizePhone('+91 98480-22338'), '+919848022338');
      expect(normalizePhone('12'), isNull);
      expect(normalizePhone(''), isNull);
    });

    test('the phone line uses the site dial code', () {
      expect(dialCodeOf('+91'), '91');
      expect(dialCodeOf(null), '1');
      expect(prettyPhoneNumber('+919848022338'), '+91 98480 22338');
      expect(prettyPhoneNumber('+14352666669'), '+1 (435) 266-6669');
      expect(formatNational('9848022338', '91'), '98480 22338');
      expect(formatNational('4352666669', '1'), '(435) 266-6669');
    });

    test('client, contact, user, matter and deadline read the new fields', () {
      final client = FirmClient.fromRecord(RecordModel.fromJson({'id': 'cl1', 'phone': '+919848022338', 'language': 'te', 'email': 'r@x.in'}));
      expect((client.phone, client.language, client.email), ('+919848022338', 'te', 'r@x.in'));
      expect(Contact.fromRecord(RecordModel.fromJson({'id': 'ct1', 'phone': '+911'})).phone, '+911');
      final user = OsUser.fromRecord(RecordModel.fromJson({'id': 'u1', 'causelist_names': ['M. RAVI', 'M RAVI KUMAR'], 'enrolment_no': 'TS/1/2010'}));
      expect(user.causelistNames, ['M. RAVI', 'M RAVI KUMAR']);
      expect(user.enrolmentNo, 'TS/1/2010');
      final matter = Matter.fromRecord(RecordModel.fromJson({'id': 'm1', 'court_code': 'APHC', 'case_numbers': ['WP/1/2026']}));
      expect(matter.courtCode, CourtCode.aphc);
      expect(matter.caseNumbers, ['WP/1/2026']);
      final d = Deadline.fromRecord(RecordModel.fromJson({'id': 'd1', 'origin': 'causelist', 'item_no': '14', 'court_hall': '3', 'bench': ['Justice A']}));
      expect(d.origin, DeadlineOrigin.causelist);
      expect((d.itemNo, d.courtHall), ('14', '3'));
      expect(d.bench, ['Justice A']);
    });
  });

  group('cause lists', () {
    test('case numbers normalise to TYPE/NUM/YEAR', () {
      expect(normalizeCaseNumber('W.P.No.1234 of 2026'), 'WP/1234/2026');
      expect(normalizeCaseNumber('wp 1234/2026'), 'WP/1234/2026');
      expect(normalizeCaseNumber('WP/01234/2026'), 'WP/1234/2026');
      expect(normalizeCaseNumber('CRL.A 55 OF 2025'), 'CRLA/55/2025');
      expect(normalizeCaseNumber('  '), '');
    });

    test('Court today: mine only, by court, hall and item; tomorrow when today is empty', () {
      final items = [
        CauselistItem.fromRecord(RecordModel.fromJson(item('i1', hall: '12', no: '3', matter: 'm1'))),
        CauselistItem.fromRecord(RecordModel.fromJson(item('i2', hall: '3', no: '40', users: ['u1']))),
        CauselistItem.fromRecord(RecordModel.fromJson(item('i3', hall: '3', no: '7', matter: 'm2'))),
        CauselistItem.fromRecord(RecordModel.fromJson(item('i4', court: 'APHC', hall: '1', no: '1', matter: 'm1'))),
        CauselistItem.fromRecord(RecordModel.fromJson(item('i5', hall: '1', no: '1', matter: 'other-firm-matter'))),
        CauselistItem.fromRecord(RecordModel.fromJson(item('i6', date: '2026-10-20', matter: 'm1'))),
      ];
      const today = CalendarDay(2026, 10, 19), tomorrow = CalendarDay(2026, 10, 20);
      final day = buildCourtDay(items: items, today: today, tomorrow: tomorrow, meId: 'u1', myMatters: {'m1', 'm2'});
      expect(day.title, 'Court today');
      expect(day.items.map((i) => i.id), ['i3', 'i2', 'i1', 'i4']);
      final next = buildCourtDay(items: [items.last], today: today, tomorrow: tomorrow, meId: 'u1', myMatters: {'m1'});
      expect(next.title, 'Court tomorrow');
      expect(next.items.single.id, 'i6');
      expect(hallAndItem(items.first), 'Court hall 12 · Item 3');
    });
  });

  group('the server\'s conversation shapes (WS1)', () {
    test('extraction extras, match name and number, near candidates, discarded', () {
      final c = Conversation.fromRecord(RecordModel.fromJson({
        'id': 'c1',
        'mode': 'listening',
        'status': 'discarded',
        'extraction': {
          'court_code': 'APHC',
          'cnr': 'APHC010012342026',
          'client_name': 'Lakshmi',
          'matter_name': 'Lakshmi v. State',
          'client_language': 'te',
          'counterparty': 'State of Andhra Pradesh',
          'candidates': [
            {'matter': 'm1', 'score': 0.78, 'reasons': ['Same client'], 'name': 'Lakshmi v. State', 'number': 'WP/9/2026'},
            {'matter': '', 'score': 0.6},
          ],
        },
        'match': {'matter': 'm2', 'score': 0.9, 'reasons': [], 'name': 'Reddy v. State', 'number': ''},
      }));
      expect(c.isFeature, isTrue);
      expect(c.closed, isTrue);
      expect(c.status, ConversationStatus.discarded);
      final x = c.extraction;
      expect((x.courtCode, x.cnr, x.clientName, x.matterName, x.clientLanguage, x.counterparty), ('APHC', 'APHC010012342026', 'Lakshmi', 'Lakshmi v. State', 'te', 'State of Andhra Pradesh'));
      expect(x.candidates.single.title, 'Lakshmi v. State, WP/9/2026');
      expect(c.match!.title, 'Reddy v. State');
    });

    test('a call-memory record (no mode) is not a listened conversation', () {
      expect(Conversation.fromRecord(RecordModel.fromJson({'id': 'c2', 'mode': '', 'status': ''})).isFeature, isFalse);
      expect(conversationsCollection, 'conversations');
      expect(matterConversationsQuery('m1').filter, contains('mode != ""'));
    });
  });

  group('cause-list items read removed_at', () {
    test('flagged by removed_at or by the engine\'s hearing marker', () {
      expect(CauselistItem.fromRecord(RecordModel.fromJson(item('i1'))).removed, isFalse);
      expect(CauselistItem.fromRecord(RecordModel.fromJson({...item('i1'), 'removed_at': '2026-10-19 01:30:00.000Z'})).removed, isTrue);
      expect(CauselistItem.fromRecord(RecordModel.fromJson({...item('i1'), 'removed_at': ''})).removed, isFalse);
      expect(CauselistItem.fromRecord(RecordModel.fromJson({...item('i1'), 'hearing': '$removedPrefix (07:00 read)'})).removed, isTrue);
    });
  });

  group('notice switches', () {
    test('the three new kinds read from devices.prefs, on unless switched off', () {
      final p = DevicePrefs.fromJson({'causelist': false});
      expect((p.conversationReady, p.causelist, p.clientCall), (true, false, true));
    });
  });

  group('links', () {
    test('the new push kinds open their places', () {
      expect(DeepLinks.forNotice({'kind': 'causelist', 'link': '/m/today'}), AppRoutes.today);
      expect(DeepLinks.forNotice({'kind': 'causelist'}), AppRoutes.today);
      expect(DeepLinks.forNotice({'kind': 'conversation_ready', 'record': 'c1'}), '/conversations/c1');
      expect(DeepLinks.forNotice({'kind': 'client_call', 'matter': 'm1'}), '/matters/m1?tab=overview');
      expect(DeepLinks.forNotice({'kind': 'conversation_ready', 'link': '/m/conversations/c9'}), '/conversations/c9');
      expect(DeepLinks.forNotice({'kind': 'client_call', 'link': '/m/matters/m2?tab=overview'}), '/matters/m2?tab=overview');
      expect(isAppPath('/conversations/abc'), isTrue);
    });
  });
}
