import 'dart:io';
import 'dart:isolate';

import 'package:cunning_document_scanner/cunning_document_scanner.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../api/api_client.dart' show UploadFile;
import 'temp_files.dart' show downloadFolderPrefix;

/// A picker could not give the files, with words to show the person.
class PickerFailure implements Exception {
  const PickerFailure(this.message);

  final String message;

  @override
  String toString() => message;
}

/// A file the phone handed over: where it is, and the name to give it.
class PickedPath {
  const PickedPath({required this.path, required this.name});

  final String path;
  final String name;
}

/// The phone's pickers, one method each. The real ones are in
/// [PluginPickerBackend]; tests give fakes, as the simulator has no camera.
abstract interface class PickerBackend {
  /// Any files from Files, iCloud Drive, Google Drive and the like. Empty when cancelled.
  Future<List<PickedPath>> pickFiles();

  /// Photos from the library. Empty when cancelled.
  Future<List<PickedPath>> pickPhotos();

  /// One photo taken now. Null when cancelled.
  Future<PickedPath?> takePhoto();

  /// The phone's document scanner (VisionKit on iPhone, ML Kit on Android):
  /// one image per page, in order. Null or empty when cancelled.
  Future<List<String>?> scanPages();

  /// Lets the scanner delete the page images it left behind.
  Future<void> releaseScan();
}

/// What the person adds to a matter from the phone itself: Files, Photos, the
/// camera and the document scanner. Each returns what can be uploaded (an
/// empty list when cancelled) and throws [PickerFailure] when the phone could
/// not, for instance when camera access was refused.
class Pickers {
  Pickers({PickerBackend? backend, Future<Directory> Function()? scratch, DateTime Function()? now})
    : _backend = backend ?? PluginPickerBackend(),
      _scratch = scratch ?? getTemporaryDirectory,
      _now = now ?? DateTime.now;

  final PickerBackend _backend;
  final Future<Directory> Function() _scratch;
  final DateTime Function() _now;

  Future<List<UploadFile>> files() async {
    try {
      return [for (final f in await _backend.pickFiles()) UploadFile(name: f.name, path: f.path)];
    } on PickerFailure {
      rethrow;
    } catch (_) {
      throw const PickerFailure('Could not open Files. Try again.');
    }
  }

  Future<List<UploadFile>> photos() async {
    try {
      final picked = await _backend.pickPhotos();
      final stamp = photoStamp(_now());
      return [
        for (var i = 0; i < picked.length; i++) UploadFile(name: _photoName(stamp, picked[i].name, i, picked.length), path: picked[i].path),
      ];
    } on PickerFailure {
      rethrow;
    } on PlatformException catch (e) {
      throw _photoFailure(e, camera: false);
    } catch (_) {
      throw const PickerFailure('Could not open your photos. Try again.');
    }
  }

  Future<List<UploadFile>> camera() async {
    try {
      final shot = await _backend.takePhoto();
      if (shot == null) return const [];
      return [UploadFile(name: _photoName(photoStamp(_now()), shot.name, 0, 1), path: shot.path)];
    } on PickerFailure {
      rethrow;
    } on PlatformException catch (e) {
      throw _photoFailure(e, camera: true);
    } catch (_) {
      throw const PickerFailure('Could not open the camera. Try again.');
    }
  }

  /// Scans pages with the phone's scanner and combines them, in order, into ONE
  /// PDF named `Scan 18 Oct 2026 14.32.pdf`. Empty when cancelled.
  Future<List<UploadFile>> scan() async {
    final List<String>? pages;
    try {
      pages = await _backend.scanPages();
    } on CunningDocumentScannerException catch (e) {
      throw PickerFailure(_scanFailure(e));
    } on PickerFailure {
      rethrow;
    } catch (_) {
      // A platform error, or anything else the scanner plugin throws.
      throw const PickerFailure('The scanner could not start. Try again.');
    }
    if (pages == null || pages.isEmpty) return const [];
    try {
      final bytes = await Isolate.run(() => buildScanPdf(pages!));
      final dir = await (await _scratch()).createTemp('${downloadFolderPrefix}scan_');
      final name = scanFileName(_now());
      final file = File('${dir.path}${Platform.pathSeparator}$name');
      await file.writeAsBytes(bytes, flush: true);
      return [UploadFile(name: name, path: file.path)];
    } on FileSystemException {
      throw const PickerFailure('Could not save the scan on this phone. Free up some space and try again.');
    } catch (_) {
      throw const PickerFailure('Could not turn the scan into a PDF. Try scanning again.');
    } finally {
      try {
        await _backend.releaseScan();
      } catch (_) {
        // The scanner's own cache; the phone clears it in time.
      }
    }
  }
}

