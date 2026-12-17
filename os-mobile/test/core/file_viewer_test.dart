import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/files/opener.dart';
import 'package:councilgpt_os/ui/file_viewer.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';

import '../app_fonts.dart';
import '../ui/harness.dart';
import 'png.dart';

OsFileOpener _opener({
  required String stored,
  required String filename,
  ViewInApp? viewInApp,
  List<String>? opened,
  List<String>? requests,
}) {
  final client = MockClient((req) async {
    requests?.add('${req.method} ${req.url.path}');
    if (req.url.path == '/pb/api/collections/sources/records/s1') {
      return http.Response(
        jsonEncode({'id': 's1', 'collectionId': 'csrc', 'collectionName': 'sources', 'file': stored, 'filename': filename}),
        200,
      );
    }
    if (req.url.path == '/pb/api/files/token') return http.Response(jsonEncode({'token': 'file-token'}), 200);
    if (req.url.path.startsWith('/pb/api/files/csrc/s1/')) return http.Response('BYTES', 200);
    return http.Response('{}', 404);
  });
  return OsFileOpener(
    pb: PocketBase('https://site.test/pb', httpClientFactory: () => client),
    api: OsApi(
      baseUrl: 'https://site.test',
      client: client,
      token: () => 't',
      refresh: () async => true,
      onSignedOut: () {},
      tempDir: () async => Directory.systemTemp.createTempSync('viewer_test_'),
    ),
    open: (path) async {
      opened?.add(path);
      return OpenOutcome.opened;
    },
    viewInApp: viewInApp,
  );
}

