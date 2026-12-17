import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart' show UploadFile;
import '../../core/files/file_rules.dart';
import '../../core/files/pickers.dart';
import '../../core/files/temp_files.dart' show deleteScratchCopy, scratchRootsProvider;
import '../../core/format.dart' show fileSize;
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../ui/pill.dart';
import '../../ui/section_title.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'draft.dart';
import 'form_bits.dart';
import 'new_matter_controller.dart';

/// Asks where the documents come from (Files, Photos, Camera, Scan) and opens
/// that picker. Empty when cancelled; a picker failure shows as a toast.
Future<List<UploadFile>> pickDocuments(BuildContext context, WidgetRef ref, {String title = 'Add documents'}) async {
  final pickers = ref.read(pickersProvider);
  final choice = await showAdaptiveMenu(
    context,
    title: title,
    actions: const [
      SheetAction('files', Icons.folder_open_outlined, 'Files', symbol: 'folder'),
      SheetAction('photos', Icons.photo_library_outlined, 'Photos', symbol: 'photo.on.rectangle'),
      SheetAction('camera', Icons.photo_camera_outlined, 'Take a photo', symbol: 'camera'),
      SheetAction('scan', Icons.document_scanner_outlined, 'Scan a document', symbol: 'doc.viewfinder'),
    ],
  );
  if (choice == null) return const [];
  try {
    return switch (choice) {
      'files' => await pickers.files(),
      'photos' => await pickers.photos(),
      'camera' => await pickers.camera(),
      _ => await pickers.scan(),
    };
  } on PickerFailure catch (e) {
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    return const [];
  }
}

/// Page 3: the documents that join the matter record when it opens.
class DocumentsStep extends ConsumerStatefulWidget {
  const DocumentsStep({super.key});

  @override
  ConsumerState<DocumentsStep> createState() => _DocumentsStepState();
}

class _DocumentsStepState extends ConsumerState<DocumentsStep> {
  List<String> _skipped = const [];
  var _next = 0;

  Future<void> _add() async {
    final picked = await pickDocuments(context, ref);
    if (picked.isEmpty) return;
    final ok = <DraftFile>[];
    final skipped = <String>[];
    for (final f in picked) {
      int? size;
      try {
        size = f.bytes?.length ?? await File(f.path!).length();
      } on FileSystemException {
        size = null;
      }
      final reason = size == null ? '${f.name} could not be read. It may have been moved or deleted.' : FileRule.check(f.name, size);
      if (reason != null) {
        skipped.add(reason);
        // The phone's copy of a file that is not going anywhere goes now.
        if (f.path != null) {
          try {
            await deleteScratchCopy(f.path!, await ref.read(scratchRootsProvider)());
          } catch (_) {}
        }
        continue;
      }
      ok.add(DraftFile(key: 'doc:${f.name}:$size:${_next++}', file: f, size: size!));
    }
    ref.read(newMatterProvider.notifier).addFiles(ok);
    if (mounted) setState(() => _skipped = skipped);
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(newMatterProvider);
    final c = ref.read(newMatterProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final files = s.draft.files;
    final total = files.fold<int>(0, (n, f) => n + f.size);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StepHeading(title: 'Documents', lede: 'Lisa reads only what is attached to this ${terms.matter}, nothing else in the firm.'),
        OutlinedButton.icon(
          key: const Key('new-matter-add-documents'),
          onPressed: s.busy ? null : _add,
          icon: const Icon(Icons.add_rounded),
          label: const Text('Add documents'),
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
        ),
        const SizedBox(height: 8),
        Text('Files, photos or a scan. $sourceTypesLabel, up to 50 MB each.', style: text.meta.copyWith(fontSize: 12.5)),
        if (_skipped.isNotEmpty) ...[
          const SizedBox(height: Space.stack),
          FormNote(icon: Icons.info_outline, tone: status.judgment, text: 'Not added:\n${_skipped.join('\n')}'),
        ],
        if (files.isNotEmpty) ...[
          const SizedBox(height: 22),
          SectionTitle(
            '${files.length} document${files.length == 1 ? '' : 's'} · ${fileSize(total)}',
            action: s.busy
                ? null
                : TextButton(
                    onPressed: () {
                      for (final f in files.where((f) => f.origin != 'intake').toList()) {
                        c.removeFile(f.key);
                      }
                    },
                    child: const Text('Clear all'),
                  ),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              border: Border.all(color: status.border),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Column(
              children: [
                for (final f in files)
                  Container(
                    constraints: const BoxConstraints(minHeight: 52),
                    padding: const EdgeInsets.only(left: 14),
                    decoration: BoxDecoration(
                      border: Border(bottom: BorderSide(color: status.border)),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          RegExp(r'\.(eml|msg)$', caseSensitive: false).hasMatch(f.name) ? Icons.mail_outline : Icons.description_outlined,
                          size: 18,
                          color: status.mutedFg,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(f.name, style: text.body.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis),
                              Text('${f.folder} · ${fileSize(f.size)}', style: text.meta.copyWith(fontSize: 12)),
                            ],
                          ),
                        ),
                        if (f.origin == 'intake')
                          const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 12),
                            child: Pill(label: 'Intake'),
                          )
                        else
                          IconButton(
                            tooltip: 'Remove ${f.name}',
                            onPressed: s.busy ? null : () => c.removeFile(f.key),
                            icon: Icon(Icons.close_rounded, size: 18, color: status.mutedFg),
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 22),
        FormNote(
          icon: Icons.verified_user_outlined,
          text:
              'Every source is treated as untrusted: hashed per version and scanned for embedded instructions, which are flagged, never followed.${files.isEmpty ? ' You can also add documents after the matter is open.' : ''}',
        ),
      ],
    );
  }
}
