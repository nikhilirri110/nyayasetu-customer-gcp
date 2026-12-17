import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:councilgpt_os/core/api/api_client.dart' show UploadFile;
import 'package:councilgpt_os/features/matters/new_matter_screen.dart';
import 'package:councilgpt_os/features/new_matter/draft.dart';
import 'package:councilgpt_os/features/new_matter/intake_controller.dart';
import 'package:councilgpt_os/features/new_matter/intake_page.dart';
import 'package:councilgpt_os/features/new_matter/live_recorder.dart';
import 'package:councilgpt_os/core/files/temp_files.dart' show tempDirectoryProvider, scratchRootsProvider;
import 'package:councilgpt_os/features/new_matter/new_matter_controller.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../app/app_rig.dart';
import '../core/live_test.dart' show FakeConnectivity;

import 'package:councilgpt_os/core/lifecycle.dart' show connectivitySourceProvider;

import 'new_matter_controller_test.dart' show FakeBackend, FakeKeepAlive;

Map<String, dynamic> _user(String id, String name, String role) => {'id': id, 'collectionName': 'users', 'name': name, 'role': role, 'title': role};

final _people = {
  'users': [_user('u1', 'Jordan Smith', 'partner'), _user('u2', 'Priya Rao', 'associate')],
  'clients': [
    {'id': 'c1', 'collectionName': 'clients', 'name': 'Northwind Traders', 'industry': 'Logistics'},
  ],
};

const _reading = {
  'reply': '',
  'summary': 'Halden Systems is buying Aurora.',
  'fields': [
    {
      'field': 'matter_name',
      'value': 'Project Aurora',
      'confidence': 'high',
      'source_name': 'Engagement letter.txt',
      'quote': 'in connection with Project Aurora',
    },
    {'field': 'matter_number', 'value': '26-0419', 'confidence': 'low', 'source_name': 'Engagement letter.txt', 'quote': 'our ref 26-0419'},
  ],
  'parties': [],
  'facts': [],
  'dates': [],
  'questions': [
    {'question': 'Who is opposing counsel?', 'why': 'For the consent letters'},
  ],
};

