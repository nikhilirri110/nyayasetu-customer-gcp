import 'dart:convert';

import 'package:councilgpt_os/features/inbox/email_body.dart';
import 'package:councilgpt_os/features/inbox/inbox_item_screen.dart';
import 'package:councilgpt_os/features/inbox/inbox_screen.dart';
import 'package:councilgpt_os/core/lifecycle.dart' show connectivitySourceProvider;
import 'package:councilgpt_os/features/matters/new_matter_screen.dart';
import 'package:councilgpt_os/features/new_matter/intake_page.dart';
import 'package:councilgpt_os/features/new_matter/new_matter_controller.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../app/app_rig.dart';
import '../core/live_test.dart' show FakeConnectivity;
import '../ui/harness.dart';

Map<String, dynamic> _email(
  String id, {
  String queue = 'matters',
  String status = 'new',
  String subject = 'Signed consent from the landlord',
  String from = 'Dana Whitfield',
  String fromEmail = 'dana@landlord-llp.com',
  String snippet = 'Please find the signed consent attached.',
  int urgency = 0,
  String category = 'existing_matter',
  String matter = '',
  List<Map<String, dynamic>> candidates = const [],
  List<Map<String, dynamic>> attachments = const [],
  String received = '2026-10-18 09:00:00.000Z',
}) => {
  'id': id,
  'collectionName': 'inbox_items',
  'user': 'u1',
  'queue': queue,
  'status': status,
  'subject': subject,
  'from_name': from,
  'from_email': fromEmail,
  'snippet': snippet,
  'urgency': urgency,
  'category': category,
  'matter': matter,
  'candidates': candidates,
  'attachments': attachments,
  'received_at': received,
};

const _gmail = {
  'id': 'c1',
  'collectionName': 'connectors',
  'user': 'u1',
  'vendor': 'google',
  'account_email': 'j.smith@ashfordkeane.com',
  'features': ['mail'],
  'status': 'active',
};

Widget _body(String content) => ProviderScope(child: themed(SingleChildScrollView(child: EmailBody(content: content))));

Finder _inSheet(Finder f) => find.descendant(of: find.byType(BottomSheet), matching: f);

/// The email page's own scrolling list (fields inside it scroll too).
Finder get _page => find.descendant(of: find.byType(InboxItemScreen), matching: find.byType(Scrollable)).first;

bool _networkImageShown(WidgetTester tester) =>
    tester.widgetList<Image>(find.byType(Image)).any((i) => i.image is NetworkImage);

