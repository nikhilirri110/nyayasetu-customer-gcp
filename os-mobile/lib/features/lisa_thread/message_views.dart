import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../data/citations.dart';
import '../../data/models.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/lisa_markdown.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import '../evidence/evidence_data.dart' show personNameProvider;
import 'lisa_thread_data.dart';

/// The icon for a file, by its extension (the web's `FileIcon`).
IconData fileIconFor(String name) {
  final dot = name.lastIndexOf('.');
  final ext = dot < 0 ? '' : name.substring(dot + 1).toLowerCase();
  if (RegExp(r'^(png|jpe?g|gif|bmp|tiff?|webp|heic|heif)$').hasMatch(ext)) return Icons.image_outlined;
  if (RegExp(r'^(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$').hasMatch(ext)) return Icons.table_chart_outlined;
  if (ext == 'eml' || ext == 'msg') return Icons.mail_outline;
  if (ext == 'pptx' || ext == 'odp') return Icons.slideshow_outlined;
  return Icons.description_outlined;
}

/// A file on a question: name and size. Tapping opens the document when [onTap] is set.
class AttachmentChip extends StatelessWidget {
  const AttachmentChip({super.key, required this.name, required this.size, this.onTap, this.trailing, this.progress});

  final String name;
  final int size;
  final VoidCallback? onTap;

  /// A remove button, in the composer.
  final Widget? trailing;

  /// 0 to 1 while the file is going into the matter record.
  final double? progress;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final p = progress;
    return Semantics(
      button: onTap != null,
      label: onTap != null ? 'Open $name' : name,
      excludeSemantics: trailing == null,
      child: Material(
        color: scheme.surfaceContainerLowest,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: status.border)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: kMinTouchTarget, maxWidth: 260),
            child: Padding(
              padding: EdgeInsets.only(left: 10, right: trailing == null ? 10 : 0),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (p != null)
                    SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, value: p <= 0 || p >= 1 ? null : p))
                  else
                    Icon(fileIconFor(name), size: 16, color: status.mutedFg),
                  const SizedBox(width: 6),
                  Flexible(child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: text.meta.copyWith(color: scheme.onSurface))),
                  const SizedBox(width: 6),
                  Text(fileSize(size), style: text.meta.copyWith(fontSize: 12)),
                  ?trailing,
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A question someone asked Lisa: on the right, with its files above it. A
/// colleague's question carries their name.
class QuestionBubble extends ConsumerWidget {
  const QuestionBubble({super.key, required this.message, required this.mine, this.onOpenAttachment, this.onLongPress});

  final Message message;

  /// Asked by the person holding the phone.
  final bool mine;
  final void Function(String sourceId)? onOpenAttachment;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final scheme = Theme.of(context).colorScheme;
    final name = mine ? '' : ref.watch(personNameProvider(message.user));
    return LayoutBuilder(
      builder: (context, box) => Align(
        alignment: Alignment.centerRight,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: box.maxWidth * 0.85),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              if (name.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4, right: 4),
                  child: Text(name, style: text.meta.copyWith(fontSize: 12)),
                ),
              if (message.attachments.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Wrap(
                    alignment: WrapAlignment.end,
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final a in message.attachments)
                        AttachmentChip(
                          name: a.name,
                          size: a.size,
                          onTap: onOpenAttachment == null || a.source.isEmpty ? null : () => onOpenAttachment!(a.source),
                        ),
                    ],
                  ),
                ),
              GestureDetector(
                onLongPress: onLongPress,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: scheme.primary.withValues(alpha: scheme.brightness == Brightness.dark ? 0.22 : 0.08),
                    borderRadius: const BorderRadius.only(
                      topLeft: Radius.circular(18),
                      topRight: Radius.circular(4),
                      bottomLeft: Radius.circular(18),
                      bottomRight: Radius.circular(18),
                    ),
                  ),
                  child: Text(dedash(message.content), style: text.body.copyWith(height: 1.45)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Lisa's side of the thread: her answer with its passages and suggested next
/// steps, what she is doing while she writes it, or why she could not.
class LisaReplyView extends StatelessWidget {
  const LisaReplyView({
    super.key,
    required this.message,
    required this.question,
    required this.documents,
    required this.latest,
    required this.busy,
    this.onRetry,
    this.onEdit,
    this.onAsk,
    this.onObjective,
    this.onLongPress,
  });

  /// Null while her reply has no record yet.
  final Message? message;

  /// The question it answers, when known.
  final Message? question;

  /// Documents she answers from, for "Lisa is reading 12 documents".
  final int documents;

  /// The newest row of the thread: only it offers follow-ups and Try again.
  final bool latest;

  /// A question is on its way: the buttons wait.
  final bool busy;
  final VoidCallback? onRetry;
  final VoidCallback? onEdit;
  final void Function(String question)? onAsk;
  final void Function(MessageAction action)? onObjective;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final m = message;
    final inFlight = m == null || m.status.isInFlight;
    final actions = m == null ? const ReplyActions() : ReplyActions.of(m);
    final imported = actions.imported;
    final when = m == null ? '' : agoAt(m.created);
    final header = imported != null
        ? 'CouncilGPT (previous version)${m?.created == null ? '' : ' · ${shortDateAt(m!.created)}'}'
        : when.isEmpty || inFlight
        ? 'Lisa'
        : 'Lisa · $when';

    final Widget body;
    if (inFlight) {
      body = _Reading(label: readingLabel(question, documents));
    } else if (m.status == MessageStatus.failed) {
      body = _Failed(message: m, canRetry: latest && question != null, busy: busy, onRetry: onRetry, onEdit: onEdit);
    } else {
      body = GestureDetector(
        onLongPress: onLongPress,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            LisaMarkdown(m.content, passages: passagesOf(m)),
            _Notes(actions: actions),
            if (actions.objectives.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final a in actions.objectives)
                      FilledButton.icon(
                        onPressed: onObjective == null ? null : () => onObjective!(a),
                        icon: const Icon(Icons.checklist_rounded, size: 18),
                        label: Text(a.label.isEmpty ? 'Run this as a plan' : a.label),
                      ),
                  ],
                ),
              ),
            // Follow-ups only under the newest answer; older ones are stale once the conversation moves on.
            if (latest && actions.followUps.isNotEmpty) _FollowUps(items: actions.followUps, onAsk: busy ? null : onAsk),
          ],
        ),
      );
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(padding: const EdgeInsets.only(top: 1), child: LisaMark(size: 24, working: inFlight)),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 3, bottom: 6),
                child: Text(header, style: text.meta.copyWith(fontSize: 12)),
              ),
              body,
            ],
          ),
        ),
      ],
    );
  }
}

