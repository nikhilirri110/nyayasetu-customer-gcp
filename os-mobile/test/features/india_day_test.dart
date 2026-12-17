import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/core/push/push_service.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/causelist/case_numbers.dart';
import 'package:councilgpt_os/features/listening/conversation_screen.dart';
import 'package:councilgpt_os/features/listening/listening_controller.dart';
import 'package:councilgpt_os/features/matter_tabs/matter_tabs.dart' show availableMatterTabs;
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/features/causelist/causelist_data.dart' show istDayOf;
import 'package:councilgpt_os/features/settings/settings_common.dart' show ActionButton;
import 'package:councilgpt_os/features/settings/phone_line_page.dart';
import 'package:councilgpt_os/features/today/today_data.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';
import '../core/fake_push.dart';
import 'matter_tabs_rig.dart';

/// Monday 19 October 2026, noon UTC: the same calendar day almost everywhere.
final _now = DateTime.utc(2026, 10, 19, 12);
final _clock = todayClockProvider.overrideWithValue(() => _now);

Map<String, dynamic> get _indiaFirm => {...firmJson(), 'region': 'IN'};

Map<String, dynamic> _item(String id, {String hall = '3', String no = '7', String matter = 'm1', List<String> users = const [], String date = '2026-10-19'}) => {
  'id': id,
  'collectionName': 'causelist_items',
  'date': '$date 00:00:00.000Z',
  'court_code': 'TSHC',
  'court_hall': hall,
  'item_no': no,
  'case_number': 'WP/1234/2026',
  'bench': ['Justice A. Rao'],
  'petitioner': 'Ravi Kumar',
  'respondent': 'State of Telangana',
  'matter': matter,
  'users': users,
};

final _plan = {'id': 'p1', 'collectionName': 'plans', 'matter': 'm1', 'status': 'proposed', 'objective': 'File the writ petition', 'updated': '2026-10-19 11:00:00.000Z'};

double _y(WidgetTester tester, Finder f) => tester.getTopLeft(f).dy;

void _stillMotion(WidgetTester tester) {
  tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
}

/// Listening that records nothing: it hands back a conversation id at once.
class _FakeListening extends ListeningController {
  final started = <String?>[];

  @override
  ListeningState build() => const ListeningState();

  @override
  Future<String?> start({String? matter}) async {
    started.add(matter);
    state = const ListeningState(conversationId: 'c1');
    return 'c1';
  }
}

final _conversation = {
  'id': 'c1',
  'collectionName': 'conversations',
  'mode': 'listening',
  'status': 'recording',
  'segments': <Object>[],
};