void main() {
  group('Email body', () {
    testWidgets('remote_images_blocked_by_default', (tester) async {
      usePhone(tester);
      const html = '''
<html><head><style>body { color: red }</style><script>alert("x")</script></head>
<body>
  <p>Dear Jordan,</p>
  <p>Please see the <a href="https://landlord-llp.com/consent">signed consent</a>.</p>
  <img src="https://track.example.com/open.gif" width="1" height="1">
  <img src="https://cdn.example.com/logo.png" alt="Landlord LLP logo">
  <iframe src="https://evil.example.com"></iframe>
  <form><input value="password"></form>
</body></html>''';
      await tester.pumpWidget(_body(html));
      await tester.pumpAndSettle();

      // The text reads as paragraphs; code, styles, frames and forms never show.
      expect(find.textContaining('Dear Jordan,'), findsOneWidget);
      expect(find.textContaining('signed consent', findRichText: true), findsOneWidget);
      expect(find.textContaining('alert', findRichText: true), findsNothing);
      expect(find.textContaining('color: red', findRichText: true), findsNothing);
      expect(find.textContaining('password', findRichText: true), findsNothing);

      // Nothing is fetched from the web until the lawyer asks.
      expect(_networkImageShown(tester), isFalse);
      expect(find.text('Show images'), findsOneWidget);
      expect(find.textContaining('2 images from the web are hidden'), findsOneWidget);
      expect(find.text('Landlord LLP logo'), findsOneWidget, reason: 'a hidden image says what it is');

      await tester.tap(find.text('Show images'));
      await tester.pump();
      expect(_networkImageShown(tester), isTrue);
      expect(find.text('Show images'), findsNothing);
    });

    test('plain-text reply headers with addresses in angle brackets stay plain text', () {
      const header = 'Thanks, see below.\n\nOn Tue, Pat Smith <p.smith@firm.com> wrote:\n> Can you send it?\nCc: <li.wong@x.com>, <a.rao@firm.com>, <br.lee@x.com>';
      final c = EmailContent.parse(header);
      expect(c.html, isFalse);
      final shown = c.blocks.whereType<EmailParagraph>().map((p) => p.runs.map((r) => r.text).join()).join('\n');
      expect(shown, contains('<p.smith@firm.com>'));
      expect(shown, contains('<li.wong@x.com>'));
      expect(shown, contains('\n> Can you send it?'), reason: 'line breaks are kept');
      expect(EmailContent.parse(header).preview, contains('<p.smith@firm.com>'));
      // Real markup is still read as HTML.
      expect(EmailContent.parse('<p>Hello</p>').html, isTrue);
      expect(EmailContent.parse('Hi<br>there').html, isTrue);
      expect(EmailContent.parse('<P class="x">Hello').html, isTrue);
      // A space after "<" is never a tag (browsers agree): plain text stays as written.
      expect(EmailContent.parse('Rate: x < p > y, per clause 4').html, isFalse);
      expect(EmailContent.parse('Rate: x < p > y, per clause 4').preview, 'Rate: x < p > y, per clause 4');
      expect(EmailContent.parse('a < /p > b').html, isFalse);
      expect(EmailContent.parse('<!DOCTYPE html>Hello').html, isTrue);
    });

    testWidgets('a plain-text reply header shows the address and keeps its lines', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(_body('Agreed.\n\nOn Tue, Pat Smith <p.smith@firm.com> wrote:\n> Please confirm.'));
      await tester.pumpAndSettle();
      expect(find.textContaining('<p.smith@firm.com>'), findsOneWidget);
      expect(find.textContaining('wrote:\n> Please confirm.'), findsOneWidget);
    });

    test('a list row previews words only, never markup', () {
      expect(EmailContent.parse('<html><style>p{}</style><p>Hi <b>there</b>,</p><p>see you</p><script>x()</script></html>').preview, 'Hi there, see you');
      expect(EmailContent.parse('Hello,\n\n  the hearing moved.').preview, 'Hello, the hearing moved.');
    });

    testWidgets('plain text is shown as written, and inline images need no network', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(_body('Hello,\n\nThe hearing moved to <Friday>.\nThanks'));
      await tester.pumpAndSettle();
      expect(find.textContaining('The hearing moved to <Friday>.', findRichText: true), findsOneWidget);
      expect(find.text('Show images'), findsNothing);

      final pixel = base64Encode(const [
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0xF8, 0xCF, 0xC0, 0xF0,
        0x1F, 0x00, 0x05, 0x00, 0x01, 0xFF, 0x89, 0x99, 0x3D, 0x1D, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
      ]);
      await tester.pumpWidget(_body('<p>Signature</p><img src="data:image/png;base64,$pixel"><img src="cid:logo@x">'));
      await tester.pumpAndSettle();
      expect(find.text('Show images'), findsNothing, reason: 'nothing here comes from the web');
      expect(tester.widgetList<Image>(find.byType(Image)).where((i) => i.image is MemoryImage), hasLength(1));
      expect(find.text('Embedded image'), findsOneWidget);
    });
  });

  group('Inbox list', () {
    testWidgets('opens on the first queue with mail, counts open mail, and a row opens the email', (tester) async {
      final rig = await pumpApp(
        tester,
        inboxItems: [
          _email('i1', subject: 'Signed consent from the landlord', urgency: 3),
          _email('i2', subject: 'Lunch next week?', queue: 'other', category: 'other'),
          _email('i3', subject: 'Old thread', status: 'archived'),
        ],
        lists: {
          'connectors': [_gmail],
        },
      );
      rig.router.go('/inbox');
      await tester.pumpAndSettle();

      expect(find.byType(InboxScreen), findsOneWidget);
      expect(find.textContaining('j.smith@ashfordkeane.com'), findsOneWidget);
      // No leads waiting, so it opens on "For matters"; done mail stays out of the list.
      expect(find.text('Signed consent from the landlord'), findsOneWidget);
      expect(find.text('Urgent'), findsOneWidget);
      expect(find.text('Old thread'), findsNothing);
      expect(find.text('Lunch next week?'), findsNothing);

      await tester.tap(find.text('Other'));
      await tester.pumpAndSettle();
      expect(find.text('Lunch next week?'), findsOneWidget);

      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(find.text('Nothing done here yet'), findsOneWidget);

      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Lunch next week?'));
      await tester.pumpAndSettle();
      expect(tester.widget<InboxItemScreen>(find.byType(InboxItemScreen)).id, 'i2');
    });

    testWidgets('without a mailbox it asks to connect one', (tester) async {
      final rig = await pumpApp(tester, inboxItems: const []);
      rig.router.go('/inbox');
      await tester.pumpAndSettle();
      expect(find.text('Connect your mailbox'), findsWidgets);
    });

    testWidgets('with email sorting off the inbox explains itself', (tester) async {
      final rig = await pumpApp(tester, firmRecord: firmJson(emailTriage: false), lists: {'connectors': [_gmail]});
      rig.router.go('/inbox');
      await tester.pumpAndSettle();
      expect(find.text('Email sorting is off for your firm'), findsOneWidget);
    });
  });

  group('Email detail', () {
    testWidgets('import_to_matter_picks_matter', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [matterJson('m1', 'Project Helsinki'), matterJson('m2', 'Project Carnation', number: '22-1020')],
        inboxItems: [
          _email(
            'i1',
            candidates: [
              {'matter': 'm1', 'name': 'Project Helsinki', 'score': 0.7, 'reasons': ['sender is on the matter']},
            ],
            attachments: [
              {'id': 'att1', 'name': 'Consent.pdf', 'size': 120000, 'mime': 'application/pdf'},
              {'id': 'att2', 'name': 'run-me.exe', 'size': 4000, 'mime': 'application/octet-stream', 'risky': 'executable or macro'},
            ],
          ),
        ],
        lists: {'connectors': [_gmail]},
        api: (req) async => (200, {'created': ['s1', 's2'], 'skipped': <String>[]}),
      );
      rig.router.push('/inbox/i1');
      await tester.pumpAndSettle();

      await tester.tap(find.text('Import to matter'));
      await tester.pumpAndSettle();
      expect(find.text('Import to a matter'), findsOneWidget);
      // Lisa's best guess is chosen to start with; the executable is never offered.
      expect(_inSheet(find.text('Project Helsinki (23-0412)')), findsOneWidget);
      expect(_inSheet(find.text('Consent.pdf')), findsOneWidget);
      expect(_inSheet(find.text('run-me.exe')), findsNothing);
      expect(_inSheet(find.text('Executables, macros and archives are never imported.')), findsOneWidget);

      await tester.tap(_inSheet(find.text('Project Helsinki (23-0412)')));
      await tester.pumpAndSettle();
      expect(find.text('Choose a matter'), findsWidgets);
      await tester.tap(find.text('Project Carnation').last);
      await tester.pumpAndSettle();
      expect(_inSheet(find.text('Project Carnation (22-1020)')), findsOneWidget);

      await tester.tap(find.widgetWithText(FilledButton, 'Import'));
      await tester.pumpAndSettle();

      final posts = rig.requests.where((r) => r.$1 == 'POST').toList();
      expect(posts, hasLength(1));
      expect(posts.single.$2, '/api/os/inbox/i1');
      expect(jsonDecode(posts.single.$3! as String), {
        'action': 'import',
        'matter': 'm2',
        'attachments': ['att1'],
        'include_email': true,
        'remember': true,
      });
      expect(find.text('Import to a matter'), findsNothing, reason: 'the sheet closes');
      expect(find.textContaining('2 items added to the matter'), findsOneWidget);
    });

    testWidgets('import needs a matter and something to import', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [matterJson('m1', 'Project Helsinki')],
        inboxItems: [_email('i1')],
        lists: {'connectors': [_gmail]},
      );
      rig.router.push('/inbox/i1');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Import to matter'));
      await tester.pumpAndSettle();
      FilledButton importButton() => tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Import'));
      expect(importButton().onPressed, isNull, reason: 'no matter chosen yet');
      await tester.tap(_inSheet(find.text('Choose a matter')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Project Helsinki').last);
      await tester.pumpAndSettle();
      expect(importButton().onPressed, isNotNull);
      await tester.tap(_inSheet(find.text('The email itself')));
      await tester.pumpAndSettle();
      expect(importButton().onPressed, isNull, reason: 'nothing left to import');
      expect(rig.requests.where((r) => r.$1 == 'POST'), isEmpty);
    });

    testWidgets('a lead can be marked not a fit, and opens the new-matter form', (tester) async {
      final rig = await pumpApp(
        tester,
        inboxItems: [_email('i1', queue: 'leads', category: 'new_lead', subject: 'Need help with a lease dispute')],
        lists: {
          'connectors': [_gmail],
          'leads': [
            {'id': 'l1', 'collectionName': 'leads', 'inbox_item': 'i1', 'name': 'Sam Ortiz', 'email': 'sam@ortiz.com', 'status': 'new'},
          ],
        },
        api: (req) async {
          // What the real new-matter screen asks for once opened from a lead.
          if (req.url.path.endsWith('/collections/leads/records/l1')) {
            return (200, {'id': 'l1', 'collectionName': 'leads', 'name': 'Sam Ortiz', 'email': 'sam@ortiz.com', 'summary': 'Lease dispute'});
          }
          if (req.url.path.endsWith('/collections/inbox_items/records/i1')) {
            return (200, _email('i1', queue: 'leads', category: 'new_lead', subject: 'Need help with a lease dispute'));
          }
          if (req.url.path == '/api/os/intake/read') return (200, {'text': 'Email from Sam Ortiz'});
          if (req.url.path == '/api/os/intake') {
            return (200, {'reply': '', 'summary': '', 'fields': [], 'parties': [], 'facts': [], 'dates': [], 'questions': []});
          }
          return (200, {'ok': true});
        },
        overrides: [connectivitySourceProvider.overrideWithValue(FakeConnectivity())],
      );
      rig.router.push('/inbox/i1');
      await tester.pumpAndSettle();
      expect(find.text('PROSPECTIVE CLIENT'), findsOneWidget);
      expect(find.text('Read with Lisa'), findsNothing, reason: 'a lead offers "Ask for details" instead');

      await tester.scrollUntilVisible(find.text('Not a fit'), 200, scrollable: _page);
      await tester.tap(find.text('Not a fit'));
      await tester.pumpAndSettle();
      final post = rig.requests.singleWhere((r) => r.$1 == 'POST');
      expect(post.$2, '/api/os/leads/l1');
      expect(jsonDecode(post.$3! as String), {'action': 'reject'});

      await tester.scrollUntilVisible(find.text('Open new matter'), -200, scrollable: _page);
      await tester.tap(find.text('Open new matter'));
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 400)); // past Lisa's reading delay
      }
      await tester.pumpAndSettle();
      // Intake covers the form straight away, so the screen is offstage behind it.
      expect(find.byType(NewMatterScreen, skipOffstage: false), findsOneWidget);
      expect(tester.widget<NewMatterScreen>(find.byType(NewMatterScreen, skipOffstage: false)).lead, 'l1');
      expect(GoRouterState.of(tester.element(find.byType(NewMatterScreen, skipOffstage: false))).uri.toString(), '/matters/new?lead=l1');
      expect(find.byType(IntakePage), findsOneWidget);
      expect(rig.container.read(newMatterProvider.notifier).lead, 'l1');
      expect(rig.requests.any((r) => r.$2 == '/api/os/intake/read'), isTrue, reason: "the lead's email goes to Lisa to read");
    });

    testWidgets('archive posts once and goes back to the list', (tester) async {
      final rig = await pumpApp(
        tester,
        inboxItems: [_email('i1')],
        lists: {'connectors': [_gmail]},
        api: (req) async => (200, {'ok': true}),
      );
      rig.router.go('/inbox');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Signed consent from the landlord'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Archive'));
      await tester.pumpAndSettle();
      final post = rig.requests.singleWhere((r) => r.$1 == 'POST');
      expect(post.$2, '/api/os/inbox/i1');
      expect(jsonDecode(post.$3! as String), {'action': 'archive'});
      expect(find.byType(InboxItemScreen), findsNothing);
      expect(find.text('Archived'), findsOneWidget);
    });

    testWidgets("Lisa's reply is saved as a draft, never sent", (tester) async {
      final rig = await pumpApp(
        tester,
        inboxItems: [
          {
            ..._email('i1'),
            'read': {
              'summary': ['The landlord signed the consent.'],
              'requests': ['Countersign by Friday'],
              'reply': 'Thank you, we will countersign by Friday.',
            },
          },
        ],
        lists: {'connectors': [_gmail]},
        api: (req) async => (200, {'id': 'd1', 'url': 'https://mail.google.com/mail/#drafts/d1'}),
      );
      rig.router.push('/inbox/i1');
      await tester.pumpAndSettle();
      expect(find.text('Read again'), findsOneWidget);
      expect(find.text('The landlord signed the consent.'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('Save as draft in Gmail'), 200, scrollable: _page);
      await tester.enterText(find.widgetWithText(TextField, 'Draft reply'), 'Thanks. We will countersign on Friday.');
      await tester.tap(find.text('Save as draft in Gmail'));
      await tester.pumpAndSettle();
      final post = rig.requests.singleWhere((r) => r.$1 == 'POST');
      expect(jsonDecode(post.$3! as String), {'action': 'draft', 'body': 'Thanks. We will countersign on Friday.'});
      expect(find.textContaining('Draft saved in Gmail'), findsOneWidget);
    });

    testWidgets('a read with no reply offers no draft box', (tester) async {
      final rig = await pumpApp(
        tester,
        inboxItems: [
          {
            ..._email('i1'),
            'read': {
              'summary': ['A newsletter about assignment clauses.'],
            },
          },
        ],
        lists: {'connectors': [_gmail]},
      );
      rig.router.push('/inbox/i1');
      await tester.pumpAndSettle();
      expect(find.text('A newsletter about assignment clauses.'), findsOneWidget);
      await tester.drag(_page, const Offset(0, -2000));
      await tester.pumpAndSettle();
      expect(find.widgetWithText(TextField, 'Draft reply'), findsNothing);
      expect(find.textContaining('Save as draft'), findsNothing);
    });

    testWidgets('an email that cannot load says so in place', (tester) async {
      final rig = await pumpApp(tester, lists: {'connectors': [_gmail]});
      rig.router.push('/inbox/gone');
      await tester.pumpAndSettle();
      expect(find.byType(InboxItemScreen), findsOneWidget);
      expect(find.textContaining("Couldn't load this email"), findsOneWidget);
    });
  });

  group('Layout', () {
    for (final dark in [false, true]) {
      testWidgets('list and email lay out at twice the text size (${dark ? 'dark' : 'light'})', (tester) async {
        final rig = await pumpApp(
          tester,
          dark: dark,
          textScale: 2,
          matters: [matterJson('m1', 'Project Helsinki')],
          inboxItems: [
            _email(
              'i1',
              urgency: 3,
              attachments: [
                {'id': 'a1', 'name': 'A very long attachment name for the signed landlord consent.pdf', 'size': 248000},
                {'id': 'a2', 'name': 'macro.docm', 'size': 5000, 'risky': 'executable or macro'},
              ],
              candidates: [
                {'matter': 'm1', 'name': 'Project Helsinki', 'score': 0.95, 'reasons': ['sender is on the matter']},
              ],
            ),
            _email('i2', queue: 'quarantine', category: 'spam_or_phishing', subject: 'Confirm your password'),
          ],
          lists: {'connectors': [_gmail]},
        );
        rig.router.go('/inbox');
        await tester.pumpAndSettle();
        expect(find.byType(InboxRow), findsOneWidget);
        rig.router.push('/inbox/i1');
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(find.text('Move it'), 300, scrollable: _page);
        rig.router.pop();
        await tester.pumpAndSettle();
        rig.router.push('/inbox/i2');
        await tester.pumpAndSettle();
        expect(find.text('Quarantined'), findsOneWidget);
        expect(find.text('Release'), findsOneWidget);
        expect(find.text('Read with Lisa'), findsNothing, reason: 'Lisa does not read quarantined mail');
      });
    }
  });
}
