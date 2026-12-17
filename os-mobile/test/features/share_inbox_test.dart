import 'dart:async';
import 'dart:io';

import 'package:councilgpt_os/core/files/temp_files.dart' show tempDirectoryProvider, scratchRootsProvider;
import 'package:councilgpt_os/core/lifecycle.dart' show connectivitySourceProvider;
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/features/capture/share_inbox.dart';
import 'package:councilgpt_os/features/matters/new_matter_screen.dart';
import 'package:councilgpt_os/features/new_matter/intake_page.dart';
import 'package:councilgpt_os/features/new_matter/new_matter_controller.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app/app_rig.dart';
import '../core/live_test.dart' show FakeConnectivity;
import '../core/pb_client_test.dart' show FakeSecrets, fakeJwt;

/// Shares arrive when the test says.
class FakeShareSource implements ShareSource {
  FakeShareSource([this.first = const []]);

  final List<SharedItem> first;
  final _updates = StreamController<List<SharedItem>>.broadcast();
  var resets = 0;

  /// Runs as the plugin is reset (which on iPhone also clears the extension's list).
  void Function()? onReset;

  void share(List<SharedItem> items) => _updates.add(items);

  @override
  Future<List<SharedItem>> initial() async => first;

  @override
  Stream<List<SharedItem>> get updates => _updates.stream;

  @override
  Future<void> reset() async {
    resets++;
    onReset?.call();
  }
}

/// A phone's folders for one test: the app's temporary folder, the share
/// extension's app group container, and a folder that is neither.
class Folders {
  Folders() : root = Directory.systemTemp.createTempSync('share_inbox_test_') {
    temp = Directory('${root.path}/tmp')..createSync();
    group = Directory('${root.path}/Containers/Shared/AppGroup/ABC/share')..createSync(recursive: true);
    elsewhere = Directory('${root.path}/Downloads')..createSync();
  }

  final Directory root;
  late final Directory temp;
  late final Directory group;
  late final Directory elsewhere;

  /// A file the share extension left, in its own folder as it does.
  String shared(String name, {String content = 'contents', int? size}) {
    final folder = Directory('${group.path}/${name.hashCode.abs()}')..createSync();
    final f = File('${folder.path}/$name')..writeAsStringSync(size == null ? content : '');
    if (size != null) {
      f.openSync(mode: FileMode.write)
        ..truncateSync(size)
        ..closeSync();
    }
    return f.path;
  }

  List<File> copies() => [
    for (final e in temp.listSync(recursive: true))
      if (e is File) e,
  ];

  void dispose() => root.deleteSync(recursive: true);
}

/// Lets real file work and the widget tree catch up with each other.
/// With [until], keeps going (up to about 2 seconds of real file work) until
/// it finds something.
Future<void> settle(WidgetTester tester, {Finder? until}) async {
  for (var i = 0; i < (until == null ? 40 : 160); i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 5)));
    await tester.pump(const Duration(milliseconds: 20));
    if (until != null && i >= 40 && until.evaluate().isNotEmpty) break;
  }
  await tester.pumpAndSettle();
}