void main() {
  final matters = [matterJson('m1', 'Ravi Kumar v. State'), matterJson('m2', 'Lakshmi Estates', number: '22-1020')];

  group('Today on the India site', () {
    testWidgets('Court today comes first (by hall and item), then Listen, then Needs you; a row opens the Court tab', (tester) async {
      _stillMotion(tester);
      await pumpApp(
        tester,
        matters: matters,
        firmRecord: _indiaFirm,
        lists: {
          'plans': [_plan],
          'causelist_items': [
            _item('i1', hall: '12', no: '2', matter: 'm2'),
            _item('i2', hall: '3', no: '7'),
            _item('i3', hall: '3', no: '40', matter: '', users: ['u1']),
            _item('i4', hall: '1', no: '1', matter: 'not-mine'),
          ],
        },
        overrides: [_clock],
      );
      expect(find.text('COURT TODAY'), findsOneWidget);
      final first = find.text('Court hall 3 · Item 7');
      final second = find.text('Court hall 3 · Item 40');
      final third = find.text('Court hall 12 · Item 2');
      expect(find.text('Court hall 1 · Item 1'), findsNothing, reason: 'not on a matter of mine and not my name');
      expect(_y(tester, first) < _y(tester, second) && _y(tester, second) < _y(tester, third), isTrue, reason: 'ordered by court hall and item');
      expect(find.text('Before Justice A. Rao'), findsNWidgets(3));
      expect(find.text('Listed for you, not in CouncilGPT yet'), findsOneWidget);
      expect(find.text('Add as matter'), findsOneWidget);
      // Court, then Listen, then Needs you.
      await tester.scrollUntilVisible(find.text('File the writ petition'), 200, scrollable: find.byType(Scrollable).first);
      expect(_y(tester, find.byKey(const Key('listen-button'))) < _y(tester, find.text('NEEDS YOU')), isTrue);
      await tester.scrollUntilVisible(first, -200, scrollable: find.byType(Scrollable).first);
      expect(_y(tester, find.text('COURT TODAY')) < _y(tester, find.byKey(const Key('listen-button'))), isTrue);

      await tester.tap(first);
      await tester.pumpAndSettle();
      final screen = tester.widget<MatterScreen>(find.byType(MatterScreen));
      expect((screen.id, screen.tab), ('m1', 'court'));
    });

    testWidgets('nothing listed today: tomorrow once its list is out', (tester) async {
      _stillMotion(tester);
      await pumpApp(
        tester,
        matters: matters,
        firmRecord: _indiaFirm,
        lists: {
          'causelist_items': [_item('i9', date: '2026-10-20')],
        },
        overrides: [_clock],
      );
      expect(find.text('COURT TOMORROW'), findsOneWidget);
    });

    testWidgets('the US site keeps its order: no court card, Listen above Needs you', (tester) async {
      _stillMotion(tester);
      await pumpApp(tester, matters: matters, lists: {'plans': [_plan]}, overrides: [_clock]);
      expect(find.text('COURT TODAY'), findsNothing);
      expect(find.byKey(const Key('listen-button')), findsOneWidget);
      expect(_y(tester, find.byKey(const Key('listen-button'))) < _y(tester, find.text('NEEDS YOU')), isTrue);
    });

    for (final dark in [false, true]) {
      testWidgets('India Today at text x2, ${dark ? 'dark' : 'light'}: nothing overflows', (tester) async {
        _stillMotion(tester);
        await pumpApp(
          tester,
          matters: matters,
          firmRecord: _indiaFirm,
          dark: dark,
          textScale: 2,
          lists: {
            'causelist_items': [_item('i2'), _item('i3', matter: '', users: ['u1'], no: '40')],
          },
          overrides: [_clock],
        );
        expect(tester.takeException(), isNull);
        expect(find.byKey(const Key('court-today')), findsOneWidget);
      });
    }
  });

  group('starting to listen', () {
    testWidgets('Listen on Today starts and opens the conversation with the consent line', (tester) async {
      _stillMotion(tester);
      final fake = _FakeListening();
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'conversations': [_conversation],
        },
        overrides: [_clock, listeningProvider.overrideWith(() => fake)],
      );
      await tester.tap(find.byKey(const Key('listen-button')));
      await tester.pumpAndSettle();
      expect(fake.started, [null]);
      expect(find.byType(ConversationScreen), findsOneWidget);
      expect(find.text("Remember to take your client's consent before recording."), findsOneWidget);
    });

    testWidgets('the matter header Listen files to that matter', (tester) async {
      _stillMotion(tester);
      final fake = _FakeListening();
      final rig = await pumpApp(
        tester,
        matters: matters,
        lists: {
          'conversations': [_conversation],
        },
        overrides: [_clock, listeningProvider.overrideWith(() => fake)],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.more_horiz));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Listen'));
      await tester.pumpAndSettle();
      expect(fake.started, ['m1']);
      expect(find.byType(ConversationScreen), findsOneWidget);
    });

    testWidgets('conversation_ready notice opens the conversation', (tester) async {
      _stillMotion(tester);
      final platform = FakePushPlatform()..initial = notice('conversation_ready', record: 'c1', link: '/m/conversations/c1');
      final rig = await pumpApp(
        tester,
        matters: matters,
        prefs: const {'push_launched_before': true},
        lists: {
          'conversations': [
            {..._conversation, 'status': 'processing'},
          ],
        },
        api: (req) async => req.url.path == '/api/os/devices' ? (200, {'id': 'dev1'}) : (404, {'error': 'no script'}),
        overrides: [_clock, pushPlatformProvider.overrideWithValue(platform), appVersionProvider.overrideWithValue(() async => '1.0.0+1')],
      );
      rig.container.read(pushServiceProvider);
      await tester.pumpAndSettle();
      expect(find.byType(ConversationScreen), findsOneWidget);
      expect(find.textContaining('Lisa is reading the conversation'), findsOneWidget);
    });
  });

  group('Settings', () {
    testWidgets('India: the identity page saves every spelling and the enrolment number (the old cause-list names page is retired)', (tester) async {
      final rig = await pumpApp(
        tester,
        firmRecord: _indiaFirm,
        lists: {'users': [userJson()]},
        api: (req) async => (200, {'ok': true}),
        overrides: [_clock],
      );
      unawaited(rig.router.push('/settings'));
      await tester.pumpAndSettle();
      expect(find.text('Name on cause lists', skipOffstage: false), findsNothing);
      await tester.scrollUntilVisible(find.text('Identity, numbers and courts'), 200, scrollable: find.byType(Scrollable).last);
      await tester.tap(find.text('Identity, numbers and courts'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('identity-name-field')), 'M. RAVI KUMAR');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('identity-name-add')));
      await tester.tap(find.byKey(const Key('identity-name-add')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('identity-name-field')), 'M RAVI KUMAR');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('identity-name-add')));
      await tester.tap(find.byKey(const Key('identity-name-add')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('identity-id-value')));
      await tester.enterText(find.byKey(const Key('identity-id-value')), 'TS/1234/2010');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('identity-id-add')));
      await tester.tap(find.byKey(const Key('identity-id-add')));
      await tester.pumpAndSettle();
      await _bringUp(tester, find.byKey(const Key('identity-save')));
      await tester.tap(find.byKey(const Key('identity-save')));
      await tester.pumpAndSettle();
      expect(rig.requests.where((r) => r.$2 == '/api/os/profile/causelist'), isEmpty);
      final post = rig.requests.firstWhere((r) => r.$2 == '/api/os/profile/identity');
      final body = jsonDecode(post.$3! as String) as Map;
      expect(body['names'], ['M. RAVI KUMAR', 'M RAVI KUMAR']);
      expect(body['advocate_ids'], [
        {'kind': 'enrolment', 'value': 'TS/1234/2010'},
      ]);
    });

    testWidgets('India: names saved on the web show here (not the cached sign-in copy), and nothing is saved before they load', (tester) async {
      final rig = await pumpApp(
        tester,
        firmRecord: _indiaFirm,
        lists: {
          'users': [
            {...userJson(), 'causelist_names': ['D. JAGAN MOHAN REDDY'], 'enrolment_no': 'TS/999/2010'},
          ],
        },
        api: (req) async => (200, {'ok': true}),
        overrides: [_clock],
      );
      unawaited(rig.router.push('/settings'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Identity, numbers and courts'), 200, scrollable: find.byType(Scrollable).last);
      expect(find.text('D. JAGAN MOHAN REDDY'), findsOneWidget, reason: 'the Settings row reads the live record');
      await tester.tap(find.text('Identity, numbers and courts'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('identity-name-D. JAGAN MOHAN REDDY')), findsOneWidget);
      // Unchanged: nothing to save, so the web's names are never overwritten from here.
      await _bringUp(tester, find.byKey(const Key('identity-save')));
      expect(tester.widget<ActionButton>(find.byKey(const Key('identity-save'))).onPressed, isNull);
      expect(rig.requests.where((r) => r.$2 == '/api/os/profile/identity'), isEmpty);
    });

    testWidgets('India: when the live record cannot be loaded, nothing can be saved over the web names', (tester) async {
      final rig = await pumpApp(
        tester,
        firmRecord: _indiaFirm,
        // No users record: the live read fails and the cached sign-in copy is all there is.
        api: (req) async => (200, {'ok': true}),
        overrides: [_clock],
      );
      unawaited(rig.router.push('/settings'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Identity, numbers and courts'), 200, scrollable: find.byType(Scrollable).last);
      await tester.tap(find.text('Identity, numbers and courts'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('identity-load-failed')), findsOneWidget);
      expect(find.byKey(const Key('identity-name-field')), findsNothing);
      expect(tester.widget<ActionButton>(find.byKey(const Key('identity-save'))).onPressed, isNull);
      expect(rig.requests.where((r) => r.$2 == '/api/os/profile/identity'), isEmpty);
    });

    testWidgets('US: no identity row', (tester) async {
      final rig = await pumpApp(tester, overrides: [_clock]);
      unawaited(rig.router.push('/settings'));
      await tester.pumpAndSettle();
      expect(find.text('Identity, numbers and courts', skipOffstage: false), findsNothing);
    });

    testWidgets('the phone line takes the site dial code (+91 on India)', (tester) async {
      final rig = await pumpApp(
        tester,
        firmRecord: _indiaFirm,
        api: (req) async => req.method == 'GET'
            ? (200, {'enabled': true, 'line': '+918065523333', 'phone': '', 'dial': '+91', 'consent': 'I agree to a call.'})
            : (200, {'id': 'v1', 'phone': '+919848022338'}),
        overrides: [_clock],
      );
      unawaited(rig.router.push('/settings'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Phone line'));
      await tester.pumpAndSettle();
      expect(find.byType(PhoneLinePage), findsOneWidget);
      expect(find.text('+91 80655 23333'), findsOneWidget);
      await tester.enterText(find.byType(TextField).first, '9848022338');
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(find.byType(TextField).first).controller!.text, '98480 22338');
      await tester.tap(find.byType(CheckboxListTile));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Call me with a code'));
      await tester.pumpAndSettle();
      final call = rig.requests.lastWhere((r) => r.$1 == 'POST' && r.$2 == '/api/os/phone');
      expect(jsonDecode(call.$3! as String), {'action': 'call', 'phone': '+919848022338', 'consent': true});
    });
  });

  group('Court tab (India)', () {
    test('is offered on the India site whatever the firm workflow switches, and keeps its switch elsewhere', () {
      expect(availableMatterTabs(const FirmFeatures(), india: true), contains('court'));
      expect(availableMatterTabs(const FirmFeatures()), isNot(contains('court')));
    });

    test("today's cause list is India's day, whatever the phone's zone", () {
      // 15:10 in New York is 00:40 the next day in India.
      expect(istDayOf(DateTime.utc(2026, 10, 19, 19, 10)).iso, '2026-10-20');
      expect(istDayOf(DateTime.utc(2026, 10, 19, 12)).iso, '2026-10-19');
    });

    for (final (dark, scale) in [(false, 1.0), (true, 2.0)]) {
      testWidgets('case numbers and listed items; the editor saves court and normalised numbers (${dark ? 'dark' : 'light'}, x$scale)', (tester) async {
        final rig = TabRig(
          firm: _indiaFirm,
          lists: {
            'causelist_items': [_item('i2'), _item('i5', date: '2026-10-12', no: '19')],
          },
        );
        final matter = Matter.fromRecord(RecordModel.fromJson({...matterRecord(), 'court_code': 'TSHC', 'case_numbers': ['WP/1/2026']}));
        await pumpTab(tester, rig, SingleChildScrollView(child: CourtListingSection(matter: matter)), dark: dark, textScale: scale);
        expect(tester.takeException(), isNull);
        expect(find.text('Telangana High Court'), findsOneWidget);
        expect(find.text('WP/1/2026'), findsOneWidget);
        expect(find.text('Court hall 3 · Item 7'), findsOneWidget);
        expect(_y(tester, find.text('Court hall 3 · Item 7')) < _y(tester, find.text('Court hall 3 · Item 19')), isTrue, reason: 'latest list first');
        await reveal(tester, find.byKey(const Key('case-numbers-edit')));
        await tester.tap(find.byKey(const Key('case-court-APHC')));
        await tester.pumpAndSettle();
        await tester.enterText(find.byKey(const Key('case-number-field')), 'W.P.No.1234 of 2026');
        await tester.pumpAndSettle();
        expect(find.text('Saved as WP/1234/2026'), findsOneWidget);
        await tester.tap(find.byKey(const Key('case-number-add')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('case-numbers-save')));
        await tester.pumpAndSettle();
        expect(rig.writes.single.path, '/api/os/matters/m1/case-numbers');
        expect(rig.writes.single.body, {
          'court_code': 'APHC',
          'case_numbers': ['WP/1/2026', 'WP/1234/2026'],
        });
      });
    }
  });
}

/// Scrolls [f] into view and clear of the bottom edge (a sticky bar may cover it).
Future<void> _bringUp(WidgetTester tester, Finder f) async {
  if (f.evaluate().isEmpty) {
    // Not built yet in a lazy list: scroll the page (the Scrollable around the name field) to it.
    final page = find.ancestor(of: find.byKey(const Key('identity-name-field')), matching: find.byType(Scrollable)).first;
    await tester.scrollUntilVisible(f, 200, scrollable: page);
  }
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  final height = tester.view.physicalSize.height / tester.view.devicePixelRatio;
  if (tester.getCenter(f).dy > height - 170) {
    await tester.drag(find.ancestor(of: f, matching: find.byType(Scrollable)).first, const Offset(0, -240));
    await tester.pumpAndSettle();
  }
}
