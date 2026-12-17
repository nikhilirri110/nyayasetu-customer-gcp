import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import 'upload_controller.dart';

/// What is being added to this matter, one row per file: its progress while it
/// goes, and for a file that did not go, the reason and a way to try again.
/// Draws nothing when there is nothing to show.
class UploadRows extends ConsumerWidget {
  const UploadRows({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = ref.watch(matterUploadsProvider(matterId));
    if (items.isEmpty) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final controller = ref.read(uploadControllerProvider.notifier);
    final busy = items.any((i) => i.status == UploadStatus.waiting || i.status == UploadStatus.sending);
    final failed = items.where((i) => i.status == UploadStatus.failed).length;
    final added = items.where((i) => i.status == UploadStatus.done).length;
    final heading = busy
        ? 'Adding ${items.length == 1 ? '1 file' : '${items.length} files'}'
        : [if (added > 0) '$added added', if (failed > 0) '$failed did not go'].join(' · ');
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: status.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 4, 4, 0),
              child: Row(
                children: [
                  Expanded(
                    child: Semantics(header: true, liveRegion: true, child: Text(heading, style: text.body.weight(500))),
                  ),
                  if (!busy)
                    TextButton(
                      style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                      onPressed: () => controller.dismissFinished(matterId),
                      child: const Text('Clear'),
                    ),
                ],
              ),
            ),
            for (final item in items)
              _UploadRow(item: item, onRetry: () => controller.retry(item.id), onDismiss: () => controller.dismiss(item.id)),
            const SizedBox(height: 4),
          ],
        ),
      ),
    );
  }
}

class _UploadRow extends StatelessWidget {
  const _UploadRow({required this.item, required this.onRetry, required this.onDismiss});

  final UploadItem item;
  final VoidCallback onRetry;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final (IconData icon, Color color) = switch (item.status) {
      UploadStatus.done => (Icons.check_circle_outline, status.ok),
      UploadStatus.failed => (Icons.error_outline, status.blocked),
      _ => (Icons.insert_drive_file_outlined, status.mutedFg),
    };
    final line = switch (item.status) {
      UploadStatus.waiting => 'Waiting · ${fileSize(item.size)}',
      UploadStatus.sending => 'Sending ${(item.progress * 100).round()}% of ${fileSize(item.size)}',
      UploadStatus.done => 'Added. Lisa will read it.',
      UploadStatus.failed => item.error ?? 'Did not go',
    };
    return Semantics(
      container: true,
      label: '${item.name}. $line',
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 4, 6),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Icon(icon, size: 20, color: color),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(item.name, style: text.body.weight(500), maxLines: 1, overflow: TextOverflow.ellipsis),
                    const SizedBox(height: 2),
                    Text(line, style: text.meta.copyWith(color: item.status == UploadStatus.failed ? status.blocked : null)),
                    if (item.status == UploadStatus.sending || item.status == UploadStatus.waiting) ...[
                      const SizedBox(height: 6),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(2),
                        child: LinearProgressIndicator(value: item.status == UploadStatus.sending ? item.progress : 0, minHeight: 3),
                      ),
                    ],
                  ],
                ),
              ),
              if (item.status == UploadStatus.failed) ...[
                if (item.retryable)
                  TextButton(
                    style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                    onPressed: onRetry,
                    child: const Text('Try again'),
                  ),
                IconButton(
                  tooltip: 'Remove ${item.name} from the list',
                  constraints: const BoxConstraints(minWidth: kMinTouchTarget, minHeight: kMinTouchTarget),
                  icon: const Icon(Icons.close, size: 20),
                  onPressed: onDismiss,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