void main() {
  setUpAll(loadAppFonts);

  group('which files open in the app', () {
    test('PDFs and photos do; Word, Excel, email and the rest go to the phone', () {
      expect(viewerKindOf('Lease.pdf'), ViewerKind.pdf);
      expect(viewerKindOf('SCAN.PDF'), ViewerKind.pdf);
      for (final n in ['a.png', 'a.JPG', 'a.jpeg', 'a.gif', 'a.webp', 'a.bmp']) {
        expect(viewerKindOf(n), ViewerKind.image, reason: n);
      }
      for (final n in ['a.docx', 'a.xlsx', 'a.eml', 'a.msg', 'a.pptx', 'a.heic', 'a.tiff', 'a.txt', 'noextension', 'pdf']) {
        expect(viewerKindOf(n), isNull, reason: n);
      }
    });
  });

  group('opener', () {
    test('a PDF opens in the app, under the name it came in with, and not in another app', () async {
      final shown = <(String, ViewerKind)>[];
      final opened = <String>[];
      final opener = _opener(
        stored: 'lease_x9.pdf',
        filename: 'Harbor Lease.pdf',
        opened: opened,
        viewInApp: (file, name, kind) async {
          shown.add((name, kind));
          expect(file.existsSync(), isTrue);
          addTearDown(() => file.parent.deleteSync(recursive: true));
          return true;
        },
      );
      expect(await opener.openSource('s1'), OpenOutcome.opened);
      expect(shown, [('Harbor Lease.pdf', ViewerKind.pdf)]);
      expect(opened, isEmpty);
    });

    test('a photo opens in the app', () async {
      final shown = <ViewerKind>[];
      final opener = _opener(
        stored: 'p_1.jpg',
        filename: 'Exhibit 4.jpg',
        viewInApp: (file, name, kind) async {
          shown.add(kind);
          addTearDown(() => file.parent.deleteSync(recursive: true));
          return true;
        },
      );
      await opener.openSource('s1');
      expect(shown, [ViewerKind.image]);
    });

    test('Word, Excel and email go to the phone (Quick Look, or the app picked on Android)', () async {
      for (final name in ['SPA.docx', 'Cap table.xlsx', 'Re Offer.eml', 'Deck.pptx']) {
        final opened = <String>[];
        var viewed = false;
        final opener = _opener(stored: 'stored_$name', filename: name, opened: opened, viewInApp: (f, n, k) async => viewed = true);
        expect(await opener.openSource('s1'), OpenOutcome.opened, reason: name);
        addTearDown(() => File(opened.single).parent.deleteSync(recursive: true));
        expect(opened.single.endsWith(name), isTrue, reason: name);
        expect(viewed, isFalse, reason: name);
      }
    });

    test('when there is nowhere to show a PDF in the app it goes to the phone', () async {
      final opened = <String>[];
      final opener = _opener(stored: 'a.pdf', filename: 'a.pdf', opened: opened, viewInApp: (f, n, k) async => false);
      await opener.openSource('s1');
      addTearDown(() => File(opened.single).parent.deleteSync(recursive: true));
      expect(opened, hasLength(1));
    });

    test('a protected file address on this site opens with the name given; any other site is refused', () async {
      final shown = <String>[];
      final opener = _opener(
        stored: 'x',
        filename: 'x',
        viewInApp: (file, name, kind) async {
          shown.add(name);
          addTearDown(() => file.parent.deleteSync(recursive: true));
          return true;
        },
      );
      await opener.openUrl(Uri.parse('https://site.test/pb/api/files/csrc/s1/stored.pdf?token=t'), name: 'Order.pdf');
      expect(shown, ['Order.pdf']);
      await expectLater(
        opener.openUrl(Uri.parse('https://evil.test/pb/api/files/csrc/s1/stored.pdf'), name: 'Order.pdf'),
        throwsArgumentError,
      );
    });
  });

  group('viewer screen', () {
    Widget screen({
      ViewerKind kind = ViewerKind.pdf,
      String path = '/tmp/none.pdf',
      PdfPaneBuilder? pdf,
      ShareFile? share,
      Future<void> Function()? elsewhere,
    }) => themed(
      FileViewerScreen(
        path: path,
        name: 'Harbor Lease.pdf',
        kind: kind,
        pdfBuilder: pdf ?? (context, path, {required onPage, required onCount, required onError}) => const SizedBox(),
        share: share ?? (p, n, {origin}) async {},
        openElsewhere: elsewhere,
      ),
      scaffold: false,
    );

    testWidgets('a PDF says which page you are on, and updates as you move', (tester) async {
      usePhone(tester);
      late void Function(int) page;
      late void Function(int) count;
      await tester.pumpWidget(
        screen(
          pdf: (context, path, {required onPage, required onCount, required onError}) {
            page = onPage;
            count = onCount;
            return const ColoredBox(color: Colors.white);
          },
        ),
      );
      expect(find.text('Harbor Lease.pdf'), findsOneWidget);
      // One page needs no counter.
      count(1);
      await tester.pump();
      expect(find.textContaining('Page '), findsNothing);

      count(12);
      page(1);
      await tester.pump();
      expect(find.text('Page 1 of 12'), findsOneWidget);
      page(7);
      await tester.pump();
      expect(find.text('Page 7 of 12'), findsOneWidget);
    });

    testWidgets('Share hands the file to the phone with its name, from the Share button (the iPad popover points there)', (tester) async {
      usePhone(tester);
      final shared = <(String, String, Rect?)>[];
      await tester.pumpWidget(screen(share: (p, n, {origin}) async => shared.add((p, n, origin))));
      await tester.tap(find.byTooltip('Share'));
      await tester.pump();
      expect(shared.single.$1, '/tmp/none.pdf');
      expect(shared.single.$2, 'Harbor Lease.pdf');
      expect(shared.single.$3!.contains(tester.getCenter(find.byTooltip('Share'))), isTrue);
    });

    testWidgets('a share that fails says so', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(screen(share: (p, n, {origin}) async => throw StateError('no')));
      await tester.tap(find.byTooltip('Share'));
      await tester.pump();
      expect(find.text('Could not share this file.'), findsOneWidget);
    });

    testWidgets('a PDF that cannot be drawn offers the phone\'s own viewer', (tester) async {
      usePhone(tester);
      late void Function(Object) fail;
      var elsewhere = 0;
      await tester.pumpWidget(
        screen(
          elsewhere: () async => elsewhere++,
          pdf: (context, path, {required onPage, required onCount, required onError}) {
            fail = onError;
            return const SizedBox();
          },
        ),
      );
      fail(StateError('bad pdf'));
      await tester.pump();
      expect(find.text("This file can't be shown here"), findsOneWidget);
      await tester.tap(find.text('Open in another app'));
      expect(elsewhere, 1);
    });

    testWidgets('a photo shows and can be zoomed', (tester) async {
      usePhone(tester);
      final dir = Directory.systemTemp.createTempSync('viewer_img_');
      addTearDown(() => dir.deleteSync(recursive: true));
      final png = File('${dir.path}/p.png')..writeAsBytesSync(pngBytes(8, 8));
      await tester.pumpWidget(screen(kind: ViewerKind.image, path: png.path));
      await tester.pump();
      expect(find.byType(InteractiveViewer), findsOneWidget);
      expect(tester.widget<InteractiveViewer>(find.byType(InteractiveViewer)).maxScale, greaterThan(1));
      expect(find.byType(Image), findsOneWidget);
    });
  });
}
