import 'dart:convert';

import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/listening/conversation_data.dart';
import 'package:councilgpt_os/features/listening/conversation_screen.dart';
import 'package:councilgpt_os/features/listening/listening_controller.dart';
import 'package:councilgpt_os/features/listening/listening_outbox.dart';
import 'package:councilgpt_os/features/listening/recordings_screen.dart';
import 'package:councilgpt_os/features/listening/stop_sheet.dart';
import 'package:councilgpt_os/features/new_matter/live_recorder.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';

import 'listening_widgets_test.dart' show conversation;
import 'matter_tabs_rig.dart';

/// Lisa listening on this phone, without a microphone: Stop and Discard are recorded.
class _LiveListening extends ListeningController {
  final calls = <String>[];

  @override
  ListeningState build() => const ListeningState(conversationId: 'c1', recorder: RecorderStatus(phase: RecorderPhase.recording, seconds: 42));

  @override
  Future<void> stop() async {
    calls.add('send');
    state = state.copyWith(stopped: StopChoice.send, recorder: const RecorderStatus(seconds: 42));
  }

  @override
  Future<void> discard() async {
    calls.add('discard');
    state = state.copyWith(stopped: StopChoice.discard, recorder: const RecorderStatus(seconds: 42));
  }
}

/// The conversation record, changed by the test as the server would.
class _Record extends Notifier<Map<String, dynamic>> {
  _Record(this.initial);

  final Map<String, dynamic> initial;

  @override
  Map<String, dynamic> build() => initial;

  void set(Map<String, dynamic> next) => state = next;
}

Map<String, dynamic> _lines(int n, {int from = 0}) => {
  'segments': [
    for (var i = from; i < from + n; i++) {'i': i, 'speaker': i.isEven ? 'A' : 'B', 'text': 'Line $i: the client explains what happened at the Revenue office that day.'},
  ],
};

