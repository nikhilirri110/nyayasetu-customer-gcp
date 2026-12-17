import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart' show MaterialPageRoute;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:open_filex/open_filex.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/root_navigator.dart';
import '../../ui/file_viewer.dart';
import '../api/api_client.dart';
import '../pb/live.dart' show apiErrorFromClient;
import '../pb/pb_client.dart';

/// What came of handing a document to the phone.
enum OpenOutcome {
  /// The phone took it (its viewer or the app the person chose).
  opened,

  /// The document has no original file: Lisa wrote it, or it only exists as text.
  noFile,

  /// Nothing on the phone can show this kind of file.
  noApp,
}

/// Opens a matter document's original file. Screens ask for this and never
/// build file addresses themselves, so how the file is fetched and shown can
/// change without touching them. PDFs and photos open inside the app (zoom, a
/// page indicator, share); Word, Excel, email and the rest go to the phone's
/// own viewer (Quick Look on iPhone, the app the person picks on Android).
abstract interface class FileOpener {
  /// Fetches the original of the document [sourceId] and opens it. Throws an
  /// `ApiError` when it cannot be reached or the person may not see it.
  Future<OpenOutcome> openSource(String sourceId);

  /// Downloads a file from [url], an address on this site (a stored file behind
  /// the `/pb` door), and opens it as [name]. The session token only goes to
  /// this site; any other address is refused.
  Future<OpenOutcome> openUrl(Uri url, {required String name});
}

/// Hands a file on disk to the phone. Replaced in tests.
typedef OpenWithOs = Future<OpenOutcome> Function(String path);

Future<OpenOutcome> openWithOs(String path) async {
  final result = await OpenFilex.open(path);
  return switch (result.type) {
    ResultType.done => OpenOutcome.opened,
    ResultType.noAppToOpen => OpenOutcome.noApp,
    _ => throw FileSystemException(result.message, path),
  };
}

/// Shows a downloaded PDF or photo inside the app. Returns once it is on
/// screen (not when the person closes it). False when there was nowhere to show
/// it, and the file goes to the phone instead.
typedef ViewInApp = Future<bool> Function(File file, String name, ViewerKind kind);

/// The default: the viewer screen, pushed over everything.
Future<bool> viewInRootNavigator(File file, String name, ViewerKind kind) async {
  final navigator = rootNavigatorKey.currentState;
  if (navigator == null) return false;
  unawaited(
    navigator.push<void>(
      MaterialPageRoute<void>(
        builder: (_) => FileViewerScreen(
          path: file.path,
          name: name,
          kind: kind,
          openElsewhere: () async {
            await openWithOs(file.path);
          },
        ),
      ),
    ),
  );
  return true;
}

/// Reads the document, downloads its stored file the way the web does (a
/// short-lived file token, never the session token in the address) and shows
/// the saved copy.
class OsFileOpener implements FileOpener {
  OsFileOpener({required this.pb, required this.api, this.open = openWithOs, this.viewInApp});

  final PocketBase pb;
  final OsApi api;
  final OpenWithOs open;

  /// Null: everything goes to the phone's own viewer.
  final ViewInApp? viewInApp;

  @override
  Future<OpenOutcome> openSource(String sourceId) async {
    final RecordModel record;
    try {
      record = await pb.collection('sources').getOne(sourceId, fields: 'id,collectionId,collectionName,file,filename,title');
    } on ClientException catch (e) {
      throw apiErrorFromClient(e);
    }
    final stored = record.getStringValue('file');
    if (stored.isEmpty) return OpenOutcome.noFile;

    final Uri url;
    try {
      final token = await pb.files.getToken();
      url = pb.files.getUrl(record, stored, token: token, download: true);
    } on ClientException catch (e) {
      throw apiErrorFromClient(e);
    }
    // The stored name carries a random suffix; the person knows it by the name it came in with.
    final wanted = _safeName(record.getStringValue('filename'));
    return openUrl(url, name: wanted.isNotEmpty ? wanted : stored);
  }

  @override
  Future<OpenOutcome> openUrl(Uri url, {required String name}) async {
    final saved = await api.downloadFrom(url);
    final wanted = _safeName(name);
    var file = saved;
    if (wanted.isNotEmpty && wanted != saved.uri.pathSegments.last) {
      file = await saved.rename('${saved.parent.path}${Platform.pathSeparator}$wanted');
    }
    final shown = wanted.isNotEmpty ? wanted : file.uri.pathSegments.last;
    final kind = viewerKindOf(shown);
    final inApp = viewInApp;
    if (kind != null && inApp != null && await inApp(file, shown, kind)) return OpenOutcome.opened;
    return open(file.path);
  }
}

String _safeName(String name) {
  final clean = name.replaceAll(RegExp(r'[\\/\x00-\x1f]'), '_').trim();
  return clean == '.' || clean == '..' ? '' : clean;
}

final fileOpenerProvider = Provider<FileOpener>(
  (ref) => OsFileOpener(pb: ref.watch(pbProvider), api: ref.watch(osApiProvider), viewInApp: viewInRootNavigator),
);
