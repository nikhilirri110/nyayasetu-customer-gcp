import 'dart:io';

import 'package:councilgpt_os/core/files/temp_files.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import 'pb_client_test.dart' show FakeSecrets, fakeJwt;

Directory _folder(Directory root, String name, {Duration age = Duration.zero}) {
  final d = Directory('${root.path}/$name')..createSync();
  File('${d.path}/deed.pdf').writeAsStringSync('x');
  if (age > Duration.zero) {
    // Directories cannot be re-dated from Dart; `touch -t` takes local time as YYYYMMDDhhmm.
    final t = DateTime.now().subtract(age);
    String two(int n) => n.toString().padLeft(2, '0');
    final stamp = '${t.year}${two(t.month)}${two(t.day)}${two(t.hour)}${two(t.minute)}';
    final r = Process.runSync('touch', ['-t', stamp, d.path]);
    expect(r.exitCode, 0, reason: '${r.stderr}');
  }
  return d;
}

void main() {
  late Directory temp;
  setUp(() => temp = Directory.systemTemp.createTempSync('temp_files_test_'));
  tearDown(() => temp.deleteSync(recursive: true));

  group('purgeDownloads', () {
    test('removes only download folders older than the cut-off', () async {
      final old = _folder(temp, '${downloadFolderPrefix}old', age: const Duration(hours: 2));
      final fresh = _folder(temp, '${downloadFolderPrefix}fresh', age: const Duration(minutes: 5));
      final other = _folder(temp, 'something_else', age: const Duration(hours: 5));

      await purgeDownloads(temp, olderThan: downloadMaxAge);

      expect(old.existsSync(), isFalse);
      expect(fresh.existsSync(), isTrue, reason: 'opened a few minutes ago');
      expect(other.existsSync(), isTrue, reason: 'not ours');
    });

    test('with no cut-off removes every download folder, and leaves other files alone', () async {
      final a = _folder(temp, '${downloadFolderPrefix}a');
      final b = _folder(temp, '${downloadFolderPrefix}b', age: const Duration(hours: 3));
      final stray = File('${temp.path}/${downloadFolderPrefix}file')..writeAsStringSync('not a folder');

      await purgeDownloads(temp);

      expect(a.existsSync(), isFalse);
      expect(b.existsSync(), isFalse);
      expect(stray.existsSync(), isTrue);
    });

    test('also removes the pickers\' copies of chosen files, and nothing else that is loose in the temporary folder', () async {
      // iPhone: <tmp>/<uuid>/<name> and <tmp>/image_picker_<id>.<ext>. Android: <cache>/file_picker/<time>/<name>.
      final fromFiles = _folder(temp, '3F2504E0-4F89-41D3-9A0C-0305E82C3301');
      final lowerUuid = _folder(temp, '3f2504e0-4f89-41d3-9a0c-0305e82c3302');
      final androidPicker = _folder(temp, 'file_picker');
      final photo = File('${temp.path}/image_picker_AB12.jpg')..writeAsStringSync('x');
      final notUuid = _folder(temp, '3f2504e0-4f89-41d3-9a0c');
      final other = File('${temp.path}/flutter_something.tmp')..writeAsStringSync('x');
      final otherDir = _folder(temp, 'sqflite');

      await purgeDownloads(temp);

      for (final gone in [fromFiles, lowerUuid, androidPicker]) {
        expect(gone.existsSync(), isFalse, reason: gone.path);
      }
      expect(photo.existsSync(), isFalse);
      expect(notUuid.existsSync(), isTrue);
      expect(other.existsSync(), isTrue);
      expect(otherDir.existsSync(), isTrue);
    });

    test('picker copies obey the cut-off like downloads do', () async {
      final old = _folder(temp, '3f2504e0-4f89-41d3-9a0c-0305e82c3303', age: const Duration(hours: 2));
      final fresh = _folder(temp, '3f2504e0-4f89-41d3-9a0c-0305e82c3304');
      await purgeDownloads(temp, olderThan: downloadMaxAge);
      expect(old.existsSync(), isFalse);
      expect(fresh.existsSync(), isTrue);
    });

    test('a missing temporary folder is not an error', () async {
      await purgeDownloads(Directory('${temp.path}/nope'));
    });
  });

  group('scratchRootsProvider', () {
    test('covers the downloads folder and the process\'s own temporary folder (different places on iPhone)', () async {
      final container = ProviderContainer(overrides: [tempDirectoryProvider.overrideWithValue(() async => temp)]);
      addTearDown(container.dispose);
      final roots = await container.read(scratchRootsProvider)();
      expect([for (final r in roots) r.path], [temp.path, Directory.systemTemp.path]);

      final same = ProviderContainer(overrides: [tempDirectoryProvider.overrideWithValue(() async => Directory.systemTemp)]);
      addTearDown(same.dispose);
      expect((await same.read(scratchRootsProvider)()).length, 1, reason: 'one folder is not listed twice');
    });
  });

  group('deleteScratchCopy', () {
    test('deletes a file inside a root and its emptied folder, but never the root', () async {
      final dir = Directory('${temp.path}/abc')..createSync();
      final f = File('${dir.path}/deed.pdf')..writeAsStringSync('x');
      await deleteScratchCopy(f.path, [temp]);
      expect(f.existsSync(), isFalse);
      expect(dir.existsSync(), isFalse);
      expect(temp.existsSync(), isTrue);
    });

    test('a file straight in a root goes without touching the root; a folder with other files stays', () async {
      final loose = File('${temp.path}/image_picker_1.jpg')..writeAsStringSync('x');
      await deleteScratchCopy(loose.path, [temp]);
      expect(loose.existsSync(), isFalse);
      expect(temp.existsSync(), isTrue);

      final dir = Directory('${temp.path}/two')..createSync();
      final a = File('${dir.path}/a.pdf')..writeAsStringSync('x');
      final b = File('${dir.path}/b.pdf')..writeAsStringSync('x');
      await deleteScratchCopy(a.path, [temp]);
      expect(a.existsSync(), isFalse);
      expect(b.existsSync(), isTrue);
      expect(dir.existsSync(), isTrue);
    });

    test('a file outside every root is left alone, including one that only shares the root\'s name', () async {
      final elsewhere = Directory.systemTemp.createTempSync('elsewhere_');
      addTearDown(() => elsewhere.deleteSync(recursive: true));
      final f = File('${elsewhere.path}/mine.pdf')..writeAsStringSync('x');
      await deleteScratchCopy(f.path, [temp]);
      expect(f.existsSync(), isTrue);

      final sibling = Directory('${temp.path}_sibling')..createSync();
      addTearDown(() => sibling.deleteSync(recursive: true));
      final g = File('${sibling.path}/x.pdf')..writeAsStringSync('x');
      await deleteScratchCopy(g.path, [temp]);
      expect(g.existsSync(), isTrue);
    });

    test('a file that is already gone is not an error', () async {
      await deleteScratchCopy('${temp.path}/nope/gone.pdf', [temp]);
    });
  });

  group('downloadCleanupProvider', () {
    test('clears old downloads on start and all of them when the session ends', () async {
      final old = _folder(temp, '${downloadFolderPrefix}old', age: const Duration(hours: 2));
      final fresh = _folder(temp, '${downloadFolderPrefix}fresh');
      final store = await SecureAuthStore.open(FakeSecrets(), site: Site.us.baseUrl);
      store.save(fakeJwt(), RecordModel.fromJson({'id': 'u1', 'collectionName': 'users'}));
      final container = ProviderContainer(
        overrides: [
          authStoreProvider.overrideWithValue(store),
          scratchRootsProvider.overrideWithValue(() async => [temp]),
        ],
      );
      addTearDown(container.dispose);

      container.read(downloadCleanupProvider);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(old.existsSync(), isFalse);
      expect(fresh.existsSync(), isTrue);

      store.clear();
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(fresh.existsSync(), isFalse, reason: 'signing out leaves no document behind');
    });

    test('a phone whose temporary folders cannot be found is not an error, and the next sign-out still clears', () async {
      final fresh = _folder(temp, '${downloadFolderPrefix}fresh');
      var calls = 0;
      final store = await SecureAuthStore.open(FakeSecrets(), site: Site.us.baseUrl);
      store.save(fakeJwt(), RecordModel.fromJson({'id': 'u1', 'collectionName': 'users'}));
      final container = ProviderContainer(
        overrides: [
          authStoreProvider.overrideWithValue(store),
          scratchRootsProvider.overrideWithValue(() async {
            if (calls++ == 0) throw const FileSystemException('not yet');
            return [temp];
          }),
        ],
      );
      addTearDown(container.dispose);
      container.read(downloadCleanupProvider);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      store.clear();
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(fresh.existsSync(), isFalse);
    });
  });
}