/// "Lisa is reading 12 documents in the matter record", over two quiet lines.
class _Reading extends StatelessWidget {
  const _Reading({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Semantics(
      liveRegion: true,
      label: label,
      excludeSemantics: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: text.meta.copyWith(fontSize: 14)),
          const SizedBox(height: Space.x3),
          const FractionallySizedBox(widthFactor: 0.8, child: Skeleton(height: 12)),
          const SizedBox(height: 8),
          const FractionallySizedBox(widthFactor: 0.55, child: Skeleton(height: 12)),
        ],
      ),
    );
  }
}

class _Failed extends StatelessWidget {
  const _Failed({required this.message, required this.canRetry, required this.busy, this.onRetry, this.onEdit});

  final Message message;
  final bool canRetry;
  final bool busy;
  final VoidCallback? onRetry;
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    // The reply's own words are written for the lawyer (the spending limit, or
    // "could not complete that answer"); `error` is the log line and stays there.
    final said = dedash(message.content.trim());
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(
          liveRegion: true,
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(color: status.blockedSoft, borderRadius: BorderRadius.circular(10)),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(padding: const EdgeInsets.only(top: 1), child: Icon(Icons.error_outline, size: 18, color: status.blocked)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    said.isEmpty ? 'Lisa could not answer this.' : said,
                    maxLines: 8,
                    overflow: TextOverflow.ellipsis,
                    style: text.body.copyWith(fontSize: 14, color: status.blocked),
                  ),
                ),
              ],
            ),
          ),
        ),
        if (canRetry)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                FilledButton.tonalIcon(
                  onPressed: busy ? null : onRetry,
                  icon: busy
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.refresh_rounded, size: 18),
                  label: const Text('Try again'),
                ),
                TextButton(onPressed: busy ? null : onEdit, child: const Text('Edit question')),
              ],
            ),
          ),
      ],
    );
  }
}

/// The quiet lines under an answer: the accuracy check, how Lisa used the
/// knowledge graph, what she will remember.
class _Notes extends StatelessWidget {
  const _Notes({required this.actions});

  final ReplyActions actions;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final v = actions.verification;
    final lines = <Widget>[
      if (v != null && v.label.isNotEmpty)
        _note(
          context,
          verificationPassed(v) ? Icons.verified_user_outlined : Icons.warning_amber_rounded,
          dedash(v.label),
          color: verificationPassed(v) ? status.mutedFg : status.blocked,
          strong: !verificationPassed(v),
        ),
      if (actions.graphSkipped != null && actions.graphSkipped!.label.isNotEmpty) _note(context, Icons.info_outline, dedash(actions.graphSkipped!.label)),
      if (actions.graph != null && actions.graph!.label.isNotEmpty) _note(context, Icons.hub_outlined, dedash(actions.graph!.label)),
      for (final r in actions.remembered)
        _note(
          context,
          Icons.bookmark_outline,
          '${r.scope == 'firm' ? 'Suggested as a firm standard' : 'Remembered for this ${terms.matter}'}: ${dedash(r.label)}',
          iconColor: status.lisaAccent,
        ),
    ];
    if (lines.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: DefaultTextStyle(style: text.meta, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: lines)),
    );
  }

  Widget _note(BuildContext context, IconData icon, String label, {Color? color, Color? iconColor, bool strong = false}) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = color ?? status.mutedFg;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(padding: const EdgeInsets.only(top: 1), child: Icon(icon, size: 15, color: iconColor ?? c)),
          const SizedBox(width: 6),
          Expanded(child: Text(label, style: (strong ? text.meta.weight(500) : text.meta).copyWith(color: c, fontSize: 12.5))),
        ],
      ),
    );
  }
}

/// "Follow up": questions Lisa suggests asking next. Tapping one puts it in the composer.
class _FollowUps extends StatelessWidget {
  const _FollowUps({required this.items, this.onAsk});

  final List<MessageAction> items;
  final void Function(String question)? onAsk;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: DecoratedBox(
        decoration: BoxDecoration(border: Border(top: BorderSide(color: status.border))),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 10, bottom: 2),
              child: Semantics(header: true, child: Text('Follow up'.toUpperCase(), style: text.section)),
            ),
            for (final a in items)
              InkWell(
                onTap: onAsk == null ? null : () => onAsk!(dedash(a.label)),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Icon(Icons.subdirectory_arrow_right_rounded, size: 16, color: status.mutedFg),
                        ),
                        const SizedBox(width: 8),
                        Expanded(child: Text(dedash(a.label), style: text.body.copyWith(fontSize: 14.5))),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