final pickersProvider = Provider<Pickers>((ref) => Pickers());

// ---------------------------------------------------------------- names

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String _two(int n) => n.toString().padLeft(2, '0');

/// `18 Oct 2026 14.32`: date and time for a file name (no colon, which some places refuse).
String photoStamp(DateTime t) => '${t.day} ${_months[t.month - 1]} ${t.year} ${_two(t.hour)}.${_two(t.minute)}';

/// `Scan 18 Oct 2026 14.32.pdf`
String scanFileName(DateTime t) => 'Scan ${photoStamp(t)}.pdf';

String _photoName(String stamp, String original, int index, int count) {
  final dot = original.lastIndexOf('.');
  final ext = dot < 0 || dot == original.length - 1 ? 'jpg' : original.substring(dot + 1).toLowerCase();
  return 'Photo $stamp${count > 1 ? ' ${index + 1}' : ''}.$ext';
}

PickerFailure _photoFailure(PlatformException e, {required bool camera}) {
  if (e.code.contains('denied')) {
    return PickerFailure(
      camera
          ? 'CouncilGPT cannot use the camera. Allow it in Settings, under CouncilGPT, then try again.'
          : 'CouncilGPT cannot reach your photos. Allow it in Settings, under CouncilGPT, then try again.',
    );
  }
  return PickerFailure(camera ? 'Could not open the camera. Try again.' : 'Could not open your photos. Try again.');
}

String _scanFailure(CunningDocumentScannerException e) {
  if (e.code == 'permission_denied') {
    return 'CouncilGPT cannot use the camera. Allow it in Settings, under CouncilGPT, then try again.';
  }
  return 'The scanner could not start. Try again.';
}

// ---------------------------------------------------------------- the PDF

/// One PDF with a page per scanned image, in the order given. Each page has the
/// shape of its picture, so nothing is cropped or stretched. Runs off the main
/// isolate: a ten page scan is tens of megabytes of pictures.
Future<Uint8List> buildScanPdf(List<String> imagePaths) async {
  if (imagePaths.isEmpty) throw ArgumentError('A scan needs at least one page');
  final doc = pw.Document(compress: true);
  const width = 595.28; // A4 width in points
  for (final path in imagePaths) {
    final image = pw.MemoryImage(await File(path).readAsBytes());
    final w = image.width ?? 1;
    final h = image.height ?? 1;
    final height = width * (h == 0 || w == 0 ? 1.414 : h / w);
    doc.addPage(
      pw.Page(
        pageFormat: PdfPageFormat(width, height),
        margin: pw.EdgeInsets.zero,
        build: (_) => pw.Image(image, fit: pw.BoxFit.fill),
      ),
    );
  }
  return doc.save();
}

// ---------------------------------------------------------------- the real thing

class PluginPickerBackend implements PickerBackend {
  PluginPickerBackend({ImagePicker? images}) : _images = images ?? ImagePicker();

  final ImagePicker _images;

  @override
  Future<List<PickedPath>> pickFiles() async {
    // Any type: a file the app cannot read is turned down with a plain reason
    // (the file rules), rather than greyed out with no explanation.
    final picked = await FilePicker.pickFiles();
    final out = <PickedPath>[];
    for (final f in picked) {
      final path = f.path;
      if (path == null) continue;
      out.add(PickedPath(path: path, name: f.name));
    }
    return out;
  }

  @override
  Future<List<PickedPath>> pickPhotos() async {
    final picked = await _images.pickMultiImage();
    return [for (final p in picked) PickedPath(path: p.path, name: p.name)];
  }

  @override
  Future<PickedPath?> takePhoto() async {
    final shot = await _images.pickImage(source: ImageSource.camera);
    return shot == null ? null : PickedPath(path: shot.path, name: shot.name);
  }

  @override
  // JPEG at 0.7: the scanner's default on iPhone is PNG, and fifty of those would pass 50 MB.
  Future<List<String>?> scanPages() => CunningDocumentScanner.getPictures(
    noOfPages: 50,
    scannerSource: ScannerSource.camera,
    iosScannerOptions: IosScannerOptions(imageFormat: IosImageFormat.jpg, jpgCompressionQuality: 0.7),
  );

  @override
  Future<void> releaseScan() => CunningDocumentScanner.cleanCache();
}
