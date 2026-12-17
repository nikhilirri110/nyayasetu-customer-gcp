import 'dart:convert';

import 'package:councilgpt_os/core/api/api_client.dart' show UploadFile;
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/acks/ack_sheet.dart';
import 'package:councilgpt_os/features/causelist/confirm_screen.dart';
import 'package:councilgpt_os/features/closing/closing_logic.dart';
import 'package:councilgpt_os/features/closing/closing_section.dart';
import 'package:councilgpt_os/features/hearing_update/hearing_update_screen.dart';
import 'package:councilgpt_os/features/identity/identity_page.dart';
import 'package:councilgpt_os/features/journey/journey_tab.dart';
import 'package:councilgpt_os/features/notes/note_editor.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart' show firmJson;
import '../core/png.dart';
import 'matter_tabs_rig.dart';

Map<String, dynamic> _deadline(String id, {String origin = 'closing', bool confirmed = false, String title = 'Writ appeal', String due = '2026-11-17'}) => {
  'id': id,
  'collectionName': 'deadlines',
  'matter': 'm1',
  'kind': 'filing',
  'status': 'open',
  'due': '$due 12:00:00.000Z',
  'all_day': true,
  'origin': origin,
  'confirmed': confirmed,
  'rule': 'tshc-wa',
  'title': title,
};

const _noAppeal = {
  'site': 'CouncilGPT',
  'action': 'Record that the client does not want to appeal',
  'fields': [
    {'label': 'Client instruction', 'value': 'Do not appeal'},
  ],
  'documents': <Object>[],
  'fee': null,
};

/// Scrolls a long lazy list until [f] is built, then taps it.
Future<void> deep(WidgetTester tester, Finder f, {bool up = false}) async {
  await tester.scrollUntilVisible(f, up ? -250 : 250, scrollable: find.byType(Scrollable).first);
  await reveal(tester, f);
}

