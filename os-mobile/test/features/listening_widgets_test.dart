import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/listening/conversation_screen.dart';
import 'package:councilgpt_os/features/listening/gaps_panel.dart';
import 'package:councilgpt_os/features/listening/listening_bar.dart';
import 'package:councilgpt_os/features/listening/listening_controller.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app/app_rig.dart' show firmJson;
import 'matter_tabs_rig.dart';

Map<String, dynamic> conversation({
  String status = 'ready',
  String mode = 'listening',
  String matter = '',
  Map<String, dynamic>? match,
  List<Map<String, dynamic>> gaps = const [],
  Map<String, dynamic>? extraction,
  String? updated,
}) => {
  'id': 'c1',
  'updated': ?updated,
  'collectionName': 'conversations',
  'mode': mode,
  'status': status,
  'matter': matter,
  'segments': [
    {'i': 0, 'speaker': 'A', 'role': 'advocate', 'text': 'Tell me what happened with the land.'},
    {'i': 1, 'speaker': 'B', 'role': 'client', 'text': 'Sir, the Revenue Department cancelled my patta on 12 September.'},
  ],
  'speakers': [
    {'label': 'A', 'role': 'advocate', 'confidence': 0.9},
    {'label': 'B', 'role': 'client', 'name': 'Ravi', 'confidence': 0.8, 'name_confidence': 0.9},
  ],
  'summary': 'Ravi Kumar wants to challenge the cancellation of his patta.',
  'extraction':
      extraction ??
      {
        'fields': [
          {'field': 'client_name', 'value': 'Ravi Kumar', 'quote': 'my name is Ravi Kumar'},
          {'field': 'matter_name', 'value': 'Ravi Kumar v. Revenue Department', 'quote': ''},
          {'field': 'objective', 'value': 'Set aside the cancellation order', 'quote': 'I want the order cancelled'},
        ],
        'court': 'Telangana High Court',
        'case_type': 'Writ petition',
        'case_numbers': ['W.P.No.1234 of 2026'],
        'client_phone': '98480 22338',
      },
  'match': match,
  'gaps': gaps,
};

const _gaps = [
  {'id': 'g1', 'field': 'order_date', 'question': 'When was the order passed?', 'why': 'Limitation runs from it.', 'answered': false},
  {'id': 'g2', 'field': 'fir', 'question': 'What is the FIR number?', 'answered': true, 'answer': 'FIR 123/2026', 'quote': 'one two three', 'source': 'client_call'},
];

Map<String, dynamic> get _indiaFirm => {...firmJson(), 'region': 'IN'};

