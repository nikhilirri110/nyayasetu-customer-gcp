import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/ui/adaptive/native_ui.dart';
import '../../ui/file_viewer.dart' show ShareFile, shareFileWithOs;
import '../../ui/toast.dart';

/// Hands a file to the phone's share sheet. Replaced in tests.
final shareFileProvider = Provider<ShareFile>((ref) => shareFileWithOs);

/// The formats a work product exports to (`GET /work-products/:id?format=`).
enum ExportFormat {
  docx('docx', 'Word', '.docx', Icons.description_outlined, 'doc.text'),
  pdf('pdf', 'PDF', '.pdf', Icons.picture_as_pdf_outlined, 'doc.richtext'),
  pptx('pptx', 'PowerPoint briefing', '.pptx', Icons.slideshow_outlined, 'rectangle.on.rectangle'),
  xlsx('xlsx', 'Excel', '.xlsx', Icons.table_chart_outlined, 'tablecells'),
  csv('csv', 'Plain CSV', '.csv', Icons.grid_on_outlined, 'list.bullet.rectangle'),
  md('md', 'Markdown', '.md', Icons.notes_outlined, 'text.alignleft');

  const ExportFormat(this.wire, this.label, this.ext, this.icon, this.symbol);

  final String wire;
  final String label;
  final String ext;
  final IconData icon;

  /// The SF Symbol in the native iOS menu.
  final String symbol;

  /// Excel and CSV need a table.
  bool get needsTable => this == xlsx || this == csv;
}

/// What a lawyer is told when the site cannot make a PDF (the converter is down).
const kPdfUnavailable = "PDF export isn't available on this site right now. Try Word.";

/// What a failed export says. A refusal (4xx: not on the team, no table) is in
/// the server's words, which are written for lawyers; a failure on the site's
/// side (5xx) never is, as that text is for whoever runs the site.
String exportFailureText(Object e, {ExportFormat? format}) {
  if (e is ApiError && (e.isNetwork || (e.status != null && e.status! >= 400 && e.status! < 500))) return e.message;
  return format == ExportFormat.pdf ? kPdfUnavailable : 'Could not export this. Try again.';
}

/// Downloads [path] (under `/api/os`) and opens the share sheet with the file
/// under the name the server gave it. Says plainly when it fails. [origin] is
/// the tapped button's rect, for the iPad popover; without it, [context]'s.
Future<bool> downloadAndShare(
  BuildContext context,
  WidgetRef ref,
  String path, {
  String preparing = 'Preparing the file…',
  ExportFormat? format,
  Rect? origin,
}) async {
  final api = ref.read(osApiProvider);
  final share = ref.read(shareFileProvider);
  final from = origin ?? NativeUi.rectOf(context);
  AppToast.show(context, preparing);
  final File file;
  try {
    file = await api.download(path);
  } catch (e) {
    if (context.mounted) AppToast.show(context, exportFailureText(e, format: format), tone: ToastTone.error);
    return false;
  }
  if (context.mounted) ScaffoldMessenger.of(context).hideCurrentSnackBar();
  try {
    await share(file.path, file.uri.pathSegments.last, origin: from);
    return true;
  } catch (_) {
    if (context.mounted) AppToast.show(context, 'Could not open the share sheet.', tone: ToastTone.error);
    return false;
  }
}

/// Exports work product [id] as [format] and shares it.
Future<bool> exportWorkProduct(BuildContext context, WidgetRef ref, String id, ExportFormat format, {Rect? origin}) => downloadAndShare(
  context,
  ref,
  '/work-products/${Uri.encodeComponent(id)}?format=${format.wire}',
  preparing: 'Preparing the ${format.label == 'Plain CSV' ? 'CSV' : format.label} file…',
  format: format,
  origin: origin,
);
