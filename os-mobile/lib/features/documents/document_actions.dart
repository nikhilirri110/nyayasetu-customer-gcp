import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/opener.dart';
import '../../core/files/pickers.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/list_row.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import 'documents_data.dart';
import 'upload_controller.dart';

/// Where a new document can come from.
enum AddSource { files, photos, camera, scan, drive }

/// The "Add documents" choices. Completes with the one picked, or null. On
/// iOS a native menu from the tapped button; elsewhere the sheet below.
Future<AddSource?> chooseAddSource(BuildContext context, {required bool drive, String title = 'Add documents'}) async {
  final picked = await showAdaptiveMenu(
    context,
    title: title,
    actions: [
      const SheetAction('files', Icons.folder_open_outlined, 'Files', symbol: 'folder', subtitle: 'From this phone, iCloud Drive and other places'),
      const SheetAction('photos', Icons.photo_library_outlined, 'Photos', symbol: 'photo.on.rectangle', subtitle: 'Pictures from your library'),
      const SheetAction('camera', Icons.photo_camera_outlined, 'Camera', symbol: 'camera', subtitle: 'Take a picture of a page'),
      const SheetAction('scan', Icons.document_scanner_outlined, 'Scan', symbol: 'doc.viewfinder', subtitle: 'Scan pages into one PDF'),
      if (drive) const SheetAction('drive', Icons.add_to_drive_outlined, 'Google Drive', symbol: 'externaldrive', subtitle: 'Choose files from your own Drive'),
    ],
    fallback: () async => (await _addSourceSheet(context, drive: drive, title: title))?.name,
  );
  return AddSource.values.where((s) => s.name == picked).firstOrNull;
}

Future<AddSource?> _addSourceSheet(BuildContext context, {required bool drive, required String title}) {
  return AppSheet.show<AddSource>(
    context,
    title: title,
    useRootNavigator: true,
    child: Builder(
      builder: (sheet) {
        Widget row(AddSource s, IconData icon, String title, String subtitle) => ListRow(
          title: title,
          subtitle: subtitle,
          leading: Icon(icon, size: 22),
          chevron: true,
          divider: false,
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
          onTap: () => Navigator.of(sheet).pop(s),
        );
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            row(AddSource.files, Icons.folder_open_outlined, 'Files', 'From this phone, iCloud Drive and other places'),
            row(AddSource.photos, Icons.photo_library_outlined, 'Photos', 'Pictures from your library'),
            row(AddSource.camera, Icons.photo_camera_outlined, 'Camera', 'Take a picture of a page'),
            row(AddSource.scan, Icons.document_scanner_outlined, 'Scan', 'Scan pages into one PDF'),
            if (drive) row(AddSource.drive, Icons.add_to_drive_outlined, 'Google Drive', 'Choose files from your own Drive'),
          ],
        );
      },
    ),
  );
}

/// "3 documents added. Lisa will review them and report what changed."
String addedMessage(int n) =>
    '$n ${n == 1 ? 'document' : 'documents'} added. Lisa will review ${n == 1 ? 'it' : 'them'} and report what changed.';

/// Opens the original file of the document [sourceId], saying plainly when it cannot.
Future<void> openDocumentFile(BuildContext context, WidgetRef ref, String sourceId) async {
  final opener = ref.read(fileOpenerProvider);
  try {
    final outcome = await opener.openSource(sourceId);
    if (!context.mounted) return;
    switch (outcome) {
      case OpenOutcome.opened:
        break;
      case OpenOutcome.noFile:
        AppToast.show(context, 'This document has no original file. The text is all there is.');
      case OpenOutcome.noApp:
        AppToast.show(context, 'Nothing on this phone can open that kind of file.', tone: ToastTone.error);
    }
  } on ApiError catch (e) {
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
  } catch (_) {
    if (context.mounted) AppToast.show(context, 'Could not open the file.', tone: ToastTone.error);
  }
}

/// Asks before deleting [source]; true only on "Delete document". The words are the web's.
Future<bool> confirmDeleteDocument(BuildContext context, Source source, {required int olderVersions}) async {
  final text = AppText.of(context);
  final status = StatusColors.of(context);
  final name = dedash(source.displayName);
  final earlier = olderVersions > 0 ? ' Its $olderVersions earlier version${olderVersions > 1 ? 's are' : ' is'} deleted too.' : '';
  final body = 'Lisa will no longer use it. Issues and notes that quoted it keep the quoted text. This cannot be undone.$earlier';
  return showAdaptiveConfirm(
    context,
    title: 'Delete $name?',
    body: body,
    confirmLabel: 'Delete document',
    destructive: true,
    fallback: () => showDialog<bool>(
      context: context,
      useRootNavigator: true,
      builder: (dialog) => AlertDialog(
        title: Text('Delete $name?', style: text.title.copyWith(fontSize: 18)),
        content: Text(body, style: text.body),
        actions: [
          TextButton(
            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
            onPressed: () => Navigator.of(dialog).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), foregroundColor: status.blocked),
            onPressed: () => Navigator.of(dialog).pop(true),
            child: const Text('Delete document'),
          ),
        ],
      ),
    ),
  );
}

/// Confirms, then deletes [source] and the earlier versions behind it. The
/// document leaves the list at once and comes back if the server refuses.
/// True when it is gone.
Future<bool> deleteDocument(
  BuildContext context,
  WidgetRef ref, {
  required String matterId,
  required Source source,
  required List<Source> all,
}) async {
  final chain = versionChainIds(all, source.id);
  if (!await confirmDeleteDocument(context, source, olderVersions: chain.length - 1)) return false;
  final removed = ref.read(removedDocumentsProvider.notifier);
  removed.hide(chain);
  final api = ref.read(osApiProvider);
  try {
    await api.delete<Map<String, dynamic>?>('/matters/${Uri.encodeComponent(matterId)}/sources/${Uri.encodeComponent(source.id)}');
    if (context.mounted) AppToast.show(context, '${dedash(source.displayName)} deleted', tone: ToastTone.success);
    return true;
  } on ApiError catch (e) {
    removed.restore(chain);
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    return false;
  } catch (_) {
    // Anything else: the document is still there, so the row comes back.
    removed.restore(chain);
    if (context.mounted) AppToast.show(context, 'Could not delete the document. Try again.', tone: ToastTone.error);
    return false;
  }
}

/// Picks a Word file and sends it as the next version of [source], saying what came of it.
Future<bool> uploadNewVersion(BuildContext context, WidgetRef ref, {required String matterId, required Source source}) async {
  final pickers = ref.read(pickersProvider);
  final controller = ref.read(uploadControllerProvider.notifier);
  try {
    final picked = await pickers.files();
    if (picked.isEmpty) return false;
    await controller.uploadVersion(matterId, source.id, picked.first);
    if (context.mounted) AppToast.show(context, 'Saved as a new version. Lisa will read it.', tone: ToastTone.success);
    return true;
  } on PickerFailure catch (e) {
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
  } on UploadRejected catch (e) {
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
  } on ApiError catch (e) {
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
  }
  return false;
}
