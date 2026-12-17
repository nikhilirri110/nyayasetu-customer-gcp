import 'dart:io';

import 'package:councilgpt_os/core/files/pickers.dart';
import 'package:cunning_document_scanner/cunning_document_scanner.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'png.dart';

class _FakeBackend implements PickerBackend {
  List<PickedPath> files = const [];
  List<PickedPath> photos = const [];
  PickedPath? shot;
  List<String>? pages;
  Object? failWith;
  var released = 0;

  @override
  Future<List<PickedPath>> pickFiles() async {
    if (failWith != null) throw failWith!;
    return files;
  }

  @override
  Future<List<PickedPath>> pickPhotos() async {
    if (failWith != null) throw failWith!;
    return photos;
  }

  @override
  Future<PickedPath?> takePhoto() async {
    if (failWith != null) throw failWith!;
    return shot;
  }

  @override
  Future<List<String>?> scanPages() async {
    if (failWith != null) throw failWith!;
    return pages;
  }

  @override
  Future<void> releaseScan() async => released++;
}

/// Counts the pages of a PDF the way a reader would: the page tree says how many.
int _pdfPages(List<int> bytes) {
  final text = String.fromCharCodes(bytes);
  final m = RegExp(r'/Count (\d+)').firstMatch(text);
  return int.parse(m!.group(1)!);
}

void main() {
  late Directory tmp;
  final noon = DateTime(2026, 10, 18, 14, 32);

  setUp(() => tmp = Directory.systemTemp.createTempSync('pickers_test_'));
  tearDown(() => tmp.deleteSync(recursive: true));

  Pickers pickers(_FakeBackend b) => Pickers(backend: b, scratch: () async => tmp, now: () => noon);

  String writePage(String name, int w, int h) {
    final f = File('${tmp.path}/$name')..writeAsBytesSync(pngBytes(w, h));
    return f.path;
  }

  group('scanner', () {
    test('scan_produces_one_pdf', () async {
      final backend = _FakeBackend()..pages = [writePage('a.png', 20, 30), writePage('b.png', 30, 20), writePage('c.png', 20, 30)];

      final out = await pickers(backend).scan();

      // Three pages, ONE file, named for the moment it was scanned.
      expect(out, hasLength(1));
      expect(out.single.name, 'Scan 18 Oct 2026 14.32.pdf');
      expect(out.single.path, isNotNull);
      final bytes = File(out.single.path!).readAsBytesSync();
      expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
      expect(_pdfPages(bytes), 3);
      // The scanner is told it can throw its page pictures away.
      expect(backend.released, 1);
    });

    test('a page keeps the shape of its picture', () async {
      final backend = _FakeBackend()..pages = [writePage('wide.png', 40, 20)];
      final out = await pickers(backend).scan();
      final text = String.fromCharCodes(File(out.single.path!).readAsBytesSync());
      // 595.28 wide, half as tall.
      expect(text, contains('/MediaBox[0 0 595.28 297.64]'));
    });

    test('cancelling gives nothing and leaves nothing behind', () async {
      final backend = _FakeBackend()..pages = null;
      expect(await pickers(backend).scan(), isEmpty);
      expect(tmp.listSync().whereType<Directory>(), isEmpty);
      backend.pages = [];
      expect(await pickers(backend).scan(), isEmpty);
    });

    test('a refused camera says how to allow it', () async {
      final backend = _FakeBackend()..failWith = const CunningDocumentScannerException('no', code: 'permission_denied');
      await expectLater(
        pickers(backend).scan(),
        throwsA(isA<PickerFailure>().having((e) => e.message, 'message', allOf(contains('camera'), contains('Settings')))),
      );
    });

    test('any other failure from the scanner is a plain message too, never a raw error', () async {
      for (final e in <Object>[PlatformException(code: 'boom'), StateError('x'), ArgumentError('y'), const FileSystemException('z')]) {
        final backend = _FakeBackend()..failWith = e;
        await expectLater(
          pickers(backend).scan(),
          throwsA(isA<PickerFailure>().having((f) => f.message, 'message', 'The scanner could not start. Try again.')),
          reason: '$e',
        );
      }
    });

    test('a page that is not a picture fails with plain words, not a stack trace', () async {
      final bad = File('${tmp.path}/bad.png')..writeAsStringSync('not an image');
      final backend = _FakeBackend()..pages = [bad.path];
      await expectLater(pickers(backend).scan(), throwsA(isA<PickerFailure>().having((e) => e.message, 'message', contains('PDF'))));
    });
  });

  group('photos and camera', () {
    test('photos are named for the moment and keep their order', () async {
      final backend = _FakeBackend()
        ..photos = [
          const PickedPath(path: '/x/image_picker_AAA.jpg', name: 'image_picker_AAA.jpg'),
          const PickedPath(path: '/x/image_picker_BBB.PNG', name: 'image_picker_BBB.PNG'),
        ];
      final out = await pickers(backend).photos();
      expect([for (final f in out) f.name], ['Photo 18 Oct 2026 14.32 1.jpg', 'Photo 18 Oct 2026 14.32 2.png']);
      expect([for (final f in out) f.path], ['/x/image_picker_AAA.jpg', '/x/image_picker_BBB.PNG']);
    });

    test('one photo gets no number', () async {
      final backend = _FakeBackend()..shot = const PickedPath(path: '/x/shot', name: 'shot');
      final out = await pickers(backend).camera();
      expect(out.single.name, 'Photo 18 Oct 2026 14.32.jpg');
    });

    test('cancelling the camera gives nothing', () async {
      expect(await pickers(_FakeBackend()).camera(), isEmpty);
      expect(await pickers(_FakeBackend()).photos(), isEmpty);
    });

    test('camera access refused is explained', () async {
      final backend = _FakeBackend()..failWith = PlatformException(code: 'camera_access_denied');
      await expectLater(pickers(backend).camera(), throwsA(isA<PickerFailure>().having((e) => e.message, 'message', contains('Settings'))));
    });

    test('photo library access refused is explained', () async {
      final backend = _FakeBackend()..failWith = PlatformException(code: 'photo_access_denied');
      await expectLater(pickers(backend).photos(), throwsA(isA<PickerFailure>().having((e) => e.message, 'message', contains('photos'))));
    });
  });

  group('files', () {
    test('keeps the name each file came with', () async {
      final backend = _FakeBackend()
        ..files = [
          const PickedPath(path: '/cache/1/SPA.docx', name: 'SPA.docx'),
          const PickedPath(path: '/cache/2/notes.txt', name: 'notes.txt'),
        ];
      final out = await pickers(backend).files();
      expect([for (final f in out) f.name], ['SPA.docx', 'notes.txt']);
    });

    test('a picker that breaks reads as a plain message', () async {
      final backend = _FakeBackend()..failWith = StateError('boom');
      await expectLater(pickers(backend).files(), throwsA(isA<PickerFailure>()));
    });
  });
}