void main() {
  group('ShareInbox', () {
    late Folders folders;
    late ProviderContainer container;
    late FakeShareSource source;
    late SecureAuthStore store;

    ProviderContainer start(FakeShareSource from) {
      final c = ProviderContainer(
        overrides: [
          shareSourceProvider.overrideWithValue(from),
          authStoreProvider.overrideWithValue(store),
          tempDirectoryProvider.overrideWithValue(() async => folders.temp),
          scratchRootsProvider.overrideWithValue(() async => [folders.temp]),
        ],
      );
      addTearDown(c.dispose);
      c.read(shareInboxProvider);
      return c;
    }

    setUp(() async {
      folders = Folders();
      source = FakeShareSource();
      SharedPreferences.setMockInitialValues({'site': 'us'});
      store = await SecureAuthStore.open(FakeSecrets(), site: 'https://app.us.councilgpt.com');
      store.save(fakeJwt(), RecordModel.fromJson(userJson()));
      container = start(source);
    });

    tearDown(() => folders.dispose());

    test('a cold-start share delivered both as the initial one and on the stream is taken once', () async {
      final path = folders.shared('Engagement letter.pdf');
      final cold = FakeShareSource([SharedItem.file(path)]);
      final c = start(cold);
      // The same share again on the stream, while the first is still being read.
      cold.share([SharedItem.file(path)]);
      await Future<void>.delayed(const Duration(milliseconds: 80));
      final waiting = c.read(shareInboxProvider)!;
      expect(waiting.files.map((f) => f.name), ['Engagement letter.pdf']);
      expect(waiting.rejected, isEmpty, reason: 'not "could not be read" for the copy already taken');
      expect(cold.resets, greaterThanOrEqualTo(1), reason: 'the plugin lets go of the share once it is taken');
    });

    test("every launch clears the extension's list, only after taking what the plugin read", () async {
      // Nothing shared: the list (stale, if a share was lost) is cleared anyway.
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(source.resets, 1);

      // A cold start from the share sheet: the share is in the inbox before the list goes.
      final cold = FakeShareSource([SharedItem.file(folders.shared('Fresh.pdf'))]);
      late ProviderContainer c;
      ShareBatch? atReset;
      cold.onReset = () => atReset = c.read(shareInboxProvider);
      c = start(cold);
      await Future<void>.delayed(const Duration(milliseconds: 80));
      expect(cold.resets, 1);
      expect(atReset?.files.map((f) => f.name), ['Fresh.pdf']);
    });

    test('a share that could not be checked says so, and can be shared again', () async {
      var calls = 0;
      final flaky = ProviderContainer(
        overrides: [
          shareSourceProvider.overrideWithValue(FakeShareSource()),
          authStoreProvider.overrideWithValue(store),
          tempDirectoryProvider.overrideWithValue(() async {
            if (calls++ == 0) throw const FileSystemException('no temporary folder yet');
            return folders.temp;
          }),
          scratchRootsProvider.overrideWithValue(() async => [folders.temp]),
        ],
      );
      addTearDown(flaky.dispose);
      final inbox = flaky.read(shareInboxProvider.notifier);
      final item = SharedItem.file(folders.shared('Lease.pdf'));
      await inbox.receive([item]);
      // Never in silence: the sheet names the file and what to do.
      expect(flaky.read(shareInboxProvider)?.files, isEmpty);
      expect(flaky.read(shareInboxProvider)?.rejected.map((r) => r.reason), ['Lease.pdf could not be read. Try sharing it again.']);
      expect(File(item.path).existsSync(), isTrue, reason: 'the original is kept for the next try');
      await inbox.receive([item]);
      expect(flaky.read(shareInboxProvider)?.files.map((f) => f.name), ['Lease.pdf']);
    });

    test('every share taken from the stream is let go of in the plugin', () async {
      source.share([SharedItem.file(folders.shared('One.pdf'))]);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      final after = source.resets;
      source.share([SharedItem.file(folders.shared('Two.pdf'))]);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(source.resets, after + 1);
    });

    test('a file the extension would not copy because it is over 50 MB is named with the reason', () async {
      final batch = await container.read(shareInboxProvider.notifier).check([
        const SharedItem.text('councilgpt-too-large:Hearing video.pdf'),
      ]);
      expect(batch.files, isEmpty);
      expect(batch.rejected.single.name, 'Hearing video.pdf');
      expect(batch.rejected.single.reason, 'Hearing video.pdf is larger than 50 MB');
    });

    test('Android hands every share to the running app (singleTask, as the plugin needs)', () {
      final manifest = File('android/app/src/main/AndroidManifest.xml').readAsStringSync();
      final activity = RegExp(r'<activity[^>]*android:name="\.MainActivity"[^>]*>').firstMatch(manifest)!.group(0)!;
      expect(activity, contains('android:launchMode="singleTask"'));
      expect(manifest, contains('android.intent.action.SEND_MULTIPLE'));
    });

    test('files are checked as they arrive; only those that pass are kept, as copies the app owns', () async {
      final good = folders.shared('Engagement letter.pdf');
      final batch = await container.read(shareInboxProvider.notifier).check([
        SharedItem.file(good),
        SharedItem.file(folders.shared('blank.pdf', content: '')),
        SharedItem.file(folders.shared('setup.exe')),
        SharedItem.file(folders.shared('Data room.zip')),
        SharedItem.file(folders.shared('Deposition video.pdf', size: 50 * 1024 * 1024 + 1)),
        SharedItem.file('${folders.group.path}/gone/missing.pdf'),
        const SharedItem.text('https://example.com/article'),
      ]);
      expect(batch.files.map((f) => f.name), ['Engagement letter.pdf']);
      expect(batch.rejected.map((r) => r.reason), [
        'blank.pdf is empty',
        'setup.exe is not a file type CouncilGPT can read',
        'Data room.zip is not a file type CouncilGPT can read',
        'Deposition video.pdf is larger than 50 MB',
        'missing.pdf could not be read. Try sharing it again.',
        'Text and links cannot be added to a matter. Share the file itself.',
      ]);
      // The copy is in the app's temporary folder, under a name the purge knows.
      final copy = File(batch.files.single.path!);
      expect(copy.readAsStringSync(), 'contents');
      expect(copy.parent.path, startsWith('${folders.temp.path}/$shareFolderPrefix'));
      // Nothing the extension left stays in the shared container, accepted or not.
      expect(folders.group.listSync(recursive: true).whereType<File>(), isEmpty);
    });

    test('two shared files with the same name are both kept', () async {
      final a = Directory('${folders.group.path}/a')..createSync();
      final b = Directory('${folders.group.path}/b')..createSync();
      File('${a.path}/Notes.txt').writeAsStringSync('first');
      File('${b.path}/Notes.txt').writeAsStringSync('second');
      final batch = await container.read(shareInboxProvider.notifier).check([SharedItem.file('${a.path}/Notes.txt'), SharedItem.file('${b.path}/Notes.txt')]);
      expect([for (final f in batch.files) File(f.path!).readAsStringSync()], ['first', 'second']);
    });

    test('a file shared from somewhere that is not ours is read but never deleted', () async {
      final own = File('${folders.elsewhere.path}/Contract.docx')..writeAsStringSync('mine');
      final cached = File('${folders.temp.path}/Lease.pdf')..writeAsStringSync('android cache copy');
      final batch = await container.read(shareInboxProvider.notifier).check([SharedItem.file(own.path), SharedItem.file(cached.path)]);
      expect(batch.files.map((f) => f.name), ['Contract.docx', 'Lease.pdf']);
      expect(own.existsSync(), isTrue, reason: "the person's own Downloads folder");
      expect(cached.existsSync(), isFalse, reason: 'the copy Android made in the app cache');
    });

    test('shares that arrive add up until taken; discarding deletes the copies', () async {
      final inbox = container.read(shareInboxProvider.notifier);
      source.share([SharedItem.file(folders.shared('One.pdf'))]);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      source.share([SharedItem.file(folders.shared('Two.pdf')), SharedItem.file(folders.shared('bad.exe'))]);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      final waiting = container.read(shareInboxProvider)!;
      expect(waiting.files.map((f) => f.name), ['One.pdf', 'Two.pdf']);
      expect(waiting.rejected.map((r) => r.name), ['bad.exe']);
      expect(folders.copies(), hasLength(2));

      await inbox.discard();
      expect(container.read(shareInboxProvider), isNull);
      expect(folders.copies(), isEmpty);
      expect(folders.temp.listSync(), isEmpty, reason: 'the folders go with the copies');
    });

    test('signing out deletes what still waits', () async {
      source.share([SharedItem.file(folders.shared('Privileged memo.pdf'))]);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(container.read(shareInboxProvider)?.files, hasLength(1));
      container.read(authStoreProvider).clear();
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(container.read(shareInboxProvider), isNull);
      expect(folders.copies(), isEmpty);
    });
  });

  group('Send to a matter', () {
    late Folders folders;
    late FakeShareSource source;

    setUp(() {
      folders = Folders();
      source = FakeShareSource();
    });
    tearDown(() => folders.dispose());

    Future<AppRig> open(WidgetTester tester, {String role = 'partner', bool dark = false, bool signedIn = true, Size size = const Size(390, 844)}) => pumpApp(
      tester,
      role: role,
      dark: dark,
      signedIn: signedIn,
      size: size,
      matters: [
        // Oldest first, so the sheet's own order is what the test sees.
        {...matterJson('m2', 'Halden lease dispute', number: '26-0388'), 'last_activity': '2026-10-17 09:00:00.000Z'},
        {...matterJson('m1', 'Project Aurora', number: '26-0419'), 'last_activity': '2026-10-18 09:00:00.000Z'},
      ],
      lists: {
        'users': [
          {'id': 'u1', 'collectionName': 'users', 'name': 'Jordan Smith', 'role': 'partner'},
        ],
      },
      api: (req) async {
        if (req.url.path == '/api/os/matters/m1/sources') return (200, {'created': ['s1']});
        if (req.url.path == '/api/os/intake/read') return (200, {'text': 'Engagement in connection with Project Aurora.'});
        if (req.url.path == '/api/os/intake') return (200, {'reply': '', 'summary': '', 'fields': [], 'parties': [], 'facts': [], 'dates': [], 'questions': []});
        return (404, {'error': 'not scripted'});
      },
      overrides: [
        shareSourceProvider.overrideWithValue(source),
        tempDirectoryProvider.overrideWithValue(() async => folders.temp),
        scratchRootsProvider.overrideWithValue(() async => [folders.temp]),
        connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
      ],
    );

    testWidgets('shared_files_validated_before_upload', (tester) async {
      final rig = await open(tester);
      source.share([
        SharedItem.file(folders.shared('Engagement letter.pdf', content: '%PDF-1.4 engagement')),
        SharedItem.file(folders.shared('blank.pdf', content: '')),
        SharedItem.file(folders.shared('setup.exe')),
      ]);
      await settle(tester);

      expect(find.text('Send to a matter'), findsOneWidget);
      expect(find.text('1 file to add. 2 files cannot be added.'), findsOneWidget);
      expect(find.text('Engagement letter.pdf'), findsOneWidget);
      expect(find.text('blank.pdf is empty'), findsOneWidget);
      expect(find.text('setup.exe is not a file type CouncilGPT can read'), findsOneWidget);
      // Most recent activity first.
      final aurora = tester.getTopLeft(find.byKey(const ValueKey('share-matter-m1'))).dy;
      final halden = tester.getTopLeft(find.byKey(const ValueKey('share-matter-m2'))).dy;
      expect(aurora, lessThan(halden));
      expect(rig.requests, isEmpty, reason: 'nothing is sent before a matter is chosen');

      await tester.tap(find.byKey(const ValueKey('share-matter-m1')));
      await settle(tester);

      final uploads = rig.requests.where((r) => r.$1 == 'POST' && r.$2 == '/api/os/matters/m1/sources').toList();
      expect(uploads, hasLength(1));
      final body = uploads.single.$3! as String;
      expect(body, contains('filename="Engagement letter.pdf"'));
      expect(body, contains('%PDF-1.4 engagement'));
      expect(body, isNot(contains('blank.pdf')));
      expect(body, isNot(contains('setup.exe')));
      expect(rig.location, '/matters/m1?tab=documents');
      expect(find.text('1 document added to Project Aurora.'), findsOneWidget);
      // Uploaded: the app's copy is gone too.
      expect(folders.copies(), isEmpty);
      expect(rig.container.read(shareInboxProvider), isNull);
    });

    testWidgets('new_matter_option_carries_files', (tester) async {
      final rig = await open(tester);
      source.share([SharedItem.file(folders.shared('Engagement letter.txt', content: 'We act for Halden Systems.'))]);
      await settle(tester);

      await tester.tap(find.byKey(const Key('share-new-matter')));
      await settle(tester);

      expect(find.byType(NewMatterScreen, skipOffstage: false), findsOneWidget);
      expect(find.byType(IntakePage), findsOneWidget, reason: 'Lisa reads them, as with "Add documents"');
      final read = rig.requests.firstWhere((r) => r.$2 == '/api/os/intake/read');
      expect(read.$3, contains('filename="Engagement letter.txt"'));
      expect(read.$3, contains('We act for Halden Systems.'));
      expect(rig.container.read(newMatterProvider).draft.files.map((f) => f.name), ['Engagement letter.txt']);
      expect(rig.requests.where((r) => r.$2.endsWith('/sources')), isEmpty, reason: 'they join the matter once it is opened');
      // Lisa's read of them (after intake's pause) finishes before the test ends.
      await tester.pump(const Duration(seconds: 2));
      await settle(tester);
    });

    testWidgets('search narrows the matters; only lawyers start a new matter', (tester) async {
      await open(tester, role: 'paralegal');
      source.share([SharedItem.file(folders.shared('Lease.pdf'))]);
      await settle(tester);
      expect(find.byKey(const Key('share-new-matter')), findsNothing);
      await tester.enterText(find.byKey(const Key('share-search')), 'halden');
      await tester.pump();
      expect(find.byKey(const ValueKey('share-matter-m1')), findsNothing);
      expect(find.byKey(const ValueKey('share-matter-m2')), findsOneWidget);
      await tester.enterText(find.byKey(const Key('share-search')), 'nothing like this');
      await tester.pump();
      expect(find.text('No matters match.'), findsOneWidget);
    });

    testWidgets('when nothing can go, the sheet says why and closes without sending', (tester) async {
      final rig = await open(tester);
      source.share([SharedItem.file(folders.shared('archive.zip'))]);
      await settle(tester);
      expect(find.text('This file cannot be added to a matter.'), findsOneWidget);
      expect(find.text('archive.zip is not a file type CouncilGPT can read'), findsOneWidget);
      expect(find.byKey(const Key('share-matters')), findsNothing);
      await tester.tap(find.text('Close'));
      await settle(tester);
      expect(find.text('Send to a matter'), findsNothing);
      expect(rig.requests, isEmpty);
      expect(rig.container.read(shareInboxProvider), isNull);
    });

    testWidgets('dismissing the sheet sends nothing and deletes the copies', (tester) async {
      final rig = await open(tester);
      source.share([SharedItem.file(folders.shared('Lease.pdf'))]);
      await settle(tester);
      expect(folders.copies(), hasLength(1));
      await tester.tapAt(const Offset(20, 20));
      await settle(tester);
      expect(find.text('Send to a matter'), findsNothing);
      expect(rig.requests, isEmpty);
      expect(folders.copies(), isEmpty);
    });

    testWidgets('a share that arrives signed out waits for sign-in', (tester) async {
      final rig = await open(tester, signedIn: false);
      source.share([SharedItem.file(folders.shared('Lease.pdf'))]);
      await settle(tester);
      expect(find.text('Send to a matter'), findsNothing);
      rig.store.save(fakeJwt(), RecordModel.fromJson(userJson()));
      await settle(tester);
      expect(find.text('Send to a matter'), findsOneWidget);
      expect(find.text('Lease.pdf'), findsOneWidget);
    });
    testWidgets('a new matter already under way is discarded only when the lawyer says so', (tester) async {
      final rig = await open(tester);
      rig.router.go('/matters/new');
      await tester.pumpAndSettle();
      await tester.enterText(find.descendant(of: find.byKey(const Key('new-matter-name')), matching: find.byType(TextField)), 'Aurora acquisition');
      await tester.pump();

      source.share([SharedItem.file(folders.shared('Engagement letter.txt', content: 'We act for Halden Systems.'))]);
      await settle(tester);
      await tester.tap(find.byKey(const Key('share-new-matter')));
      await settle(tester);
      expect(find.text('Discard the draft in progress?'), findsOneWidget);

      // A second share while the question is open joins the first; no sheet stacks on the dialog.
      source.share([SharedItem.file(folders.shared('Side letter.pdf'))]);
      await settle(tester);
      expect(find.text('Send to a matter'), findsNothing);
      expect(find.text('Discard the draft in progress?'), findsOneWidget);

      // Keep: the draft stays as it was and the files are offered again.
      await tester.tap(find.byKey(const Key('share-keep-draft')));
      await settle(tester);
      expect(rig.container.read(newMatterProvider).draft.name, 'Aurora acquisition');
      expect(find.text('Send to a matter'), findsOneWidget);
      expect(find.text('2 files to add.'), findsOneWidget);
      expect(rig.requests.where((r) => r.$2 == '/api/os/intake/read'), isEmpty);

      // Discard: a fresh form that starts from the files.
      await tester.tap(find.byKey(const Key('share-new-matter')));
      await settle(tester);
      await tester.tap(find.byKey(const Key('share-discard-draft')));
      await settle(tester);
      await tester.pump(const Duration(seconds: 2));
      await settle(tester);
      expect(find.byType(IntakePage), findsOneWidget);
      final draft = rig.container.read(newMatterProvider).draft;
      expect(draft.name, isNot('Aurora acquisition'));
      expect(draft.files.map((f) => f.name), ['Engagement letter.txt', 'Side letter.pdf']);
      expect(rig.requests.where((r) => r.$2 == '/api/os/intake/read'), hasLength(2));
    });

    testWidgets('on a small phone with the keyboard up the sheet folds the file list and does not overflow', (tester) async {
      await open(tester, size: const Size(320, 568));
      source.share([
        SharedItem.file(folders.shared('Engagement letter.pdf')),
        SharedItem.file(folders.shared('Side letter.pdf')),
        SharedItem.file(folders.shared('Disclosure schedule.pdf')),
        SharedItem.file(folders.shared('archive.zip')),
        SharedItem.file(folders.shared('setup.exe')),
      ]);
      await settle(tester, until: find.textContaining('cannot be added'));
      expect(find.text('Send to a matter'), findsOneWidget);
      expect(find.byKey(const Key('share-files')), findsOneWidget);

      await tester.tap(find.byKey(const Key('share-search')));
      tester.view.viewInsets = const FakeViewPadding(bottom: 260);
      addTearDown(tester.view.resetViewInsets);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byKey(const Key('share-files')), findsNothing, reason: 'the names fold away while searching');
      expect(find.text('3 files to add. 2 files cannot be added.'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('share-search')), 'aurora');
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byKey(const ValueKey('share-matter-m1')), findsOneWidget);

      // The keyboard is put away: the search lets go and the file names come back.
      await tester.enterText(find.byKey(const Key('share-search')), '');
      tester.view.resetViewInsets();
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('share-files')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
    testWidgets('the same file shared twice, one after the other, is two shares', (tester) async {
      final rig = await open(tester);
      for (var round = 1; round <= 2; round++) {
        // Android copies every share to the same cache name; the extension's
        // too-large and text items repeat their text exactly too.
        source.share([SharedItem.file(folders.shared('Lease.pdf', content: 'lease $round'))]);
        await settle(tester, until: find.text('Send to a matter'));
        expect(find.text('Send to a matter'), findsOneWidget, reason: 'round $round');
        expect(find.text('Lease.pdf'), findsOneWidget);
        await tester.tap(find.byKey(const ValueKey('share-matter-m1')));
        await settle(tester);
        rig.router.go('/today');
        await tester.pumpAndSettle();
      }
      final uploads = rig.requests.where((r) => r.$2 == '/api/os/matters/m1/sources').toList();
      expect(uploads, hasLength(2));
      expect(uploads[0].$3, contains('lease 1'));
      expect(uploads[1].$3, contains('lease 2'));
    });
  });
}