void main() {
  group('the conversation', () {
    testWidgets('a strong match offers Add and files the conversation to that matter', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [conversation(match: {'matter': 'm1', 'score': 0.91, 'reasons': ['Same client']})],
        },
        api: (req) async => jsonResponse({'matter': 'm1'}),
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.textContaining('This sounds like'), findsOneWidget);
      expect(find.textContaining('Project Helsinki'), findsWidgets);
      await reveal(tester, find.byKey(const Key('match-add')));
      expect(rig.writes.single.path, '/api/os/conversations/c1');
      expect(rig.writes.single.body, {'action': 'file', 'target': 'existing', 'matter': 'm1'});
      expect(find.byKey(const Key('filed-card')), findsOneWidget);
    });

    testWidgets('Not this matter opens the pre-filled new matter, quotes shown; Open matter sends flat fields', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [conversation(match: {'matter': 'm1', 'score': 0.85})],
        },
        api: (req) async => jsonResponse({'matter': 'm9'}),
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await reveal(tester, find.byKey(const Key('match-not-this')));
      expect(find.byKey(const Key('new-matter-form')), findsOneWidget);
      expect(find.text('“my name is Ravi Kumar”'), findsOneWidget);
      expect(find.text('“Telangana High Court”'), findsOneWidget);
      // The matter number is always offered and optional: left empty, the server numbers it.
      expect(find.byKey(const Key('field-matter_number')), findsOneWidget);
      expect(find.text(matterNumberHint), findsOneWidget);
      // The lawyer changes a value before opening.
      await tester.enterText(find.byKey(const Key('field-matter_name')), 'Ravi Kumar v. State');
      await reveal(tester, find.byKey(const Key('new-language-te')));
      await reveal(tester, find.byKey(const Key('open-matter')));
      final body = rig.writes.single.body as Map;
      expect(body['action'], 'file');
      expect(body['target'], 'new');
      expect(body['fields'], {
        'client_name': 'Ravi Kumar',
        'matter_name': 'Ravi Kumar v. State',
        'objective': 'Set aside the cancellation order',
        'matter_type': 'Writ petition',
        'case_numbers': ['WP/1234/2026'],
        'client_phone': '+919848022338',
        'court_code': 'TSHC',
        'client_language': 'te',
      });
    });

    testWidgets('a matter number typed on the form is sent', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [conversation(match: {'matter': 'm1', 'score': 0.5})],
        },
        api: (req) async => jsonResponse({'matter': 'm9'}),
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await tester.enterText(find.byKey(const Key('field-matter_number')), 'IN-26-0007');
      await tester.pumpAndSettle();
      await reveal(tester, find.byKey(const Key('open-matter')));
      expect(((rig.writes.single.body as Map)['fields'] as Map)['matter_number'], 'IN-26-0007');
    });

    testWidgets('no strong match: the new-matter form is the offer', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(match: {'matter': 'm1', 'score': 0.5})],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.textContaining('This sounds like'), findsNothing);
      expect(find.byKey(const Key('new-matter-form')), findsOneWidget);
    });

    testWidgets('not sure: the near matters (name and number from the server) are offered, one tap files to one', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [
            conversation(
              extraction: {
                'client_name': 'Ravi Kumar',
                'matter_name': 'Ravi Kumar v. Revenue Department',
                'candidates': [
                  {'matter': 'm7', 'score': 0.84, 'reasons': ['Same client', 'Same court'], 'name': 'Ravi Kumar v. State', 'number': 'WP/1234/2026'},
                  {'matter': 'm8', 'score': 0.81, 'reasons': ['Same client'], 'name': 'Ravi Kumar (land)', 'number': ''},
                ],
              },
            ),
          ],
        },
        api: (req) async => jsonResponse({'matter': 'm7'}),
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('IT COULD BE ONE OF THESE'), findsOneWidget);
      expect(find.text('Ravi Kumar v. State, WP/1234/2026'), findsOneWidget);
      expect(find.text('Ravi Kumar (land)'), findsOneWidget);
      // The new matter is still there, pre-filled from the server's names.
      expect(find.byKey(const Key('new-matter-form')), findsOneWidget);
      await reveal(tester, find.byKey(const Key('candidate-add-m7')));
      expect(rig.writes.single.body, {'action': 'file', 'target': 'existing', 'matter': 'm7'});
      expect(find.byKey(const Key('filed-card')), findsOneWidget);
    });

    testWidgets('started inside a matter: that matter is the offer', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [conversation(matter: 'm1')],
        },
        api: (req) async => jsonResponse({'matter': 'm1'}),
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.textContaining('Add this conversation to'), findsOneWidget);
      expect(find.textContaining('This sounds like'), findsNothing);
      await reveal(tester, find.byKey(const Key('match-add')));
      expect(rig.writes.single.body, {'action': 'file', 'target': 'existing', 'matter': 'm1'});
    });

    testWidgets('the server\'s extras fill the new matter: names, court code, CNR, language', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [
            conversation(
              extraction: {
                'fields': [],
                'client_name': 'Lakshmi',
                'matter_name': 'Lakshmi v. State',
                'court': 'the AP High Court at Amaravati',
                'court_code': 'APHC',
                'cnr': 'APHC010012342026',
                'client_language': 'hi',
              },
            ),
          ],
        },
        api: (req) async => jsonResponse({'matter': 'm9'}),
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await reveal(tester, find.byKey(const Key('open-matter')));
      expect((rig.writes.single.body as Map)['fields'], {
        'client_name': 'Lakshmi',
        'matter_name': 'Lakshmi v. State',
        'cnr': 'APHC010012342026',
        'court_code': 'APHC',
        'client_language': 'hi',
      });
    });

    testWidgets('discarded: says so, offers nothing to file, and can be restored within 24 hours', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [
          {...conversation(status: 'discarded'), 'discarded_at': '2026-10-18 06:30:00.000Z', 'prev_status': 'ready'},
        ],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.textContaining('Discarded.'), findsOneWidget);
      expect(find.byKey(const Key('new-matter-form')), findsNothing);
      expect(find.byKey(const Key('match-add')), findsNothing);
      expect(find.byKey(const Key('what-did-i-miss')), findsNothing);
      expect(find.text('Restorable for 22 h'), findsOneWidget);
      await tester.tap(find.byKey(const Key('conversation-restore')));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {'action': 'restore'});
      expect(find.text('Recording restored'), findsOneWidget);
    });

    testWidgets('discarded more than 24 hours ago: no Restore here', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [
          {...conversation(status: 'discarded'), 'discarded_at': '2026-10-17 08:59:00.000Z'},
        ],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.byKey(const Key('conversation-restore')), findsNothing);
    });

    testWidgets('a call-memory record (no mode) is not shown', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(mode: '')],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('Ravi Kumar wants to challenge the cancellation of his patta.'), findsNothing);
      expect(find.textContaining('not on a matter you are on'), findsOneWidget);
    });

    testWidgets('speakers show in their colours with name and role; Swap trades the roles in one tap', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation()],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await tester.scrollUntilVisible(find.byKey(const Key('swap-roles')), 300, scrollable: find.byType(Scrollable).first);
      final a = find.byKey(const Key('voice-A'));
      final b = find.byKey(const Key('voice-B'));
      expect(find.descendant(of: a, matching: find.text('Speaker A')), findsOneWidget);
      expect(find.descendant(of: a, matching: find.text('Advocate')), findsOneWidget);
      expect(find.descendant(of: b, matching: find.text('Ravi')), findsOneWidget, reason: 'Lisa is sure of the name');
      expect(find.descendant(of: b, matching: find.text('Client')), findsOneWidget);
      await reveal(tester, find.byKey(const Key('swap-roles')));
      expect(rig.writes.map((w) => w.body), [
        {'action': 'relabel', 'speaker': 'A', 'role': 'client'},
        {'action': 'relabel', 'speaker': 'B', 'role': 'advocate'},
      ]);
      expect(find.descendant(of: b, matching: find.text('Advocate')), findsOneWidget);
    });

    testWidgets('a tap on a voice opens who it is: one tap on a role saves it', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation()],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await tester.scrollUntilVisible(find.byKey(const Key('voice-B')), 300, scrollable: find.byType(Scrollable).first);
      await reveal(tester, find.byKey(const Key('voice-B')));
      expect(find.text('Who is Speaker B?'), findsOneWidget);
      await tester.tap(find.byKey(const Key('speaker-role-other')));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {'action': 'relabel', 'speaker': 'B', 'role': 'other'});
      expect(find.descendant(of: find.byKey(const Key('voice-B')), matching: find.text('Other')), findsOneWidget);
    });

    testWidgets('a typed name is saved and shown on the badge', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation()],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await tester.scrollUntilVisible(find.byKey(const Key('voice-A')), 300, scrollable: find.byType(Scrollable).first);
      await reveal(tester, find.byKey(const Key('voice-A')));
      await tester.enterText(find.byKey(const Key('speaker-name')), 'Hemanth');
      await tester.pump();
      await tester.tap(find.byKey(const Key('speaker-save')));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {'action': 'relabel', 'speaker': 'A', 'name': 'Hemanth'});
      expect(find.descendant(of: find.byKey(const Key('voice-A')), matching: find.text('Hemanth')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('voice-A')), matching: find.text('Advocate')), findsOneWidget);
    });

    testWidgets('while recording elsewhere: the consent line, exactly, and it closes', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(status: 'recording')],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text("Remember to take your client's consent before recording."), findsOneWidget);
      expect(consentReminder, "Remember to take your client's consent before recording.");
      expect(find.text('What Lisa hears'.toUpperCase()), findsOneWidget);
      await tester.tap(find.byKey(const Key('consent-dismiss')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('consent-banner')), findsNothing);
      expect(find.text('Tell me what happened with the land.'), findsOneWidget, reason: 'never blocks the transcript');
    });
  });

  group('a conversation that looks stuck', () {
    String ago(Duration d) => DateTime.now().toUtc().subtract(d).toIso8601String().replaceFirst('T', ' ');

    testWidgets('recording with no new audio for 3 minutes (on another phone): Stop and process', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(status: 'recording', updated: ago(const Duration(minutes: 4)))],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('No new audio has reached Lisa for a few minutes'), findsOneWidget);
      await reveal(tester, find.byKey(const Key('stop-and-process')));
      expect(rig.writes.single.path, '/api/os/conversations/c1/process');
    });

    testWidgets('processing for more than 10 minutes offers it too; a fresh one does not', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(status: 'processing', updated: ago(const Duration(minutes: 12)))],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.byKey(const Key('stop-and-process')), findsOneWidget);
      final now = DateTime.now();
      expect(stuckState(Conversation(status: ConversationStatus.processing, updated: now.subtract(const Duration(minutes: 2))), now), isNull);
      expect(stuckState(Conversation(status: ConversationStatus.recording, updated: now.subtract(const Duration(minutes: 4))), now), Stuck.recordingStalled);
      expect(stuckState(Conversation(status: ConversationStatus.ready, updated: now.subtract(const Duration(days: 4))), now), isNull);
    });
  });

  group('gaps and Call client', () {
    testWidgets('filed: plain questions with why; Call client asks for the phone first, saves it on the client, then calls', (tester) async {
      final rig = TabRig(
        firm: _indiaFirm,
        lists: {
          'conversations': [conversation(status: 'filed', matter: 'm1', gaps: _gaps)],
          'clients': [
            {'id': 'cl1', 'collectionName': 'clients', 'name': 'Ravi Kumar', 'phone': '', 'language': ''},
          ],
        },
        api: (req) async => jsonResponse(req.url.path == '/api/os/client-calls' ? {'id': 'k1'} : {'ok': true}),
      );
      rig.matter = {...matterRecord(), 'client': 'cl1'};
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('When was the order passed?'), findsOneWidget);
      expect(find.text('Limitation runs from it.'), findsOneWidget);
      expect(find.text('FIR 123/2026'), findsOneWidget, reason: 'answered gaps show the answer');
      expect(find.text('From the call with the client'), findsOneWidget);
      await reveal(tester, find.byKey(const Key('call-client')));
      // No phone yet: the sheet, offering what the client said in the conversation.
      expect(find.byKey(const Key('client-phone')), findsOneWidget);
      expect(tester.widget<TextField>(find.byKey(const Key('client-phone'))).controller!.text, '98480 22338');
      await tester.tap(find.byKey(const Key('language-te')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('client-phone-save')));
      await tester.pumpAndSettle();
      expect(rig.writes.map((w) => '${w.method} ${w.path}'), ['PATCH /api/os/clients/cl1', 'POST /api/os/client-calls']);
      expect(rig.writes.first.body, {'phone': '+919848022338', 'language': 'te'});
      expect(rig.writes.last.body, {'matter': 'm1', 'gaps': ['g1'], 'conversation': 'c1', 'client': 'cl1', 'phone': '+919848022338', 'language': 'te', 'notify': 'push'});
    });

    testWidgets('a client with a phone is called at once; Call me with the result asks for a call back', (tester) async {
      final rig = TabRig(
        firm: _indiaFirm,
        lists: {
          'clients': [
            {'id': 'cl1', 'collectionName': 'clients', 'name': 'Ravi Kumar', 'phone': '+919848022338', 'language': 'hi'},
          ],
        },
        api: (req) async => jsonResponse({'id': 'k1'}),
      );
      rig.matter = {...matterRecord(), 'client': 'cl1'};
      await pumpTab(
        tester,
        rig,
        const SingleChildScrollView(
          child: GapsPanel(
            conversationId: 'c1',
            matterId: 'm1',
            gaps: [ConversationGap(id: 'g1', question: 'When was the order passed?', why: 'Limitation runs from it.')],
          ),
        ),
      );
      expect(find.textContaining('+91 98480 22338 in Hindi'), findsOneWidget);
      await reveal(tester, find.byKey(const Key('call-me')));
      await reveal(tester, find.byKey(const Key('call-client')));
      expect(rig.writes.single.path, '/api/os/client-calls');
      expect((rig.writes.single.body as Map)['notify'], 'call');
      expect((rig.writes.single.body as Map)['gaps'], ['g1']);
      // The gaps are this conversation's: the server resolves the ids there.
      expect((rig.writes.single.body as Map)['conversation'], 'c1');
    });

    testWidgets('off the India site there is no Call client (client calls are India only)', (tester) async {
      final rig = TabRig(
        lists: {
          'clients': [
            {'id': 'cl1', 'collectionName': 'clients', 'name': 'Ravi Kumar', 'phone': '+919848022338', 'language': 'hi'},
          ],
        },
      );
      rig.matter = {...matterRecord(), 'client': 'cl1'};
      await pumpTab(
        tester,
        rig,
        const SingleChildScrollView(
          child: GapsPanel(conversationId: 'c1', matterId: 'm1', gaps: [ConversationGap(id: 'g1', question: 'When was the order passed?')]),
        ),
      );
      expect(find.text('When was the order passed?'), findsOneWidget);
      expect(find.byKey(const Key('call-client')), findsNothing);
    });

    testWidgets('the advocate answers a gap by typing (or dictating)', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(status: 'filed', matter: 'm1', gaps: _gaps)],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await reveal(tester, find.byKey(const Key('gap-answer-g1')));
      await tester.enterText(find.byKey(const Key('gap-answer-field')), '12 September 2026');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('gap-answer-save')));
      await tester.pumpAndSettle();
      expect(rig.writes.single.path, '/api/os/conversations/c1');
      expect(rig.writes.single.body, {'action': 'answer', 'gap': 'g1', 'answer': '12 September 2026'});
    });
  });

  group('the matter overview (India)', () {
    testWidgets('client calls show their state, with cancel and call again', (tester) async {
      final rig = TabRig(
        firm: _indiaFirm,
        lists: {
          'clients': [
            {'id': 'cl1', 'collectionName': 'clients', 'name': 'Ravi Kumar', 'phone': '+919848022338', 'language': 'te'},
          ],
          'client_calls': [
            {'id': 'k2', 'collectionName': 'client_calls', 'matter': 'm1', 'status': 'calling', 'created': '2026-10-18 08:00:00.000Z'},
            {
              'id': 'k1',
              'collectionName': 'client_calls',
              'matter': 'm1',
              'status': 'no_answer',
              'attempts': 3,
              'summary': 'Lisa could not reach Ravi after three tries.',
              'created': '2026-10-17 08:00:00.000Z',
            },
          ],
        },
      );
      rig.matter = {...matterRecord(), 'client': 'cl1'};
      await pumpTab(tester, rig, const SingleChildScrollView(child: ClientCallsSection(matterId: 'm1')));
      expect(find.text('Ravi Kumar'), findsOneWidget);
      expect(find.text('+91 98480 22338 · Telugu'), findsOneWidget);
      expect(find.text('Calling now'), findsOneWidget);
      expect(find.text('No answer'), findsOneWidget);
      expect(find.text('3 tries'), findsOneWidget);
      await reveal(tester, find.text('Cancel the call'));
      expect(rig.writes.single.path, '/api/os/client-calls/k2');
      expect(rig.writes.single.body, {'action': 'cancel'});
      await reveal(tester, find.text('Call again'));
      expect(rig.writes.last.body, {'action': 'retry'});
    });
  });

  group('looks', () {
    for (final dark in [false, true]) {
      for (final scale in [1.0, 2.0]) {
        testWidgets('conversation (ready and filed) and the listen button: ${dark ? 'dark' : 'light'}, text x$scale, nothing overflows', (tester) async {
          for (final c in [
            conversation(match: {'matter': 'm1', 'score': 0.9, 'reasons': ['Same client', 'Same case number']}),
            conversation(),
            conversation(
              extraction: {
                'client_name': 'Ravi Kumar',
                'candidates': [
                  {'matter': 'm7', 'score': 0.84, 'reasons': ['Same client', 'Same court'], 'name': 'Ravi Kumar v. State of Telangana and others', 'number': 'WP/1234/2026'},
                ],
              },
            ),
            conversation(status: 'discarded'),
            conversation(status: 'filed', matter: 'm1', gaps: _gaps),
            conversation(status: 'recording'),
          ]) {
            final rig = TabRig(lists: {
              'conversations': [c],
            });
            await pumpTab(tester, rig, const ConversationView(id: 'c1'), dark: dark, textScale: scale);
            expect(tester.takeException(), isNull);
          }
          await pumpTab(tester, TabRig(), const SingleChildScrollView(child: Column(children: [ListenButton(), ConsentBanner()])), dark: dark, textScale: scale);
          expect(tester.takeException(), isNull);
          expect(find.text('Listen'), findsOneWidget);
        });
      }
    }
  });
}
