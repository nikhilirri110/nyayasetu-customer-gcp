import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart' show calendarDayLabel;
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/models.dart' show CalendarDay;
import '../../ui/lisa_mark.dart';
import '../../app/theme/spacing.dart';
import '../documents/upload_controller.dart';
import 'draft.dart';
import 'intake_fields.dart';
import 'new_matter_controller.dart';
import 'new_matter_lists.dart';

/// The last page: everything at a glance, each block with Edit, before
/// anything is created.
class ReviewStep extends ConsumerWidget {
  const ReviewStep({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(newMatterProvider);
    final dv = ref.watch(newMatterDirectoryProvider);
    final lists = ref.watch(newMatterListsProvider);
    final me = ref.watch(meProvider);
    final c = ref.read(newMatterProvider.notifier);
    final d = s.draft;
    final dir = dv.dir;
    final text = AppText.of(context);
    final status = StatusColors.of(context);

    String person(String id) {
      if (id == me?.id) return '${me?.name} (you)';
      final n = dir.userName(id);
      return n.isEmpty ? 'Unknown user' : n;
    }

    final client = currentValue(d, IntakeField.clientName, dir);
    final day = CalendarDay.tryParse(d.targetDate);
    final folders = {for (final f in d.files) f.folder}.length;
    final (aiTone, aiLine) = switch (d.aiPermitted) {
      'no' => (status.blocked, 'Model steps are blocked: the client does not permit generative AI'),
      'conditional' => (status.judgment, 'Conditional permission: Lisa works within the permitted uses'),
      _ => (status.ok, 'Generative AI permitted for the permitted uses'),
    };

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text(d.name.trim().isEmpty ? 'Untitled ${terms.matter}' : d.name.trim(), style: text.title.copyWith(fontSize: 26))),
        const SizedBox(height: 6),
        Text.rich(
          TextSpan(
            children: [
              TextSpan(text: client.isEmpty ? 'No client' : '$client${d.clientMode == ClientMode.newClient ? ' (new client)' : ''}'),
              const TextSpan(text: ' · '),
              TextSpan(
                text: d.number.trim(),
                style: text.mono.copyWith(color: status.mutedFg),
              ),
              TextSpan(text: ' · ${classificationLabel(d.classification)}'),
            ],
          ),
          style: text.meta.copyWith(fontSize: 14),
        ),
        const SizedBox(height: 22),
        _Block(
          title: 'Identity',
          onEdit: s.busy ? null : () => c.show(NewMatterStep.identity),
          rows: [
            ('Practice / type', '${d.practice} · ${d.matterType}'),
            ('Jurisdictions', d.jurisdictions.join(', ')),
            ('Region', lists.name),
            if (d.playbook.isNotEmpty) ('Playbook', dir.playbookById(d.playbook)?.name ?? ''),
          ],
        ),
        _Block(
          title: 'People & walls',
          onEdit: s.busy ? null : () => c.show(NewMatterStep.people),
          rows: [
            ('Responsible partner', d.responsiblePartner.isEmpty ? '' : person(d.responsiblePartner)),
            ('Team', ['You', for (final id in d.team) person(id)].join(', ')),
            ('Screened', d.walled.isEmpty ? 'No one' : d.walled.map(person).join(', ')),
          ],
        ),
        _Block(
          title: 'Documents',
          onEdit: s.busy ? null : () => c.show(NewMatterStep.sources),
          rows: [
            (
              'Documents',
              d.files.isEmpty
                  ? 'None yet. Add from the ${terms.matter}'
                  : '${d.files.length} file${d.files.length == 1 ? '' : 's'} in $folders folder${folders == 1 ? '' : 's'}',
            ),
          ],
        ),
        _Block(
          title: 'Data handling',
          rows: [('Residency', d.residency)],
          footer: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Icon(d.aiPermitted == 'yes' ? Icons.check_rounded : Icons.shield_outlined, size: 16, color: aiTone),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(aiLine, style: text.meta.copyWith(color: aiTone, fontSize: 13.5)),
              ),
            ],
          ),
        ),
        _Block(
          title: 'Execution policy',
          onEdit: s.busy ? null : () => c.show(NewMatterStep.execution),
          rows: [for (final r in riskClasses) ('C${r.cls} · ${r.label}', (ExecutionRule.fromWire(d.exec[r.key]) ?? r.defaultRule).label(lists))],
        ),
        _Block(
          title: 'Objective',
          onEdit: s.busy ? null : () => c.show(NewMatterStep.objective),
          rows: [
            ('Objective', d.objective.trim().isEmpty ? 'Not yet. You can give Lisa the objective from the ${terms.matter}' : d.objective.trim()),
            ('Target date', day == null ? '' : calendarDayLabel(day)),
            if (d.dealValue('buyer').isNotEmpty || d.dealValue('target').isNotEmpty)
              (
                'Deal',
                [
                  if (d.dealValue('buyer').isNotEmpty) 'Buyer: ${d.dealValue('buyer')}',
                  if (d.dealValue('target').isNotEmpty) 'Target: ${d.dealValue('target')}',
                  if (d.dealValue('price').isNotEmpty) d.dealValue('price'),
                ].join(' · '),
              ),
          ],
        ),
        const SizedBox(height: 4),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(Icons.groups_outlined, size: 16, color: status.mutedFg),
            ),
            const SizedBox(width: 8),
            Expanded(child: Text('Opening the ${terms.matter} writes it, the team, the wall and both policies to the audit trail under your name.', style: text.meta)),
          ],
        ),
      ],
    );
  }
}