void main() {
  Future<AppRig> open(WidgetTester tester, {Future<(int, Object)> Function(http.Request)? api, String role = 'partner', bool dark = false}) async {
    final rig = await pumpApp(
      tester,
      role: role,
      lists: _people,
      matters: [matterJson('m9', 'Project Aurora')],
      api: api,
      dark: dark,
      overrides: [connectivitySourceProvider.overrideWithValue(FakeConnectivity())],
    );
    rig.router.go('/matters/new');
    await tester.pumpAndSettle();
    return rig;
  }

  testWidgets('prefilled_fields_show_quotes', (tester) async {
    final rig = await open(
      tester,
      api: (req) async {
        if (req.url.path == '/api/os/intake/read') return (200, {'text': 'Engagement in connection with Project Aurora, our ref 26-0419.'});
        if (req.url.path == '/api/os/intake') return (200, _reading);
        return (404, {'error': 'not scripted'});
      },
    );
    expect(find.byKey(const Key('new-matter-start')), findsOneWidget);

    await rig.container.read(intakeProvider.notifier).addDocuments([
      UploadFile(name: 'Engagement letter.txt', bytes: Uint8List.fromList(utf8.encode('letter'))),
    ]);
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 400));
    }
    await tester.pumpAndSettle();

    // The form shows the values, each with the words it came from.
    String field(String key) => tester.widget<TextField>(find.descendant(of: find.byKey(Key(key)), matching: find.byType(TextField))).controller!.text;
    expect(field('new-matter-name'), 'Project Aurora');
    expect(field('new-matter-number'), '26-0419');
    final name = find.byKey(const ValueKey('intake-quote-matter_name'));
    expect(name, findsOneWidget);
    expect(find.descendant(of: name, matching: find.text('From intake')), findsOneWidget);
    expect(find.descendant(of: name, matching: find.text('“in connection with Project Aurora”')), findsOneWidget);
    expect(find.descendant(of: name, matching: find.text('Engagement letter.txt')), findsOneWidget);
    final number = find.byKey(const ValueKey('intake-quote-matter_number'));
    expect(
      find.descendant(of: number, matching: find.text('From intake, check')),
      findsOneWidget,
      reason: 'Lisa was unsure',
    );
    // The start choices give way to where intake stands.
    expect(find.byKey(const Key('new-matter-start')), findsNothing);
    expect(find.textContaining('Lisa filled 2 fields from 1 source'), findsOneWidget);

    // A field the lawyer changes loses its marker.
    await tester.enterText(find.byKey(const Key('new-matter-name')), 'Aurora acquisition');
    await tester.pump();
    expect(find.byKey(const ValueKey('intake-quote-matter_name')), findsNothing);
    expect(find.byKey(const ValueKey('intake-quote-matter_number')), findsOneWidget);

    // Intake lists what Lisa filled and what is still to ask.
    await tester.tap(find.byKey(const Key('new-matter-intake-summary')));
    await tester.pumpAndSettle();
    expect(find.byType(IntakePage), findsOneWidget);
    expect(find.text('Engagement letter.txt'), findsOneWidget);
    expect(find.text('Read. Added to the matter documents'), findsOneWidget);
    expect(find.text('Who is opposing counsel?'), findsOneWidget);
    expect(find.text('FILLED IN THE FORM'), findsOneWidget);
  });

  testWidgets('create_matter_navigates_to_cockpit', (tester) async {
    final rig = await open(
      tester,
      api: (req) async {
        if (req.url.path == '/api/os/matters') return (200, {'id': 'm9'});
        return (404, {'error': 'not scripted'});
      },
    );
    final form = rig.container.read(newMatterProvider.notifier);
    form.edit(
      (d) => d.copyWith(clientMode: ClientMode.newClient, clientName: 'Halden Systems', name: 'Project Aurora', number: '26-0419', jurisdictions: ['Delaware']),
    );
    // Through every page with Continue.
    for (var i = 0; i < 5; i++) {
      await tester.tap(find.byKey(const Key('new-matter-next')));
      await tester.pumpAndSettle();
    }
    expect(rig.container.read(newMatterProvider).step, NewMatterStep.review);
    expect(find.text('Project Aurora'), findsWidgets);
    expect(find.widgetWithText(FilledButton, 'Open matter'), findsOneWidget);

    await tester.tap(find.byKey(const Key('new-matter-next')));
    await tester.pumpAndSettle();

    final post = rig.requests.firstWhere((r) => r.$2 == '/api/os/matters');
    expect(post.$1, 'POST');
    final body = jsonDecode(post.$3! as String) as Map;
    expect(body['client_name'], 'Halden Systems');
    expect(body['responsible_partner'], 'u1');
    expect(rig.location, '/matters/m9?tab=plan');
    expect(find.byType(NewMatterScreen), findsNothing);
    expect(find.textContaining('Project Aurora is open'), findsOneWidget);
  });

  testWidgets('Continue on an empty first page names what is missing and stays', (tester) async {
    final rig = await open(tester);
    await tester.tap(find.byKey(const Key('start-blank')));
    await tester.pump();
    expect(find.byKey(const Key('new-matter-start')), findsNothing);
    await tester.tap(find.byKey(const Key('new-matter-next')));
    await tester.pumpAndSettle();
    expect(rig.container.read(newMatterProvider).step, NewMatterStep.identity);
    expect(find.text('Choose a client, or add a new one.'), findsOneWidget);
    expect(find.text('Name the matter.'), findsOneWidget);
    expect(find.text('A matter number is required for billing and the audit trail.'), findsOneWidget);
    // Typing the name clears its message, not the others.
    await tester.enterText(find.byKey(const Key('new-matter-name')), 'Project Aurora');
    await tester.pump();
    expect(find.text('Name the matter.'), findsNothing);
    expect(find.text('Choose a client, or add a new one.'), findsOneWidget);
  });

  testWidgets('leaving with something entered asks first', (tester) async {
    final rig = await open(tester);
    await tester.enterText(find.byKey(const Key('new-matter-name')), 'Project Aurora');
    await tester.pump();
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.text('Discard this new matter?'), findsOneWidget);
    await tester.tap(find.text('Keep editing'));
    await tester.pumpAndSettle();
    expect(find.byType(NewMatterScreen), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Discard'));
    await tester.pumpAndSettle();
    expect(find.byType(NewMatterScreen), findsNothing);
    expect(rig.location, '/matters');
  });

  testWidgets('someone who cannot open matters is told so in place', (tester) async {
    await open(tester, role: 'paralegal');
    expect(find.text('Only lawyers and administrators open matters'), findsOneWidget);
    expect(find.byKey(const Key('new-matter-next')), findsNothing);
  });

  testWidgets('a lead from the Inbox becomes an email for Lisa to read', (tester) async {
    final rig = await pumpApp(
      tester,
      lists: _people,
      api: (req) async {
        if (req.url.path.endsWith('/collections/leads/records/l1')) {
          return (200, {'id': 'l1', 'collectionName': 'leads', 'name': 'Dana West', 'email': 'dana@west.test', 'summary': 'Wants to buy a competitor'});
        }
        if (req.url.path == '/api/os/intake/read') return (200, {'text': 'Email from Dana West'});
        if (req.url.path == '/api/os/intake') return (200, _reading);
        return (404, {'error': 'not scripted'});
      },
      overrides: [connectivitySourceProvider.overrideWithValue(FakeConnectivity())],
    );
    rig.router.go('/matters/new?lead=l1');
    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 400));
    }
    await tester.pumpAndSettle();
    expect(find.byType(NewMatterScreen, skipOffstage: false), findsOneWidget);
    expect(find.byType(IntakePage), findsOneWidget);
    final read = rig.requests.firstWhere((r) => r.$2 == '/api/os/intake/read');
    expect(read.$3, contains('filename="Email from Dana West.txt"'));
    expect(find.text('Email from Dana West.txt'), findsOneWidget);
    expect(rig.container.read(newMatterProvider.notifier).lead, 'l1');
    expect(rig.container.read(newMatterProvider).draft.files.map((f) => f.name), contains('Email from Dana West.txt'));
  });

  testWidgets('a call being recorded shows on every page, with pause and stop', (tester) async {
    final tmp = Directory.systemTemp.createTempSync('nm_widget_');
    addTearDown(() => tmp.deleteSync(recursive: true));
    final backend = FakeBackend();
    final rig = await pumpApp(
      tester,
      lists: _people,
      api: (req) async => (200, {'text': 'We are buying Halden.'}),
      overrides: [
        recorderBackendProvider.overrideWithValue(() => backend),
        recordingKeepAliveProvider.overrideWithValue(FakeKeepAlive()),
        tempDirectoryProvider.overrideWithValue(() async => tmp),
        scratchRootsProvider.overrideWithValue(() async => [tmp]),
        connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
      ],
    );
    rig.router.go('/matters/new');
    await tester.pumpAndSettle();
    final intake = rig.container.read(intakeProvider.notifier);
    await tester.runAsync(intake.startRecording);
    await tester.pump();
    expect(find.byKey(const Key('recording-bar')), findsOneWidget);
    expect(find.text('Recording'), findsOneWidget);
    expect(find.byKey(const Key('recording-pause')), findsOneWidget);
    // Still there on the next page.
    rig.container.read(newMatterProvider.notifier).show(NewMatterStep.people);
    await tester.pump();
    expect(find.byKey(const Key('recording-bar')), findsOneWidget);
    await tester.runAsync(intake.pauseRecording);
    await tester.pump();
    expect(find.text('Paused'), findsOneWidget);
    expect(find.byKey(const Key('recording-resume')), findsOneWidget);
    await tester.runAsync(intake.stopRecording);
    await tester.pump();
    expect(find.byKey(const Key('recording-bar')), findsNothing);
    expect(rig.container.read(intakeProvider).recorder.phase, RecorderPhase.idle);
  });
}
