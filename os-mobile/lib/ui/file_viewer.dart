import 'dart:io';

import 'package:flutter/material.dart';
import 'package:pdfrx/pdfrx.dart';
import 'package:share_plus/share_plus.dart';

import '../app/theme/theme.dart';
import '../app/theme/typography.dart';
import '../core/ui/adaptive/native_ui.dart';
import 'toast.dart';

/// What the in-app viewer can show itself. Everything else goes to the phone.
enum ViewerKind { pdf, image }

const _imageExtensions = {'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'};

/// How a file named [name] is shown inside the app: PDFs and photos. Null for
/// the rest (Word, Excel, email, HEIC and TIFF, which the phone's own viewer
/// handles better than Flutter can).
ViewerKind? viewerKindOf(String name) {
  final dot = name.lastIndexOf('.');
  final ext = dot < 0 ? '' : name.substring(dot + 1).toLowerCase();
  if (ext == 'pdf') return ViewerKind.pdf;
  if (_imageExtensions.contains(ext)) return ViewerKind.image;
  return null;
}

/// Builds the PDF pane. Replaced in tests: the real one needs the PDF engine,
/// which only exists on a phone.
typedef PdfPaneBuilder = Widget Function(
  BuildContext context,
  String path, {
  required void Function(int page) onPage,
  required void Function(int count) onCount,
  required void Function(Object error) onError,
});

/// Hands the file to the phone's share sheet. Replaced in tests. [origin] is
/// the tapped button's rect in global coordinates: on iPad the share sheet is
/// a popover pointing at it (without one it would sit in the middle of the
/// screen), and on iPhone it is ignored.
typedef ShareFile = Future<void> Function(String path, String name, {Rect? origin});

Future<void> shareFileWithOs(String path, String name, {Rect? origin}) async {
  await SharePlus.instance.share(ShareParams(files: [XFile(path, name: name)], sharePositionOrigin: origin));
}

/// A PDF or photo from the matter, in the app: pinch to zoom, which page you
/// are on, and share. Opens over everything, tab bar included.
class FileViewerScreen extends StatefulWidget {
  const FileViewerScreen({
    super.key,
    required this.path,
    required this.name,
    required this.kind,
    this.share = shareFileWithOs,
    this.pdfBuilder = _realPdfPane,
    this.openElsewhere,
  });

  final String path;

  /// What to call it in the title: the name the document came in with.
  final String name;
  final ViewerKind kind;
  final ShareFile share;
  final PdfPaneBuilder pdfBuilder;

  /// Offered when the file cannot be drawn here (a damaged PDF): hands it to the phone's own viewer.
  final Future<void> Function()? openElsewhere;

  @override
  State<FileViewerScreen> createState() => _FileViewerScreenState();
}

class _FileViewerScreenState extends State<FileViewerScreen> {
  var _page = 1;
  var _count = 0;
  Object? _failed;

  Future<void> _share(Rect? origin) async {
    try {
      await widget.share(widget.path, widget.name, origin: origin);
    } catch (_) {
      if (mounted) AppToast.show(context, 'Could not share this file.', tone: ToastTone.error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        centerTitle: Theme.of(context).platform == TargetPlatform.iOS,
        title: Text(widget.name, style: text.title.copyWith(fontSize: 17), maxLines: 2, overflow: TextOverflow.ellipsis),
        actions: [
          Builder(
            builder: (button) => IconButton(
              tooltip: 'Share',
              constraints: const BoxConstraints(minWidth: kMinTouchTarget, minHeight: kMinTouchTarget),
              icon: Icon(Theme.of(context).platform == TargetPlatform.iOS ? Icons.ios_share : Icons.share_outlined),
              onPressed: () => _share(NativeUi.rectOf(button)),
            ),
          ),
        ],
      ),
      backgroundColor: scheme.surfaceContainerHighest,
      body: _failed != null
          ? _CannotShow(onOpenElsewhere: widget.openElsewhere)
          : Stack(
              fit: StackFit.expand,
              children: [
                if (widget.kind == ViewerKind.pdf)
                  widget.pdfBuilder(
                    context,
                    widget.path,
                    onPage: (p) => setState(() => _page = p),
                    onCount: (c) => setState(() => _count = c),
                    onError: (e) => setState(() => _failed = e),
                  )
                else
                  _ImagePane(path: widget.path, onError: (e) => setState(() => _failed = e)),
                if (widget.kind == ViewerKind.pdf && _count > 1)
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 16 + MediaQuery.paddingOf(context).bottom,
                    child: IgnorePointer(
                      child: Center(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            color: scheme.inverseSurface.withValues(alpha: 0.88),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                            child: Semantics(
                              liveRegion: true,
                              child: Text('Page $_page of $_count', style: text.meta.copyWith(color: scheme.onInverseSurface)),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
    );
  }
}

Widget _realPdfPane(
  BuildContext context,
  String path, {
  required void Function(int page) onPage,
  required void Function(int count) onCount,
  required void Function(Object error) onError,
}) {
  final scheme = Theme.of(context).colorScheme;
  return PdfViewer.file(
    path,
    params: PdfViewerParams(
      backgroundColor: scheme.surfaceContainerHighest,
      margin: 8,
      onPageChanged: (page) {
        if (page != null) onPage(page);
      },
      onDocumentChanged: (doc) {
        if (doc != null) onCount(doc.pages.length);
      },
      errorBannerBuilder: (context, error, stackTrace, documentRef) {
        // A banner would hide the way out: tell the screen, which offers one.
        WidgetsBinding.instance.addPostFrameCallback((_) => onError(error));
        return const SizedBox.shrink();
      },
    ),
  );
}

class _ImagePane extends StatelessWidget {
  const _ImagePane({required this.path, required this.onError});

  final String path;
  final void Function(Object error) onError;

  @override
  Widget build(BuildContext context) {
    return InteractiveViewer(
      minScale: 1,
      maxScale: 6,
      child: Center(
        child: Image.file(
          File(path),
          fit: BoxFit.contain,
          semanticLabel: 'Photo',
          errorBuilder: (context, error, _) {
            WidgetsBinding.instance.addPostFrameCallback((_) => onError(error));
            return const SizedBox.shrink();
          },
        ),
      ),
    );
  }
}

class _CannotShow extends StatelessWidget {
  const _CannotShow({this.onOpenElsewhere});

  final Future<void> Function()? onOpenElsewhere;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text("This file can't be shown here", textAlign: TextAlign.center, style: text.body.weight(500)),
            const SizedBox(height: 4),
            Text('It may be damaged or protected with a password.', textAlign: TextAlign.center, style: text.meta),
            if (onOpenElsewhere != null) ...[
              const SizedBox(height: 16),
              OutlinedButton(onPressed: onOpenElsewhere, child: const Text('Open in another app')),
            ],
          ],
        ),
      ),
    );
  }
}