void main() {
  group('Stop', () {
    Future<_LiveListening> pumpLive(WidgetTester tester, TabRig Function(_LiveListening live) make) async {
      final live = _LiveListening();
      final rig = make(live);
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      return live;
    }

    TabRig rigFor(_LiveListening live) => TabRig(
      lists: {
        'conversations': [conversation(status: 'recording')],
      },
      extra: [listeningProvider.overrideWith(() => live)],
    );

    testWidgets('a quiet start: just Listening and the clock, nothing about sending', (tester) async {
      await pumpLive(tester, rigFor);
      expect(find.text('Listening'), findsOneWidget);
      expect(find.byKey(const Key('listening-upload-state')), findsNothing);
      expect(find.textContaining('sending'), findsNothing);
      expect(find.textContaining('Sending'), findsNothing);
    });

    testWidgets('Stop asks: Send to Lisa sends it', (tester) async {
      final live = await pumpLive(tester, rigFor);
      await tester.tap(find.byKey(const Key('listening-stop')));
      await tester.pumpAndSettle();
      expect(find.text('Stop listening?'), findsOneWidget);
      expect(find.text('Send to Lisa'), findsOneWidget);
      expect(find.text('Discard'), findsOneWidget);
      expect(find.text('Keep recording'), findsOneWidget);
      await tester.tap(find.byKey(const Key('stop-send')));
      await tester.pumpAndSettle();
      expect(live.calls, ['send']);
    });

    testWidgets('Keep recording changes nothing', (tester) async {
      final live = await pumpLive(tester, rigFor);
      await tester.tap(find.byKey(const Key('listening-stop')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('stop-keep')));
      await tester.pumpAndSettle();
      expect(live.calls, isEmpty);
      expect(find.text('Stop listening?'), findsNothing);
    });

    testWidgets('Discard asks again, in the exact words; Cancel keeps recording, Discard discards', (tester) async {
      final live = await pumpLive(tester, rigFor);
      await tester.tap(find.byKey(const Key('listening-stop')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('stop-discard')));
      await tester.pumpAndSettle();
      expect(find.text('Discard this recording?'), findsOneWidget);
      expect(find.text('It moves to Recently discarded. You can restore it for 24 hours.'), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(live.calls, isEmpty);

      await tester.tap(find.byKey(const Key('listening-stop')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('stop-discard')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Discard'));
      await tester.pumpAndSettle();
      expect(live.calls, ['discard']);
      expect(discardTitle, 'Discard this recording?');
    });

    testWidgets('after Send, while pieces are still on the phone: keep the app open, N of M pieces sent', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [conversation(status: 'recording')],
        },
        extra: [
          outboxEntryProvider.overrideWith(
            (ref, id) => OutboxEntry(
              conversationId: id,
              userId: 'u1',
              baseUrl: 'https://site.test',
              created: DateTime.utc(2026, 10, 18),
              then: OutboxThen.process,
              ended: true,
              total: 9,
              sent: 7,
              pieces: const [OutboxPiece(seq: 7, path: '/a'), OutboxPiece(seq: 8, path: '/b')],
            ),
          ),
        ],
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('Keep CouncilGPT open until your recording is sent'), findsOneWidget);
      expect(find.text('7 of 9 pieces sent'), findsOneWidget);
      expect(find.text('Sending recording'), findsOneWidget, reason: 'the bar at the top');
    });
  });

  group('the live transcript', () {
    testWidgets('follows new lines; scrolled up, it stays put and New lines takes you down', (tester) async {
      final record = NotifierProvider<_Record, Map<String, dynamic>>(() => _Record({...conversation(status: 'recording'), ..._lines(30)}));
      final rig = TabRig(
        extra: [
          conversationProvider.overrideWith((ref, id) => AsyncData(Conversation.fromRecord(RecordModel.fromJson(ref.watch(record))))),
        ],
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      final list = find.byType(Scrollable).first;
      ScrollPosition position() => tester.state<ScrollableState>(list).position;
      expect(position().pixels, position().maxScrollExtent, reason: 'opens at the newest line');

      final container = ProviderScope.containerOf(tester.element(find.byType(ConversationView)));
      container.read(record.notifier).set({...conversation(status: 'recording'), ..._lines(34)});
      await tester.pumpAndSettle();
      expect(position().pixels, position().maxScrollExtent, reason: 'at the bottom, new lines come into view');
      expect(find.byKey(const Key('new-lines-pill')), findsNothing);

      await tester.drag(list, const Offset(0, 600));
      await tester.pumpAndSettle();
      final reading = position().pixels;
      container.read(record.notifier).set({...conversation(status: 'recording'), ..._lines(38)});
      await tester.pumpAndSettle();
      expect(position().pixels, reading, reason: 'not yanked down while reading');
      expect(find.text('New lines'), findsOneWidget);

      await tester.tap(find.byKey(const Key('new-lines-pill')));
      await tester.pumpAndSettle();
      expect(position().pixels, position().maxScrollExtent);
      expect(find.byKey(const Key('new-lines-pill')), findsNothing);
    });
  });

  group('What did I miss?', () {
    testWidgets('a frosted bar opens the questions; swipe one away, mark one Asked; nothing left says so', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [
            {
              ...conversation(status: 'recording'),
              'suggestions': [
                {'id': 's1', 'question': 'When was the order passed?', 'why': 'Limitation runs from it.', 'state': 'open'},
              ],
            },
          ],
        },
        api: (req) async {
          final body = req.body.isEmpty ? null : jsonDecode(req.body);
          if (req.url.path.endsWith('/suggest') && (body is! Map || body['action'] == null)) {
            return jsonResponse({
              'questions': [
                {'id': 's1', 'question': 'When was the order passed?', 'why': 'Limitation runs from it.'},
                {'id': 's2', 'question': 'Is there an FIR?', 'why': 'It decides the court.'},
              ],
            });
          }
          return jsonResponse({'ok': true});
        },
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.byKey(const Key('miss-bar')), findsOneWidget);
      expect(find.text('What did I miss?'), findsOneWidget);
      await tester.tap(find.byKey(const Key('what-did-i-miss')));
      await tester.pumpAndSettle();
      expect(find.text('Questions you may have missed'), findsOneWidget);
      expect(find.text('When was the order passed?'), findsOneWidget);
      expect(find.text('Is there an FIR?'), findsOneWidget);
      expect(rig.writes.first.path, '/api/os/conversations/c1/suggest');

      await tester.tap(find.byKey(const Key('suggestion-asked-s1')));
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {'action': 'mark', 'id': 's1', 'state': 'asked'});
      expect(find.text('When was the order passed?'), findsNothing);

      await tester.drag(find.text('Is there an FIR?'), const Offset(-500, 0));
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {'action': 'mark', 'id': 's2', 'state': 'dismissed'});
      expect(find.text('Nothing obvious is missing yet.'), findsOneWidget);
    });

    testWidgets('an older server without suggestions: the sheet stays quiet and the bar goes away', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [conversation(status: 'recording')],
        },
        api: (req) async => http.Response(jsonEncode({'error': 'Not found'}), 404, headers: {'content-type': 'application/json'}),
      );
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      await tester.tap(find.byKey(const Key('what-did-i-miss')));
      await tester.pumpAndSettle();
      expect(find.text('Nothing obvious is missing yet.'), findsOneWidget);
      expect(find.textContaining('could not'), findsNothing);
      await tester.tapAt(const Offset(200, 40));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('what-did-i-miss')), findsNothing);
    });
  });

  group('no dead end after Lisa is done', () {
    testWidgets('ready with a strong match: "Lisa is done" on top, Add to the matter and Not now pinned', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(match: {'matter': 'm1', 'score': 0.91})],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('Lisa is done'), findsOneWidget);
      expect(find.text('Review what she found, then add it to Project Helsinki.'), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('conversation-actions')), matching: find.text('Add to Project Helsinki')), findsOneWidget);
      expect(find.byKey(const Key('not-now')), findsOneWidget);
    });

    testWidgets('ready, new matter: Open matter with a value missing goes to that field instead of sending', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [
          conversation(
            match: {'matter': 'm1', 'score': 0.3},
            extraction: {
              'fields': [
                {'field': 'matter_name', 'value': 'Ravi Kumar v. Revenue Department', 'quote': ''},
              ],
            },
          ),
        ],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('Review what she found, then open the matter.'), findsOneWidget);
      await tester.tap(find.byKey(const Key('open-matter')));
      await tester.pumpAndSettle();
      expect(rig.writes, isEmpty);
      final field = tester.widget<TextField>(find.byKey(const Key('field-client_name')));
      expect(field.focusNode!.hasFocus, isTrue, reason: 'the cursor is in the client field');
      await tester.enterText(find.byKey(const Key('field-client_name')), 'Ravi Kumar');
      await tester.tap(find.byKey(const Key('open-matter')));
      await tester.pumpAndSettle();
      expect((rig.writes.single.body as Map)['fields'], containsPair('client_name', 'Ravi Kumar'));
    });

    testWidgets('filed: "Filed to" the matter on top and Open matter pinned; the gaps follow', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [conversation(status: 'filed', matter: 'm1')],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('Filed to Project Helsinki'), findsOneWidget);
      expect(find.byKey(const Key('open-filed-matter')), findsOneWidget);
      expect(find.text('WHAT THE MATTER STILL NEEDS'), findsOneWidget);
    });

    testWidgets('processing: the bar with the stage and time left, and you can leave', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [
          {
            ...conversation(status: 'processing'),
            'updated': '2026-10-18 09:00:00.000Z',
            'progress': {'stage': 'transcribing', 'pct': 20, 'eta_seconds': 130, 'updated': '2026-10-18 09:00:00.000Z'},
          },
        ],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('Transcribing'), findsOneWidget);
      expect(find.textContaining('min left'), findsOneWidget);
      expect(find.text(processingNote), findsOneWidget);
      expect(find.byKey(const Key('conversation-actions')), findsNothing);
    });

    testWidgets('failed: the reason in words and Try again pinned', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [
          {...conversation(status: 'failed'), 'error': 'The audio could not be read.'},
        ],
      });
      await pumpTab(tester, rig, const ConversationView(id: 'c1'));
      expect(find.text('The audio could not be read.'), findsOneWidget);
      await tester.tap(find.byKey(const Key('conversation-try-again')));
      await tester.pumpAndSettle();
      expect(rig.writes.single.path, '/api/os/conversations/c1/process');
    });
  });

  group('Recordings', () {
    Map<String, dynamic> rec(String id, String status, {String created = '2026-10-18 08:00:00.000Z', Map<String, dynamic> extra = const {}}) => {
      ...conversation(status: status),
      'id': id,
      'started_by': 'u1',
      'created': created,
      'audio': [
        {'source': 's', 'seconds': 540},
      ],
      ...extra,
    };

    testWidgets('every recording, with its state; Recently discarded on top when there are any', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [
          rec('r1', 'recording'),
          rec('r2', 'processing'),
          rec('r3', 'ready'),
          rec('r4', 'filed', extra: {'matter': 'm1'}),
          rec('r5', 'failed'),
          rec('r6', 'discarded', extra: {'discarded_at': '2026-10-18 07:00:00.000Z'}),
          {...rec('r7', 'ready'), 'started_by': 'u2'},
        ],
      });
      await pumpTab(tester, rig, const RecordingsScreen());
      for (final s in ['Listening', 'Lisa is working', 'Ready to file', 'Filed', 'Failed']) {
        expect(find.text(s), findsOneWidget, reason: s);
      }
      expect(find.textContaining('Project Helsinki'), findsOneWidget, reason: 'where it was filed, in its line of facts');
      expect(find.byKey(const Key('recording-r6')), findsNothing, reason: 'discarded ones are in their own list');
      expect(find.byKey(const Key('recording-r7')), findsNothing, reason: 'only my own');
      expect(find.text('Recently discarded (1)'), findsOneWidget);
      expect(find.textContaining('9 min'), findsWidgets);
    });

    testWidgets('Recently discarded: when, how long, the first words, Restore, and hours left', (tester) async {
      final rig = TabRig(lists: {
        'conversations': [
          rec('d1', 'discarded', extra: {'discarded_at': '2026-10-18 06:30:00.000Z'}),
          {...rec('d2', 'discarded', extra: {'discarded_at': '2026-10-18 08:30:00.000Z'}), 'segments': <Object>[]},
          rec('d3', 'discarded', extra: {'discarded_at': '2026-10-17 08:00:00.000Z'}),
        ],
      });
      await pumpTab(tester, rig, const DiscardedScreen());
      expect(find.text('Recently discarded'), findsOneWidget);
      expect(find.byKey(const Key('discarded-d1')), findsOneWidget);
      expect(find.text('Restorable for 22 h'), findsOneWidget);
      expect(find.text('Restorable for 24 h'), findsOneWidget);
      expect(find.text('No transcript yet'), findsOneWidget);
      expect(find.text('Tell me what happened with the land.'), findsOneWidget);
      expect(find.byKey(const Key('discarded-d3')), findsNothing, reason: 'past 24 hours it leaves the list');
      await tester.tap(find.byKey(const Key('restore-d1')));
      await tester.pumpAndSettle();
      expect(rig.writes.single.path, '/api/os/conversations/d1');
      expect(rig.writes.single.body, {'action': 'restore'});
      expect(find.text('Recording restored'), findsOneWidget);
      expect(find.byKey(const Key('discarded-d1')), findsNothing);
    });

    testWidgets('a restore the server refuses (past the window) says why', (tester) async {
      final rig = TabRig(
        lists: {
          'conversations': [rec('d1', 'discarded', extra: {'discarded_at': '2026-10-18 06:30:00.000Z'})],
        },
        api: (req) async => jsonResponse({'error': 'This recording was discarded more than 24 hours ago'}, 410),
      );
      await pumpTab(tester, rig, const DiscardedScreen());
      await tester.tap(find.byKey(const Key('restore-d1')));
      await tester.pumpAndSettle();
      expect(find.text('This recording was discarded more than 24 hours ago'), findsOneWidget);
      expect(find.byKey(const Key('discarded-d1')), findsOneWidget);
    });

    testWidgets('nothing discarded: says so', (tester) async {
      await pumpTab(tester, TabRig(), const DiscardedScreen());
      expect(find.byKey(const Key('discarded-empty')), findsOneWidget);
    });
  });
}
