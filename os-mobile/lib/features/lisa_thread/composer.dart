import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart' show UploadFile;
import '../../core/terms.dart';
import '../documents/upload_controller.dart';
import '../voice/dictation.dart';
import 'lisa_thread_data.dart';
import 'message_views.dart';

/// Where the person writes to Lisa: the files attached, a field that grows to
/// six lines, Attach and Send. Send is off while there is nothing to send and
/// while a question is on its way. The thread owns [controller] and [focus] so
/// a follow-up can be put in the field. What went wrong shows in [notice], just
/// above the field, where a toast would cover it.
class LisaComposer extends ConsumerWidget {
  const LisaComposer({
    super.key,
    required this.matterId,
    required this.controller,
    required this.focus,
    required this.onAttach,
    required this.onSend,
    this.notice,
    this.onDismissNotice,
  });

  final String matterId;
  final TextEditingController controller;
  final FocusNode focus;
  final VoidCallback onAttach;
  final VoidCallback onSend;
  final String? notice;
  final VoidCallback? onDismissNotice;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final draft = ref.watch(lisaDraftProvider(matterId));
    final uploads = draft.stage == DraftStage.uploading ? ref.watch(uploadControllerProvider) : const <UploadItem>[];
    double? progressOf(UploadFile f) {
      if (draft.stage != DraftStage.uploading) return null;
      for (final i in uploads) {
        if (identical(i.file, f)) return i.status == UploadStatus.done ? 1 : i.progress;
      }
      return null;
    }

    final files = draft.files;
    final waiting = files.where((f) => f.sourceId == null).length;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: scheme.surface,
        border: Border(top: BorderSide(color: status.border)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(4, Space.x2, Space.gutter, Space.x2),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (notice != null) _Notice(message: notice!, onDismiss: onDismissNotice),
              if (files.isNotEmpty)
                SizedBox(
                  height: kMinTouchTarget,
                  child: ListView.separated(
                    key: const Key('lisa-attachments'),
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    itemCount: files.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 6),
                    itemBuilder: (context, i) {
                      final f = files[i];
                      return AttachmentChip(
                        name: f.name,
                        size: f.size,
                        progress: f.sourceId == null ? progressOf(f.file) : null,
                        trailing: SizedBox(
                          width: kMinTouchTarget,
                          height: kMinTouchTarget,
                          child: IconButton(
                            tooltip: 'Remove ${f.name}',
                            onPressed: draft.busy ? null : () => ref.read(lisaDraftProvider(matterId).notifier).remove(f),
                            icon: const Icon(Icons.close_rounded, size: 16),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              if (draft.stage == DraftStage.uploading)
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 6, 8, 0),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(
                      'Adding $waiting ${waiting == 1 ? 'file' : 'files'} to the matter record',
                      style: text.meta.copyWith(fontSize: 12),
                    ),
                  ),
                ),
              if (files.isNotEmpty) const SizedBox(height: 6),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  IconButton(
                    tooltip: 'Attach files',
                    onPressed: draft.busy || files.length >= kMaxAttachments ? null : onAttach,
                    icon: const Icon(Icons.attach_file_rounded, size: 22),
                    color: status.mutedFg,
                  ),
                  Expanded(
                    child: TextField(
                      key: const Key('lisa-composer'),
                      controller: controller,
                      focusNode: focus,
                      minLines: 1,
                      maxLines: 6,
                      keyboardType: TextInputType.multiline,
                      textInputAction: TextInputAction.newline,
                      textCapitalization: TextCapitalization.sentences,
                      inputFormatters: [LengthLimitingTextInputFormatter(kMaxQuestionLength)],
                      onChanged: (v) => ref.read(lisaDraftProvider(matterId).notifier).setText(v),
                      style: text.body,
                      decoration: InputDecoration(
                        isDense: true,
                        hintText: files.isNotEmpty ? 'Ask about the attached files' : 'Ask Lisa about this ${terms.matter}',
                        // At least a 44pt target, beside the 44pt buttons.
                        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                        filled: true,
                        fillColor: scheme.surfaceContainerLowest,
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(22), borderSide: BorderSide(color: status.border)),
                        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(22), borderSide: BorderSide(color: status.border)),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(22),
                          borderSide: BorderSide(color: scheme.primary.withValues(alpha: 0.5)),
                        ),
                      ),
                    ),
                  ),
                  // Dictation puts the words in the field; nothing goes to Lisa until Send.
                  DictateButton(
                    controller: controller,
                    enabled: !draft.busy,
                    onText: (_) => ref.read(lisaDraftProvider(matterId).notifier).setText(controller.text),
                  ),
                  _SendButton(busy: draft.busy, enabled: draft.canSend, uploading: draft.stage == DraftStage.uploading, onPressed: onSend),
                ],
              ),
              DictationNotice(controller: controller),
            ],
          ),
        ),
      ),
    );
  }
}

class _SendButton extends StatelessWidget {
  const _SendButton({required this.busy, required this.enabled, required this.uploading, required this.onPressed});

  final bool busy;
  final bool enabled;
  final bool uploading;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      width: kMinTouchTarget,
      height: kMinTouchTarget,
      child: Semantics(
        button: true,
        enabled: enabled,
        label: uploading ? 'Adding files' : (busy ? 'Sending' : 'Send'),
        excludeSemantics: true,
        child: IconButton.filled(
          key: const Key('lisa-send'),
          onPressed: enabled ? onPressed : null,
          style: IconButton.styleFrom(
            backgroundColor: scheme.primary,
            foregroundColor: scheme.onPrimary,
            disabledBackgroundColor: scheme.onSurface.withValues(alpha: 0.1),
            disabledForegroundColor: scheme.onSurface.withValues(alpha: 0.38),
          ),
          icon: busy
              ? SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onSurface.withValues(alpha: 0.5)))
              : const Icon(Icons.arrow_upward_rounded, size: 22),
        ),
      ),
    );
  }
}

/// Why a question or a file did not go, until it is dismissed or the person types.
class _Notice extends StatelessWidget {
  const _Notice({required this.message, this.onDismiss});

  final String message;
  final VoidCallback? onDismiss;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
      child: Semantics(
        liveRegion: true,
        child: Container(
          padding: const EdgeInsets.only(left: 12),
          decoration: BoxDecoration(color: status.blockedSoft, borderRadius: BorderRadius.circular(10)),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(padding: const EdgeInsets.only(top: 12), child: Icon(Icons.error_outline, size: 17, color: status.blocked)),
              const SizedBox(width: 8),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 11),
                  child: Text(message, style: text.meta.copyWith(color: status.blocked, fontSize: 13.5)),
                ),
              ),
              IconButton(
                tooltip: 'Dismiss',
                onPressed: onDismiss,
                icon: Icon(Icons.close_rounded, size: 18, color: status.blocked),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
