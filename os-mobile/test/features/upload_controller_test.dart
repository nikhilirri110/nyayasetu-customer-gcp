import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/files/temp_files.dart' show scratchRootsProvider;
import 'package:councilgpt_os/features/documents/upload_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// What one request carried: method, path and the file names in its multipart body.
class _Seen {
  _Seen(this.method, this.path, this.files, this.fields, this.fileField);

  final String method;
  final String path;
  final List<String> files;
  final Map<String, String> fields;
  final String fileField;
}

void main() {
  late Directory tmp;

  /// Where the phone's pickers leave their copies: the only place the app deletes from.
  late Directory cache;
  late ProviderContainer container;
  late List<_Seen> seen;

  /// Scripts the server: [respond] sees each request and answers (status, body).
  void rig(Future<(int, Object)> Function(_Seen) respond) {
    seen = [];
    container = ProviderContainer(
      overrides: [
        scratchRootsProvider.overrideWithValue(() async => [cache]),
        osApiProvider.overrideWithValue(
          OsApi(
            baseUrl: 'https://site.test',
            client: MockClient.streaming((req, stream) async {
              final body = latin1.decode(await stream.toBytes());
              final files = RegExp(r'name="(files|file)"; filename="([^"]*)"').allMatches(body).map((m) => m.group(2)!).toList();
              final field = RegExp(r'name="(files|file)"; filename=').firstMatch(body)?.group(1) ?? '';
              final fields = {for (final m in RegExp(r'name="(folder|origin)"\r\n\r\n([^\r]*)').allMatches(body)) m.group(1)!: m.group(2)!};
              final s = _Seen(req.method, req.url.path, files, fields, field);
              seen.add(s);
              final (status, json) = await respond(s);
              return http.StreamedResponse(
                Stream.value(utf8.encode(jsonEncode(json))),
                status,
                headers: {'content-type': 'application/json'},
              );
            }),
            token: () => 't',
            refresh: () async => true,
            onSignedOut: () {},
          ),
        ),
      ],
    );
    addTearDown(container.dispose);
  }

  UploadFile file(String name, {int bytes = 12}) {
    final f = File('${tmp.path}/$name')..writeAsBytesSync(List<int>.filled(bytes, 65));
    return UploadFile(name: name, path: f.path);
  }

  UploadController controller() => container.read(uploadControllerProvider.notifier);
  List<UploadItem> items() => container.read(uploadControllerProvider);
  UploadItem item(String name) => items().firstWhere((i) => i.name == name);

  /// A copy the way a picker leaves it: `<cache>/<folder>/<name>`.
  UploadFile copy(String name, {String folder = 'f1', int bytes = 12}) {
    final dir = Directory('${cache.path}/$folder')..createSync(recursive: true);
    final f = File('${dir.path}/$name')..writeAsBytesSync(List<int>.filled(bytes, 65));
    return UploadFile(name: name, path: f.path);
  }

  setUp(() {
    tmp = Directory.systemTemp.createTempSync('upload_test_');
    cache = Directory('${tmp.path}/cache')..createSync();
  });
  tearDown(() => tmp.deleteSync(recursive: true));

  test('batch_upload_skips_invalid_files_with_reasons', () async {
    rig(
      (s) async => (
        200,
        {
          'created': ['d1', 'd2'],
        },
      ),
    );
    final big = File('${tmp.path}/huge.pdf')..createSync();
    final raf = big.openSync(mode: FileMode.write)..truncateSync(maxSourceBytesPlusOne);
    raf.closeSync();

    final created = await controller().upload('m1', [
      file('Share Purchase Agreement.pdf'),
      file('installer.exe'),
      file('empty.pdf', bytes: 0),
      UploadFile(name: 'huge.pdf', path: big.path),
      file('Side letter.docx'),
      UploadFile(name: 'gone.pdf', path: '${tmp.path}/missing/gone.pdf'),
    ]);

    // Only the two good files crossed the network, in one request.
    expect(seen, hasLength(1));
    expect(seen.single.method, 'POST');
    expect(seen.single.path, '/api/os/matters/m1/sources');
    expect(seen.single.files, ['Share Purchase Agreement.pdf', 'Side letter.docx']);
    expect(seen.single.fields, {'folder': 'uploads', 'origin': 'upload'});
    expect(created, ['d1', 'd2']);

    // Each one that did not go says why, by name, in plain words.
    expect(item('installer.exe').status, UploadStatus.failed);
    expect(item('installer.exe').error, 'installer.exe is not a file type CouncilGPT can read');
    expect(item('empty.pdf').error, 'empty.pdf is empty');
    expect(item('huge.pdf').error, 'huge.pdf is larger than 50 MB');
    expect(item('gone.pdf').error, contains('could not be read'));
    expect(items().where((i) => i.status == UploadStatus.failed).every((i) => !i.retryable || i.name == 'gone.pdf'), isTrue);
    // The good ones are in, and know the document they became.
    expect(item('Share Purchase Agreement.pdf').status, UploadStatus.done);
    expect(item('Share Purchase Agreement.pdf').sourceId, 'd1');
    expect(item('Side letter.docx').sourceId, 'd2');
  });

  test('a folder and an origin are sent as given', () async {
    rig(
      (s) async => (
        200,
        {
          'created': ['d1'],
        },
      ),
    );
    await controller().upload('m1', [file('a.pdf')], folder: 'due-diligence', origin: 'intake');
    expect(seen.single.fields, {'folder': 'due-diligence', 'origin': 'intake'});
  });

  test('a big stack goes in batches of five', () async {
    var n = 0;
    rig(
      (s) async => (
        200,
        {
          'created': [for (final _ in s.files) 'd${n++}'],
        },
      ),
    );
    final created = await controller().upload('m1', [for (var i = 0; i < 7; i++) file('f$i.pdf')]);
    expect(seen.map((s) => s.files.length), [5, 2]);
    expect(created, hasLength(7));
  });

  test('when the server refuses a stack, each file is sent alone so the good ones still go', () async {
    rig((s) async {
      if (s.files.length > 1) return (400, {'error': 'bad.pdf: unsupported type'});
      return s.files.single == 'bad.pdf'
          ? (400, {'error': 'bad.pdf: unsupported type'})
          : (
              200,
              {
                'created': ['ok-${s.files.single}'],
              },
            );
    });
    final created = await controller().upload('m1', [file('one.pdf'), file('bad.pdf'), file('two.pdf')]);
    expect(seen.map((s) => s.files.length), [3, 1, 1, 1]);
    expect(created, ['ok-one.pdf', 'ok-two.pdf']);
    expect(item('bad.pdf').status, UploadStatus.failed);
    expect(item('bad.pdf').error, 'bad.pdf: unsupported type');
    expect(item('one.pdf').status, UploadStatus.done);
  });

  test('offline: every file in the batch fails with the reason, and each can be tried again', () async {
    var online = false;
    rig(
      (s) async => online
          ? (
              200,
              {
                'created': ['d9'],
              },
            )
          : throw http.ClientException('offline'),
    );
    await controller().upload('m1', [file('a.pdf')]);
    expect(item('a.pdf').status, UploadStatus.failed);
    expect(item('a.pdf').error, ApiError.offlineMessage);
    expect(item('a.pdf').retryable, isTrue);

    online = true;
    final id = await controller().retry(item('a.pdf').id);
    expect(id, 'd9');
    expect(item('a.pdf').status, UploadStatus.done);
    expect(item('a.pdf').error, isNull);
  });

  test('the monthly limit is reported as it is', () async {
    rig((s) async => (402, <String, Object>{}));
    await controller().upload('m1', [file('a.pdf')]);
    expect(item('a.pdf').error, ApiError.paymentMessage);
  });

  test('progress runs per file and ends at one', () async {
    rig(
      (s) async => (
        200,
        {
          'created': ['d1', 'd2'],
        },
      ),
    );
    final seenProgress = <double>[];
    container.listen(uploadControllerProvider, (_, next) {
      final a = next.where((i) => i.name == 'a.pdf');
      if (a.isNotEmpty) seenProgress.add(a.first.progress);
    });
    await controller().upload('m1', [file('a.pdf', bytes: 300000), file('b.pdf', bytes: 300000)]);
    expect(seenProgress.last, 1);
    expect(seenProgress, everyElement(inInclusiveRange(0, 1)));
    expect(item('a.pdf').status, UploadStatus.done);
  });

  test('clearing removes the finished rows and keeps the ones still going', () async {
    rig(
      (s) async => (
        200,
        {
          'created': ['d1'],
        },
      ),
    );
    await controller().upload('m1', [file('a.pdf'), file('b.exe')]);
    expect(items(), hasLength(2));
    await controller().dismissFinished('m1');
    expect(items(), isEmpty);
  });

  test('a scan taken for this upload is deleted once it is in', () async {
    rig(
      (s) async => (
        200,
        {
          'created': ['d1'],
        },
      ),
    );
    final dir = Directory('${cache.path}/os_download_scan_x')..createSync();
    final scan = File('${dir.path}/Scan 18 Oct 2026 14.32.pdf')..writeAsBytesSync([1, 2, 3]);
    await controller().upload('m1', [UploadFile(name: 'Scan 18 Oct 2026 14.32.pdf', path: scan.path)]);
    expect(dir.existsSync(), isFalse);
  });

  test('a scan that did not go is kept so it can be sent again', () async {
    rig((s) async => throw http.ClientException('offline'));
    final dir = Directory('${cache.path}/os_download_scan_y')..createSync();
    final scan = File('${dir.path}/Scan.pdf')..writeAsBytesSync([1, 2, 3]);
    await controller().upload('m1', [UploadFile(name: 'Scan.pdf', path: scan.path)]);
    expect(scan.existsSync(), isTrue);
    await controller().dismiss(item('Scan.pdf').id);
    expect(dir.existsSync(), isFalse);
  });

  group('copies the phone made', () {
    test('a picked file the phone copied is deleted once it is in, with its empty folder; a file anywhere else is left alone', () async {
      rig(
        (s) async => (
          200,
          {
            'created': ['d1', 'd2'],
          },
        ),
      );
      final copied = copy('Lease.pdf');
      final theirs = file('Own copy.pdf');
      await controller().upload('m1', [copied, theirs]);
      expect(File(copied.path!).existsSync(), isFalse);
      expect(File(copied.path!).parent.existsSync(), isFalse, reason: 'the folder the picker made goes too');
      expect(File(theirs.path!).existsSync(), isTrue, reason: 'not in the pickers\' folder: never ours to delete');
      expect(cache.existsSync(), isTrue, reason: 'the root itself stays');
    });

    test('a copy stays while its row can be tried again, and goes when the row is dismissed', () async {
      rig((s) async => throw http.ClientException('offline'));
      final copied = copy('Lease.pdf');
      await controller().upload('m1', [copied]);
      expect(File(copied.path!).existsSync(), isTrue);
      await controller().dismiss(item('Lease.pdf').id);
      expect(File(copied.path!).existsSync(), isFalse);
    });

    test('Clear deletes the copies of the files that did not go', () async {
      rig((s) async => throw http.ClientException('offline'));
      final copied = copy('Lease.pdf');
      await controller().upload('m1', [copied]);
      await controller().dismissFinished('m1');
      expect(File(copied.path!).existsSync(), isFalse);
    });

    test('a new batch that clears the last one\'s failed rows deletes their copies too; a question\'s files stay with it', () async {
      var offline = true;
      rig((s) async {
        if (offline) throw http.ClientException('offline');
        return (
          200,
          {
            'created': ['d1'],
          },
        );
      });
      final lost = copy('Lease.pdf');
      final asked = copy('For Lisa.pdf', folder: 'f2');
      await controller().uploadEach('m1', [asked], folder: 'lisa-chat', origin: chatUploadOrigin);
      await controller().upload('m1', [lost]);
      expect(File(asked.path!).existsSync(), isTrue);
      expect(File(lost.path!).existsSync(), isTrue);
      offline = false;
      await controller().upload('m1', [file('Next.pdf')]);
      expect(File(lost.path!).existsSync(), isFalse, reason: 'its row is gone, so is its copy');
      expect(File(asked.path!).existsSync(), isTrue, reason: 'the question being written still holds it, to send again');
    });

    test('a file turned down by the rules loses its copy when dismissed', () async {
      rig((s) async => (200, <String, Object>{}));
      final copied = copy('setup.exe');
      await controller().upload('m1', [copied]);
      expect(item('setup.exe').retryable, isFalse);
      await controller().dismiss(item('setup.exe').id);
      expect(File(copied.path!).existsSync(), isFalse);
    });

    test('a new version file is deleted whether it was sent, turned down or refused', () async {
      rig((s) async => (200, {'id': 'v2'}));
      final sent = copy('Agreement.docx', folder: 'a');
      await controller().uploadVersion('m1', 's1', sent);
      expect(File(sent.path!).existsSync(), isFalse);

      final wrongType = copy('Agreement.pdf', folder: 'b');
      await expectLater(controller().uploadVersion('m1', 's1', wrongType), throwsA(isA<UploadRejected>()));
      expect(File(wrongType.path!).existsSync(), isFalse);

      rig((s) async => (409, {'error': 'A newer version of this document already exists.'}));
      final refused = copy('Agreement.docx', folder: 'c');
      await expectLater(controller().uploadVersion('m1', 's1', refused), throwsA(isA<ApiError>()));
      expect(File(refused.path!).existsSync(), isFalse);
    });

    test('not being able to find the temporary folder never fails an upload that went', () async {
      rig(
        (s) async => (
          200,
          {
            'created': ['d1'],
          },
        ),
      );
      container.dispose();
      container = ProviderContainer(
        overrides: [
          scratchRootsProvider.overrideWithValue(() async => throw StateError('no temp folder')),
          osApiProvider.overrideWithValue(
            OsApi(
              baseUrl: 'https://site.test',
              client: MockClient(
                (req) async => http.Response(
                  jsonEncode({
                    'created': ['d1'],
                  }),
                  200,
                ),
              ),
              token: () => 't',
              refresh: () async => true,
              onSignedOut: () {},
            ),
          ),
        ],
      );
      addTearDown(container.dispose);
      final created = await controller().upload('m1', [file('a.pdf')]);
      expect(created, ['d1']);
    });
  });

  group('new version', () {
    test('version_upload_rejects_non_docx', () async {
      rig((s) async => (200, <String, Object>{}));
      for (final name in ['Agreement.pdf', 'Agreement.doc', 'notes.txt', 'Agreement.docx.exe']) {
        await expectLater(
          controller().uploadVersion('m1', 's1', file(name)),
          throwsA(isA<UploadRejected>().having((e) => e.message, 'message', allOf(contains('Word (.docx)'), contains(name)))),
        );
      }
      // Nothing was sent, and nothing is left on the list.
      expect(seen, isEmpty);
      expect(items(), isEmpty);
    });

    test('an empty or oversized Word file is turned down before sending', () async {
      rig((s) async => (200, <String, Object>{}));
      await expectLater(controller().uploadVersion('m1', 's1', file('a.docx', bytes: 0)), throwsA(isA<UploadRejected>()));
      expect(seen, isEmpty);
    });

    test('a .docx goes to the versions route as "file" and returns the new document', () async {
      rig((s) async => (200, {'id': 'v2', 'version': 2}));
      final id = await controller().uploadVersion('m1', 's1', file('Agreement.DOCX'));
      expect(id, 'v2');
      expect(seen.single.path, '/api/os/matters/m1/sources/s1/versions');
      expect(seen.single.fileField, 'file');
      expect(seen.single.files, ['Agreement.DOCX']);
      expect(items(), isEmpty);
    });

    test('the server saying a newer version exists reaches the person', () async {
      rig((s) async => (409, {'error': 'A newer version of this document already exists. Open the latest version to edit it.'}));
      await expectLater(
        controller().uploadVersion('m1', 's1', file('a.docx')),
        throwsA(isA<ApiError>().having((e) => e.message, 'message', contains('newer version'))),
      );
      expect(items(), isEmpty);
    });
  });
}

const maxSourceBytesPlusOne = 50 * 1024 * 1024 + 1;