class _Block extends StatelessWidget {
  const _Block({required this.title, required this.rows, this.onEdit, this.footer});

  final String title;
  final List<(String, String)> rows;
  final VoidCallback? onEdit;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      decoration: BoxDecoration(
        border: Border.all(color: status.border),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 14, right: 2),
            child: Row(
              children: [
                Expanded(
                  child: Semantics(header: true, child: Text(title.toUpperCase(), style: text.section)),
                ),
                if (onEdit != null)
                  TextButton(
                    onPressed: onEdit,
                    child: Text('Edit', semanticsLabel: 'Edit $title'),
                  )
                else
                  const SizedBox(height: kMinTouchTarget),
              ],
            ),
          ),
          for (final (k, v) in rows)
            Container(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: status.border)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(k, style: text.meta.copyWith(fontSize: 12)),
                  const SizedBox(height: 2),
                  Text(v.isEmpty ? 'Not given' : v, style: v.isEmpty ? text.body.copyWith(color: status.mutedFg) : text.body),
                ],
              ),
            ),
          if (footer != null)
            Container(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: status.border)),
              ),
              child: footer,
            ),
        ],
      ),
    );
  }
}

/// While the matter opens: each stage, the documents' progress, and what went wrong.
class OpeningProgress extends ConsumerWidget {
  const OpeningProgress({super.key, this.onRetry, this.onContinue});

  final VoidCallback? onRetry;
  final VoidCallback? onContinue;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(newMatterProvider);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final rows = s.matterId == null ? const <UploadItem>[] : ref.watch(matterUploadsProvider(s.matterId!));
    final done = rows.where((r) => r.status == UploadStatus.done).length;
    final working = s.busy && s.phase != OpenPhase.done;
    final line = switch (s.phase) {
      OpenPhase.creating => 'Opening the ${terms.matter} and recording the policies',
      OpenPhase.uploading => 'Adding documents: $done of ${rows.length}',
      OpenPhase.objective => 'Giving Lisa the objective',
      OpenPhase.done => '${terms.Matter} open. Taking you there',
      OpenPhase.error => s.matterId != null ? 'The ${terms.matter} is open, with a problem' : 'The ${terms.matter} was not opened',
      OpenPhase.idle => '',
    };
    return Semantics(
      liveRegion: true,
      container: true,
      child: Container(
        key: const Key('new-matter-progress'),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          border: Border.all(color: status.border),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                LisaMark(size: 22, working: working),
                const SizedBox(width: 10),
                Expanded(child: Text(line, style: text.body.weight(500))),
                if (working) const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
              ],
            ),
            if (s.failure != null)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(s.failure!, style: text.meta.copyWith(color: status.blocked)),
              ),
            for (final r in rows)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Icon(
                          r.status == UploadStatus.done
                              ? Icons.check_rounded
                              : (r.status == UploadStatus.failed ? Icons.close_rounded : Icons.description_outlined),
                          size: 14,
                          color: r.status == UploadStatus.done ? status.ok : (r.status == UploadStatus.failed ? status.blocked : status.mutedFg),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(r.name, style: text.meta.copyWith(fontSize: 13), maxLines: 1, overflow: TextOverflow.ellipsis),
                        ),
                        Text(
                          r.status == UploadStatus.failed ? 'failed' : '${(r.progress * 100).round()}%',
                          style: text.mono.copyWith(fontSize: 12, color: r.status == UploadStatus.failed ? status.blocked : status.mutedFg),
                        ),
                      ],
                    ),
                    if (r.status == UploadStatus.sending) ...[const SizedBox(height: 4), LinearProgressIndicator(value: r.progress, minHeight: 3)],
                    if (r.error != null) Text(r.error!, style: text.meta.copyWith(fontSize: 12, color: status.blocked)),
                  ],
                ),
              ),
            if (s.phase == OpenPhase.error && s.matterId != null && (onRetry != null || onContinue != null)) ...[
              const SizedBox(height: Space.stack),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (onRetry != null) FilledButton(onPressed: onRetry, child: const Text('Retry')),
                  if (onContinue != null) OutlinedButton(onPressed: onContinue, child: Text('Continue to the ${terms.matter}')),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
