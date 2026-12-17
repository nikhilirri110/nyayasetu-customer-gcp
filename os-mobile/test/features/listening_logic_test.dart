import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/listening/auto_scroll.dart';
import 'package:councilgpt_os/features/listening/conversation_data.dart';
import 'package:councilgpt_os/features/listening/listening_outbox.dart';
import 'package:councilgpt_os/features/listening/listening_progress.dart';
import 'package:councilgpt_os/features/listening/suggestions_sheet.dart';
import 'package:councilgpt_os/features/today/today_data.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

ScrollMetrics _at(double pixels, {double max = 1000}) =>
    FixedScrollMetrics(minScrollExtent: 0, maxScrollExtent: max, pixels: pixels, viewportDimension: 600, axisDirection: AxisDirection.down, devicePixelRatio: 3);

OutboxEntry _entry({OutboxThen then = OutboxThen.process, int total = 4, int sent = 1, int queued = 3, bool ended = true}) => OutboxEntry(
  conversationId: 'c1',
  userId: 'u1',
  baseUrl: 'https://site.test',
  created: DateTime.utc(2026, 10, 19),
  then: then,
  ended: ended,
  total: total,
  sent: sent,
  pieces: [for (var i = 0; i < queued; i++) OutboxPiece(seq: sent + i, path: '/p$i')],
);