void main() {
  group('acknowledgement sheet', () {
    testWidgets('Proceed needs the box ticked; the exact words are shown', (tester) async {
      var proceeded = 0;
      var cancelled = 0;
      final rig = TabRig();
      await pumpTab(
        tester,
        rig,
        SingleChildScrollView(
          child: AckBody(
            kind: AckKind.portalSubmit,
            payload: AckPayload.fromJson({
              'site': 'Telangana High Court',
              'action': 'Submit the writ petition',
              'fields': [
                {'label': 'Petitioner', 'value': 'Ravi Kumar'},
              ],
              'documents': [
                {'name': 'petition.pdf', 'pages': 12, 'size': 204800},
              ],
              'fee': {'amount': '500', 'currency': 'INR'},
            }),
            onProceed: () => proceeded++,
            onCancel: () => cancelled++,
          ),
        ),
      );
      expect(find.text(ackText), findsOneWidget);
      expect(ackText, 'I have checked this and I want CouncilGPT to proceed. I understand Lisa can make mistakes and I am responsible for what is filed.');
      expect(find.text('Submit the writ petition'), findsOneWidget);
      expect(find.text('Ravi Kumar'), findsOneWidget);
      expect(find.text('petition.pdf'), findsOneWidget);
      expect(find.text('Fee: 500 INR'), findsOneWidget);
      expect(tester.widget<FilledButton>(find.byKey(const Key('ack-proceed'))).onPressed, isNull);
      await tester.tap(find.byKey(const Key('ack-proceed')));
      expect(proceeded, 0);
      await tester.tap(find.byKey(const Key('ack-check')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('ack-proceed')));
      expect(proceeded, 1);
      await tester.tap(find.byKey(const Key('ack-cancel')));
      expect(cancelled, 1);
    });
  });

  group('acknowledgement screen (push ack_needed)', () {
    final pending = {
      'id': 'ack1',
      'collectionName': 'acknowledgements',
      'matter': 'm1',
      'user': 'u1',
      'kind': 'portal_submit',
      'status': 'pending',
      'payload': {
        'site': 'filing.ecourts.gov.in',
        'action': 'Submit: "e-File Case"',
        'fields': [
          {'label': 'Petitioner name', 'value': 'Lakshmi Devi'},
        ],
        'documents': <Object>[],
        'fee': 'Rs. 250',
      },
    };

    testWidgets("Proceed gives Lisa's pending request by its id, with the payload shown", (tester) async {
      final rig = TabRig(records: {'acknowledgements/ack1': pending});
      await pumpTab(tester, rig, const AckScreen(id: 'ack1'));
      expect(find.text('Lakshmi Devi'), findsOneWidget);
      await reveal(tester, find.byKey(const Key('ack-check')));
      await reveal(tester, find.byKey(const Key('ack-proceed')));
      final w = rig.writes.single;
      expect(w.path, '/api/os/acks');
      expect(w.body, {'id': 'ack1', 'payload': pending['payload'], 'agree': true, 'text': ackText, 'device': 'phone'});
    });

    testWidgets('Cancel voids it; nothing goes to the browser task', (tester) async {
      final rig = TabRig(records: {'acknowledgements/ack1': {...pending, 'browser_task': 't1'}});
      await pumpTab(tester, rig, const AckScreen(id: 'ack1'));
      await reveal(tester, find.byKey(const Key('ack-cancel')));
      expect(rig.writes.map((w) => '${w.path} ${w.body}'), ['/api/os/acks {id: ack1, action: cancel}']);
    });
  });

  group('remedies', () {
    test('safe and outer dates, and Lisa\'s calculation until confirmed', () {
      final l = remedyLines(Remedy.fromJson({
        'name': 'Writ appeal',
        'forum': 'Division Bench',
        'days': 30,
        'from': 'order',
        'safe_date': '2026-11-17',
        'outer_date': '2026-12-02',
        'verified': 'statute',
      }));
      expect(l.title, 'Writ appeal, Division Bench');
      expect(l.period, '30 days from the order');
      expect(l.safe, 'Safe date: 17 Nov 2026');
      expect(l.outer, 'Outer date: 2 Dec 2026 (time for the certified copy excluded)');
      expect(l.status, lisaCalculation);
      expect(l.needsConfirm, isTrue);
      final confirmed = remedyLines(const Remedy(name: 'Review', confirmed: true));
      expect(confirmed.status, 'Confirmed by you');
      expect(confirmed.outer, 'Outer date: add the certified copy dates');
    });

    test('follow-ups fit the result', () {
      expect(offeredFollowups(const MatterOutcome(disposal: Disposal.allowed, result: CaseResult.won)), containsAll([FollowupKind.caveat, FollowupKind.execution, FollowupKind.originals]));
      expect(offeredFollowups(const MatterOutcome(disposal: Disposal.conviction, result: CaseResult.lost)), [FollowupKind.bailAppeal]);
      expect(offeredFollowups(const MatterOutcome(disposal: Disposal.acquittal, result: CaseResult.won)), [FollowupKind.sureties]);
      expect(offeredFollowups(const MatterOutcome(disposal: Disposal.dismissed, result: CaseResult.lost)), isEmpty);
    });

    testWidgets('a lost case lists remedies to confirm; no appeal needs the acknowledgement', (tester) async {
      final rig = TabRig(
        firm: null,
        lists: {
          'deadlines': [_deadline('d9')],
        },
        api: (req) async {
          if (req.url.path == '/api/os/matters/m1/outcome' && req.method == 'GET') {
            // The server's remedies: both dates, joined to their deadline.
            return jsonResponse({
              'remedies': [
                {'rule': 'tshc-wa', 'remedy': 'Writ appeal', 'forum': 'Division Bench', 'days': 30, 'from': 'judgment', 'safe_date': '2026-11-17', 'outer_date': '2026-12-01', 'deadline': 'd9', 'confirmed': false},
              ],
              'followups': [],
            });
          }
          if (req.url.path == '/api/os/matters/m1/client-instruction') {
            final body = jsonDecode(req.body) as Map;
            // "Do not appeal" without an acknowledgement: 428 with the one to show.
            if (body['ack'] == null) return jsonResponse({'error': 'Acknowledge first', 'ack': {'kind': 'no_appeal', 'text': ackText, 'payload': _noAppeal, 'payload_hash': 'h'}}, 428);
            return jsonResponse({'ok': true});
          }
          if (req.url.path == '/api/os/acks') return jsonResponse({'id': 'ack1', 'status': 'given'});
          return jsonResponse({'ok': true});
        },
      );
      rig.matter = {
        ...matterRecord(),
        'outcome': {'disposal': 'dismissed', 'result': 'lost', 'decided_on': '2026-10-18'},
      };
      await pumpTab(tester, rig, const SingleChildScrollView(child: ClosingSection(matterId: 'm1')));
      expect(find.text('Lost'), findsOneWidget);
      expect(find.text('Safe date: 17 Nov 2026'), findsOneWidget);
      expect(find.text('Outer date: 1 Dec 2026 (time for the certified copy excluded)'), findsOneWidget);
      expect(find.text(lisaCalculation), findsOneWidget);
      await reveal(tester, find.byKey(const Key('remedy-confirm-d9')));
      expect(rig.writes.last.path, '/api/os/matters/m1/deadlines/d9');
      expect(rig.writes.last.body, {'action': 'confirm'});
      // Let the toast go.
      await tester.pump(const Duration(seconds: 8));
      await tester.pumpAndSettle();

      await reveal(tester, find.text('Do not appeal'));
      await reveal(tester, find.byKey(const Key('closing-instruction-save')));
      // The acknowledgement sheet: nothing is recorded until the box is ticked.
      expect(find.text(ackText), findsOneWidget);
      expect(tester.widget<FilledButton>(find.byKey(const Key('ack-proceed'))).onPressed, isNull);
      expect(rig.writes.where((w) => w.path.endsWith('/client-instruction') && (w.body as Map)['ack'] != null), isEmpty);
      await tester.ensureVisible(find.byKey(const Key('ack-check')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ack-check')));
      await tester.pump();
      await tester.ensureVisible(find.byKey(const Key('ack-proceed')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ack-proceed')));
      await tester.pumpAndSettle();
      final agreed = rig.writes.where((w) => w.path == '/api/os/acks').last.body as Map;
      expect(agreed['agree'], isTrue);
      expect(agreed['text'], ackText);
      expect(agreed['kind'], 'no_appeal');
      // The payload acknowledged is the server's (its hash is checked when used).
      expect(agreed['payload'], _noAppeal);
      final instr = rig.writes.lastWhere((w) => w.path == '/api/os/matters/m1/client-instruction');
      expect(instr.body, {'decision': 'no_appeal', 'note': '', 'ack': 'ack1'});
    });

    testWidgets('cancelling the acknowledgement records nothing', (tester) async {
      final rig = TabRig(
        api: (req) async => req.url.path.endsWith('/client-instruction')
            ? jsonResponse({'error': 'Acknowledge first', 'ack': {'kind': 'no_appeal', 'text': ackText, 'payload': _noAppeal}}, 428)
            : jsonResponse({'ok': true}),
      );
      rig.matter = {
        ...matterRecord(),
        'outcome': {'disposal': 'dismissed', 'result': 'lost', 'decided_on': '2026-10-18'},
      };
      await pumpTab(tester, rig, const SingleChildScrollView(child: ClosingSection(matterId: 'm1')));
      await reveal(tester, find.text('Do not appeal'));
      await reveal(tester, find.byKey(const Key('closing-instruction-save')));
      await tester.ensureVisible(find.byKey(const Key('ack-cancel')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ack-cancel')));
      await tester.pumpAndSettle();
      expect(rig.writes.where((w) => w.path == '/api/os/acks'), isEmpty);
      expect(rig.writes.where((w) => w.path.endsWith('/client-instruction')).map((w) => (w.body as Map)['ack']), [null]);
    });
  });

  group('journey tab', () {
    testWidgets('next date on top; a suggestion is confirmed', (tester) async {
      final rig = TabRig(
        lists: {
          'matter_events': [
            {'id': 'e1', 'matter': 'm1', 'date': '2026-10-24 12:00:00.000Z', 'kind': 'hearing_listed', 'status': 'confirmed', 'title': 'Listed', 'data': {'court_hall': '21', 'item_no': '14'}},
            {'id': 'e2', 'matter': 'm1', 'date': '2026-10-17 12:00:00.000Z', 'kind': 'adjourned_suggested', 'status': 'suggested', 'title': "Not in today's final list: possibly adjourned. Confirm?", 'source': 'causelist'},
            {'id': 'e3', 'matter': 'm1', 'date': '2026-09-01 12:00:00.000Z', 'kind': 'opened', 'status': 'confirmed', 'title': 'Opened from the intake'},
          ],
        },
      );
      await pumpTab(tester, rig, const JourneyTab(matterId: 'm1'));
      expect(find.text('Next: 24 Oct, Court Hall 21, item 14'), findsOneWidget);
      expect(find.text('1 suggestion to check'), findsOneWidget);
      expect(find.text('Opened from the intake'), findsOneWidget);
      await reveal(tester, find.byKey(const Key('journey-confirm-e2')));
      expect(rig.writes.single.path, '/api/os/matters/m1/events/e2');
      expect(rig.writes.single.body, {'action': 'confirm'});
    });

    testWidgets('no next date says so and offers to add it', (tester) async {
      final rig = TabRig();
      await pumpTab(tester, rig, const JourneyTab(matterId: 'm1'));
      expect(find.text('No next date. Add it'), findsOneWidget);
      await tester.tap(find.byKey(const Key('journey-add-next')));
      await tester.pumpAndSettle();
      expect(find.text('Add to the journey'), findsOneWidget);
    });
  });

  group('identity page', () {
    testWidgets('suggested spellings, a number in any format, a court, saved together', (tester) async {
      final rig = TabRig(
        records: {
          'users/u1': {'id': 'u1', 'collectionName': 'users', 'name': 'Hemanth Kumar T', 'causelist_names': <String>[], 'advocate_ids': null},
        },
      );
      await pumpTab(tester, rig, const IdentityPage());
      expect(find.byKey(const Key('identity-suggest-T.H. Kumar')), findsOneWidget);
      await reveal(tester, find.byKey(const Key('identity-suggest-T. Hemanth Kumar')));
      expect(find.byKey(const Key('identity-name-T. Hemanth Kumar'), skipOffstage: false), findsOneWidget);
      await tester.enterText(find.byKey(const Key('identity-id-value')), 'ts 1234 2015');
      await reveal(tester, find.byKey(const Key('identity-id-add')));
      await reveal(tester, find.byKey(const Key('identity-court-add')));
      await tester.tap(find.byKey(const Key('court-pick-TSHC')));
      await tester.pumpAndSettle();
      await reveal(tester, find.byKey(const Key('identity-save')));
      final w = rig.writes.single;
      expect(w.path, '/api/os/profile/identity');
      expect(w.body, {
        'names': ['T. Hemanth Kumar'],
        'advocate_ids': [
          {'kind': 'enrolment', 'value': 'ts 1234 2015'},
        ],
        'courts': [
          {'code': 'TSHC', 'name': 'Telangana High Court', 'primary': true},
        ],
        'portal_mobile': '',
      });
    });
  });

  group('hearing update', () {
    testWidgets('needs an outcome; sends outcomes, next date and the note', (tester) async {
      http.Request? sent;
      final rig = TabRig(
        api: (req) async {
          if (req.url.path.endsWith('/hearing-update')) sent = req;
          return jsonResponse({'ok': true});
        },
      );
      var saved = 0;
      final hearing = Deadline.fromRecord(RecordModel.fromJson(_deadline('h1', origin: 'causelist', title: 'Hearing', due: '2026-10-18')..['kind'] = 'hearing'));
      await pumpTab(
        tester,
        rig,
        HearingUpdateForm(matterId: 'm1', hearing: hearing, today: const CalendarDay(2026, 10, 18), onSaved: (_) => saved++),
      );
      await deep(tester, find.byKey(const Key('hu-save')));
      expect(find.text('Pick what happened.'), findsOneWidget);
      expect(sent, isNull);
      await deep(tester, find.byKey(const Key('hu-outcome-adjourned')), up: true);
      await deep(tester, find.byKey(const Key('hu-not-given')));
      await deep(tester, find.byKey(const Key('hu-save')));
      await settleIo(tester, until: () => sent != null);
      expect(sent, isNotNull);
      final body = sent!.body;
      expect(sent!.url.path, '/api/os/matters/m1/hearing-update');
      expect(body, contains('name="hearing"'));
      expect(body, contains('h1'));
      expect(body, contains('name="held_on"'));
      expect(body, contains('2026-10-18'));
      expect(RegExp('name="outcomes"').allMatches(body).length, 1);
      expect(body, contains('adjourned'));
      expect(body.contains('name="next_date"'), isFalse);
      expect(saved, 1);
      await tester.pump(const Duration(seconds: 2));
    });
  });

  group('note editor', () {
    testWidgets('pictures go inline and the Markdown references them; paste works', (tester) async {
      final draft = NoteDraft(markdown: '# Today\n\nThe bench was busy.');
      addTearDown(draft.dispose);
      final png = pngBytes(8, 8);
      final rig = TabRig(extra: [clipboardImageProvider.overrideWithValue(() async => png)]);
      await pumpTab(tester, rig, SingleChildScrollView(child: NoteEditor(draft: draft, dictation: false)));
      expect(draft.editor.document.toPlainText(), contains('The bench was busy.'));
      draft.attach(UploadFile(name: 'board photo.png', bytes: png));
      await tester.pumpAndSettle();
      expect(find.byType(Image), findsOneWidget);
      expect(draft.markdown, contains('![](attachment:board_photo.png)'));
      expect(draft.newFiles.single.name, 'board_photo.png');

      await tester.tap(find.byKey(const Key('note-tool-attach')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Paste a picture'));
      await tester.pumpAndSettle();
      expect(find.byType(Image), findsNWidgets(2));
      expect(draft.newFiles, hasLength(2));
      expect(draft.markdown, contains('# Today'));
      expect(draft.markdown, contains('The bench was busy.'));
      await tester.pump(const Duration(seconds: 2));
    });

    testWidgets('bold from the toolbar comes out as Markdown', (tester) async {
      final draft = NoteDraft(markdown: 'Heard');
      addTearDown(draft.dispose);
      final rig = TabRig();
      await pumpTab(tester, rig, SingleChildScrollView(child: NoteEditor(draft: draft, dictation: false)));
      draft.editor.updateSelection(const TextSelection(baseOffset: 0, extentOffset: 5));
      await tester.tap(find.byKey(const Key('note-tool-bold')));
      await tester.pump();
      expect(draft.markdown, '**Heard**');
      await tester.tap(find.byKey(const Key('note-tool-cl')));
      await tester.pump();
      expect(draft.markdown, '- [ ] **Heard**');
      // The editor's undo history settles on a timer.
      await tester.pump(const Duration(seconds: 2));
    });
  });

  group('cause-list confirmation', () {
    Map<String, dynamic> item(String id, String printed, {Map<String, String> state = const {}}) => {
      'id': id,
      'collectionName': 'causelist_items',
      'date': '2026-10-19',
      'court_code': 'TSHC',
      'court_hall': '21',
      'item_no': '14',
      'case_number': 'WP/1234/2026',
      'petitioner': 'Ravi Kumar',
      'respondent': 'State of Telangana',
      'suggest': [
        {'user': 'u1', 'printed': printed, 'score': 0.82},
      ],
      'confirm_state': state,
    };

    testWidgets('is this you: once each, never a rejected name; then is this your case', (tester) async {
      final rig = TabRig(
        firm: {...firmJson(), 'region': 'IN'},
        records: {
          'users/u1': {'id': 'u1', 'collectionName': 'users', 'name': 'Hemanth Kumar T', 'causelist_rejected': ['K. RAMANA']},
        },
        lists: {
          'causelist_items': [item('c1', 'T. HEMANTH KUMAR'), item('c2', 'K. RAMANA'), item('c3', 'T.H. KUMAR', state: {'u1': 'me'})],
        },
      );
      await pumpTab(tester, rig, const Column(children: [CauselistConfirmCard(), Expanded(child: CauselistConfirmScreen())]));
      expect(find.text('1 cause-list entry may be yours'), findsOneWidget);
      expect(find.text('T. HEMANTH KUMAR'), findsOneWidget);
      expect(find.text('K. RAMANA'), findsNothing);
      expect(find.text('T.H. KUMAR'), findsNothing);
      expect(find.text('Court hall 21 · Item 14'), findsOneWidget);
      await reveal(tester, find.byKey(const Key('suggestion-yes-c1')));
      expect(rig.writes.single.path, '/api/os/causelist/confirm');
      expect(rig.writes.single.body, {'item': 'c1', 'answer': 'me'});
      expect(find.text('WP/1234/2026 is not on any matter'), findsOneWidget);
      expect(find.text('This is my case'), findsOneWidget);
    });

    testWidgets('not me is saved', (tester) async {
      final rig = TabRig(
        firm: {...firmJson(), 'region': 'IN'},
        lists: {
          'causelist_items': [item('c1', 'T. HEMANTH KUMAR')],
        },
      );
      await pumpTab(tester, rig, const CauselistConfirmScreen());
      await reveal(tester, find.byKey(const Key('suggestion-no-c1')));
      expect(rig.writes.single.body, {'item': 'c1', 'answer': 'not_me'});
      expect(find.text('Nothing to confirm'), findsOneWidget);
    });
  });
}