void main() {
  final now = DateTime.utc(2026, 10, 19, 12);

  group('restore window', () {
    test('24 hours, the same number as the server', () {
      expect(restoreWindow, const Duration(milliseconds: 24 * 60 * 60 * 1000));
    });

    test('counts down in whole hours, rounded up, and ends at 24 hours', () {
      expect(restorableLabel(restorableFor(now.subtract(const Duration(minutes: 1)), now)!), 'Restorable for 24 h');
      expect(restorableLabel(restorableFor(now.subtract(const Duration(hours: 2, minutes: 30)), now)!), 'Restorable for 22 h');
      expect(restorableLabel(restorableFor(now.subtract(const Duration(hours: 23, minutes: 59)), now)!), 'Restorable for 1 h');
      expect(restorableFor(now.subtract(const Duration(hours: 24)), now), isNull);
      expect(restorableFor(now.subtract(const Duration(days: 3)), now), isNull);
      expect(restorableFor(null, now), isNull);
    });

    test('the list query is mine, discarded, in the window (rounded down to the hour so it stays put)', () {
      final q = discardedConversationsQuery('u1', DateTime.utc(2026, 10, 19, 12, 41));
      expect(q.filter, 'mode != "" && status = "discarded" && discarded_at >= "2026-10-18 12:00:00.000Z" && started_by = "u1"');
      expect(discardedConversationsQuery('u1', DateTime.utc(2026, 10, 19, 12, 59)), q);
    });
  });

  group('progress bar', () {
    test('after Send, while pieces are still on the phone: Sending recording, the first tenth of the bar', () {
      final v = progressView(const Conversation(status: ConversationStatus.recording), _entry(), now)!;
      expect(v.label, 'Sending recording');
      expect(v.fraction, closeTo(0.025, 1e-9));
    });

    test("the server's stage, its share and the time left, counting down from when it was written", () {
      final c = Conversation(
        status: ConversationStatus.processing,
        progress: ConversationProgress(stage: ProgressStage.understanding, pct: 40, etaSeconds: 150, updated: now.subtract(const Duration(seconds: 30))),
      );
      expect(progressView(c, null, now), const ProgressView(label: 'Understanding the conversation', fraction: 0.4, eta: 'About 2 min left'));
    });

    test('every stage in words', () {
      expect([for (final s in ProgressStage.values) s.label], [
        'Sending recording',
        'Transcribing',
        'Understanding the conversation',
        'Checking your matters',
        'Finding what is missing',
        '',
        '',
        '',
      ]);
    });

    test('an older server with no progress: Lisa is reading, no figure', () {
      final v = progressView(const Conversation(status: ConversationStatus.processing), null, now)!;
      expect(v.fraction, isNull);
      expect(v.eta, '');
    });

    test('nothing while listening, or once Lisa is done', () {
      expect(progressView(const Conversation(status: ConversationStatus.recording), null, now), isNull);
      expect(progressView(const Conversation(status: ConversationStatus.ready), null, now), isNull);
      // Recording on this phone, not yet stopped: no bar.
      expect(progressView(const Conversation(status: ConversationStatus.recording), _entry(then: OutboxThen.none, ended: false), now), isNull);
    });

    test('time left in words', () {
      expect(etaLabel(null), '');
      expect(etaLabel(0), '');
      expect(etaLabel(45), 'Less than a minute left');
      expect(etaLabel(120), 'About 2 min left');
      expect(etaLabel(200), 'About 3 min left');
    });

    test('the record reads progress, and an unknown stage is no progress', () {
      final r = RecordModel.fromJson({
        'id': 'c1',
        'progress': {'stage': 'matching', 'pct': 65, 'eta_seconds': 30, 'updated': '2026-10-19 12:00:00.000Z'},
      });
      final p = Conversation.fromRecord(r).progress!;
      expect(p.stage, ProgressStage.matching);
      expect(p.pct, 65);
      expect(p.secondsLeft(DateTime.utc(2026, 10, 19, 12, 0, 10)), 20);
      expect(Conversation.fromRecord(RecordModel.fromJson({'id': 'c1', 'progress': {'stage': 'weird'}})).progress, isNull);
    });
  });

  group('quiet listening', () {
    test('just "Listening": nothing about sending while one piece at a time goes up', () {
      expect(uploadStateLine(queued: 0, offline: false), isNull);
      expect(uploadStateLine(queued: 1, offline: false), isNull);
    });

    test('pieces piling up, or no network, are said', () {
      expect(uploadStateLine(queued: 3, offline: false), '3 pieces waiting to send');
      expect(uploadStateLine(queued: 0, offline: true), startsWith('Offline.'));
    });

    test('N of M pieces sent', () {
      expect(piecesSentLabel(_entry(total: 9, sent: 7, queued: 2)), '7 of 9 pieces sent');
    });
  });

  group('outbox entries', () {
    test('round-trip through JSON, with the choice and the pieces', () {
      final e = _entry(then: OutboxThen.discard);
      final back = OutboxEntry.fromJson(e.toJson().map((k, v) => MapEntry(k, v is List ? [for (final p in v) (p as Map).cast<String, dynamic>()] : v)));
      expect(back.then, OutboxThen.discard);
      expect(back.pieces.map((p) => p.seq), [1, 2, 3]);
      expect(back.total, 4);
      expect(back.sent, 1);
      expect(back.ended, isTrue);
    });

    test('busy while a piece or the final call is left', () {
      expect(_entry().busy, isTrue);
      expect(_entry(queued: 0).busy, isTrue, reason: 'the process call is still to come');
      expect(_entry(queued: 0, then: OutboxThen.none).busy, isFalse);
    });
  });

  group('New lines', () {
    test('at the bottom, new lines scroll into view', () {
      final t = NewLinesTracker();
      expect(t.onNewLines(), isTrue);
      expect(t.showPill, isFalse);
    });

    test('scrolled up to read: nothing moves and the pill shows', () {
      final t = NewLinesTracker();
      t.onScroll(_at(400), byUser: true, ended: false);
      expect(t.following, isFalse);
      expect(t.onNewLines(), isFalse);
      expect(t.showPill, isTrue);
      // Still reading: more lines, still no jump.
      t.onScroll(_at(380), byUser: false, ended: true);
      expect(t.onNewLines(), isFalse);
      expect(t.showPill, isTrue);
    });

    test('the pill takes them down and following starts again', () {
      final t = NewLinesTracker()
        ..onScroll(_at(100), byUser: true, ended: false)
        ..onNewLines();
      t.jumped();
      expect(t.showPill, isFalse);
      expect(t.onNewLines(), isTrue);
    });

    test('scrolling back to the bottom by hand hides the pill and follows again', () {
      final t = NewLinesTracker()
        ..onScroll(_at(100), byUser: true, ended: false)
        ..onNewLines();
      t.onScroll(_at(990), byUser: true, ended: false);
      expect(t.following, isTrue);
      expect(t.showPill, isFalse);
    });

    test('our own scroll to the newest line does not count as the lawyer scrolling away', () {
      final t = NewLinesTracker();
      t.onScroll(_at(500), byUser: false, ended: false);
      expect(t.following, isTrue);
      t.onScroll(_at(1000), byUser: false, ended: true);
      expect(t.following, isTrue);
    });
  });

  group('suggested questions', () {
    const a = ConversationSuggestion(id: 'a', question: 'When was the order passed?', why: 'Limitation runs from it.');
    const b = ConversationSuggestion(id: 'b', question: 'Is there an FIR?');

    test('stored ones show at once; fresh ones are added after them', () {
      final book = SuggestionBook([a]);
      expect(book.open.map((s) => s.id), ['a']);
      book.merge([b]);
      expect(book.open.map((s) => s.id), ['a', 'b']);
    });

    test('asked and dismissed leave the list, and a fresh copy from the server does not bring them back', () {
      final book = SuggestionBook([a, b])
        ..mark('a', SuggestionState.asked)
        ..mark('b', SuggestionState.dismissed);
      expect(book.open, isEmpty);
      book.merge([a, b]);
      expect(book.open, isEmpty);
    });

    test('a stored dismissed one stays dismissed when the server offers it again as open', () {
      final book = SuggestionBook([a.withState(SuggestionState.dismissed)])..merge([a]);
      expect(book.open, isEmpty);
    });

    test('a mark the server did not take is undone', () {
      final book = SuggestionBook([a])..mark('a', SuggestionState.dismissed);
      book.unmark('a');
      expect(book.open.map((s) => s.id), ['a']);
    });

    test('the record reads suggestions with their state', () {
      final c = Conversation.fromRecord(RecordModel.fromJson({
        'id': 'c1',
        'suggestions': [
          {'id': 'a', 'question': 'Q?', 'why': 'W', 'state': 'asked'},
          {'id': '', 'question': 'no id'},
        ],
      }));
      expect(c.suggestions.single.state, SuggestionState.asked);
    });
  });

  group('Today', () {
    test('a ready recording waits in Needs you as "Ready to file", first', () {
      final items = buildNeedsYou(
        plans: const [],
        approvals: const [],
        judgments: const [],
        questions: const [],
        matterName: (_) => 'Matter',
        role: null,
        recordings: [
          const Conversation(id: 'c1', status: ConversationStatus.ready, extraction: ConversationExtraction(clientName: 'Devi Supriya')),
          const Conversation(id: 'c2', status: ConversationStatus.processing),
        ],
      );
      expect(items, hasLength(1));
      expect(items.single.label, 'Ready to file');
      expect(items.single.title, 'Conversation with Devi Supriya');
      expect(items.single.route, '/conversations/c1');
    });

    test('a recording with no client name is titled by its first words, never by Lisa\'s notes', () {
      const c = Conversation(
        id: 'c3',
        status: ConversationStatus.ready,
        summary: 'Only one speaker (A) talks.',
        segments: [ConversationSegment(speaker: 'A', text: 'Namaskaram, cheppandi')],
      );
      expect(readyRecordingTitle(c), '\u201cNamaskaram, cheppandi\u201d');
      expect(readyRecordingTitle(const Conversation(id: 'c4', summary: 'Notes')), 'A conversation Lisa listened to');
    });
  });

  test('recording length in words', () {
    expect(recordingLength(0), '');
    expect(recordingLength(42), '42 s');
    expect(recordingLength(9 * 60 + 10), '9 min');
    expect(recordingLength(65 * 60), '1 h 5 min');
    expect(recordingLength(120 * 60), '2 h');
  });
}
