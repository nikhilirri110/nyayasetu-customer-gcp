import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/theme/spacing.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/severity_badge.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import 'library_common.dart';
import 'library_data.dart';

/// Which matters use each playbook, by playbook id.
final _playbookUseProvider = Provider.autoDispose<Map<String, List<String>>>((ref) {
  final rows = ref.watch(liveListProvider(playbookUseQuery)).value ?? const <RecordModel>[];
  final out = <String, List<String>>{};
  for (final r in rows) {
    out.putIfAbsent(r.getStringValue('playbook'), () => []).add(r.getStringValue('name'));
  }
  return out;
});

/// Playbooks: the firm's negotiating positions. Curators can import one from a
/// firm policy (Lisa reads it into positions; the lawyer checks them before
/// anything is saved).
class PlaybooksTab extends ConsumerWidget {
  const PlaybooksTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final curator = ref.watch(canCurateProvider);
    final used = ref.watch(_playbookUseProvider);
    return liveBody<List<RecordModel>>(
      ref.watch(liveListProvider(playbooksQuery)),
      what: 'playbooks',
      onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
      data: (records) {
        final playbooks = [for (final r in records) Playbook.fromRecord(r)];
        final import = curator
            ? OutlinedButton.icon(
                onPressed: () => pushLibraryPage<void>(context, const PlaybookImportScreen()),
                icon: const Icon(Icons.upload_file_outlined, size: 18),
                label: const Text('Import from a document'),
              )
            : null;
        if (playbooks.isEmpty) {
          return EmptyState(
            icon: Icons.bookmarks_outlined,
            title: 'No playbooks yet',
            body: curator ? 'Import a firm policy and Lisa reads it into positions for you to review.' : 'A partner, admin or knowledge lead adds the firm\'s playbooks.',
            action: import,
          );
        }
        return ListView(
          padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 8,
                runSpacing: 4,
                children: [
                  Text('${playbooks.length} playbook${playbooks.length == 1 ? '' : 's'}', style: text.meta.copyWith(fontSize: 13)),
                  ?import,
                ],
              ),
            ),
            for (final p in playbooks)
              Semantics(
                button: true,
                child: InkWell(
                  onTap: () => pushLibraryPage<void>(context, PlaybookScreen(id: p.id)),
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 64),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(p.name, style: text.body.copyWith(fontSize: 15.5).weight(500), maxLines: 2, overflow: TextOverflow.ellipsis),
                              const SizedBox(height: 2),
                              Text(
                                [if (p.practice.isNotEmpty) p.practice, '${p.positions.length} positions', if (p.updated != null) 'edited ${agoAt(p.updated)}'].join(' · '),
                                style: text.meta.copyWith(fontSize: 13),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                        if ((used[p.id] ?? const []).isNotEmpty) ...[
                          const SizedBox(width: 8),
                          Pill(label: '${used[p.id]!.length} ${terms.matter}${used[p.id]!.length == 1 ? '' : 's'}', tone: Tone.primary),
                        ],
                        const SizedBox(width: Space.x3),
                        const Disclosure(),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

/// One playbook: its positions, stacked for a phone, and the source text.
class PlaybookScreen extends ConsumerWidget {
  const PlaybookScreen({super.key, required this.id});

  final String id;

  Future<void> _delete(BuildContext context, WidgetRef ref, Playbook p) async {
    if (!await confirmDelete(context, p.name)) return;
    try {
      await ref.read(libraryActionsProvider).deletePlaybook(p.id);
      if (!context.mounted) return;
      AppToast.show(context, 'Playbook deleted', tone: ToastTone.success);
      Navigator.of(context).maybePop();
    } catch (e) {
      if (context.mounted) showFailure(context, e);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final curator = ref.watch(canCurateProvider);
    final usedOn = ref.watch(_playbookUseProvider)[id] ?? const <String>[];
    final value = ref.watch(liveRecordProvider(LiveRecordQuery('playbooks', id)));
    final p = value.hasValue ? Playbook.fromRecord(value.value!) : null;
    final Widget body;
    if (p != null) {
      body = ListView(
        padding: EdgeInsets.fromLTRB(16, 8, 16, MediaQuery.paddingOf(context).bottom + 32),
        children: [
          Text(p.name, style: text.display.copyWith(fontSize: 26, height: 1.2), textScaler: headlineScaler(context)),
          const SizedBox(height: 6),
          Text(
            [if (p.practice.isNotEmpty) p.practice, '${p.positions.length} positions', if (usedOn.isNotEmpty) 'Used on ${usedOn.join(', ')}'].join(' · '),
            style: text.meta.copyWith(fontSize: 13.5),
          ),
          const SizedBox(height: 16),
          if (p.positions.isEmpty) Text('No positions', style: text.meta),
          for (final pos in p.positions) PositionCard(topic: pos.topic, preferred: pos.preferred, fallback: pos.fallback, escalate: pos.escalate, severity: pos.severity),
          if (p.content.isNotEmpty)
            Theme(
              data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
              child: ExpansionTile(
                tilePadding: EdgeInsets.zero,
                title: Text('Source text', style: text.body.weight(500)),
                children: [SelectableText(p.content, style: text.body.copyWith(fontFamily: 'Newsreader', fontSize: 15.5, height: 1.6))],
              ),
            ),
          if (curator) ...[
            const SizedBox(height: 16),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: usedOn.isNotEmpty ? null : () => _delete(context, ref, p),
                icon: const Icon(Icons.delete_outline_rounded, size: 18),
                label: Text(usedOn.isNotEmpty ? 'In use on a ${terms.matter}, so it cannot be deleted' : 'Delete playbook'),
              ),
            ),
          ],
          const SizedBox(height: 8),
          Text('Positions are edited on the web.', style: text.meta.copyWith(fontSize: 12.5)),
        ],
      );
    } else if (value.hasError) {
      final err = value.error;
      body = err is ApiError && err.isForbidden ? const ErrorState.noAccess() : const ErrorState.removed();
    } else {
      body = const SkeletonList(count: 3);
    }
    return LibraryPage(title: 'Playbook', child: body);
  }
}

/// One position: topic and severity, then the preferred position, the fallback
/// and when to escalate.
class PositionCard extends StatelessWidget {
  const PositionCard({super.key, required this.topic, required this.preferred, required this.fallback, required this.escalate, required this.severity, this.onRemove});

  final String topic;
  final String preferred;
  final String fallback;
  final String escalate;
  final Severity severity;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    Widget part(String label, String value) => Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label.toUpperCase(), style: text.section.copyWith(fontSize: 11)),
          const SizedBox(height: 2),
          SelectableText(value.isEmpty ? 'Not set' : value, style: text.body.copyWith(fontSize: 14.5, color: value.isEmpty ? status.mutedFg : null)),
        ],
      ),
    );
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerLowest,
        border: Border.all(color: status.border),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text(topic.isEmpty ? 'Untitled position' : topic, style: text.body.copyWith(fontSize: 15.5).weight(600))),
              SeverityBadge(severity: severity),
              if (onRemove != null) IconButton(tooltip: 'Remove position', onPressed: onRemove, icon: const Icon(Icons.close_rounded, size: 18)),
            ],
          ),
          part('Preferred', preferred),
          part('Fallback', fallback),
          part('Escalate if', escalate),
        ],
      ),
    );
  }
}

/// "Import a playbook": pick a Word, PDF or text file; Lisa reads it into
/// positions; the lawyer names it, removes what is wrong and saves.
class PlaybookImportScreen extends ConsumerStatefulWidget {
  const PlaybookImportScreen({super.key});

  @override
  ConsumerState<PlaybookImportScreen> createState() => _PlaybookImportScreenState();
}

class _PlaybookImportScreenState extends ConsumerState<PlaybookImportScreen> {
  var _reading = false;
  var _saving = false;
  String? _fileName;
  String? _error;
  PlaybookImport? _result;
  final _name = TextEditingController();
  final _practice = TextEditingController();
  var _positions = <PositionDraft>[];

  @override
  void dispose() {
    _name.dispose();
    _practice.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final picked = await pickLibraryFiles(context, ref);
    if (picked == null || !mounted) return;
    if (picked.ok.isEmpty) {
      setState(() => _error = picked.problems.isEmpty ? null : picked.problems.first);
      return;
    }
    final file = picked.ok.first;
    setState(() {
      _reading = true;
      _fileName = file.name;
      _error = null;
    });
    try {
      final r = await ref.read(libraryActionsProvider).importPlaybook(file);
      if (!mounted) return;
      setState(() {
        _result = r;
        _name.text = r.name;
        _practice.text = r.practice;
        _positions = [...r.positions];
        _reading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _reading = false;
        _error = e is ApiError ? e.message : 'Lisa could not read that file. Try another.';
      });
    }
  }

  Future<void> _save() async {
    final r = _result;
    if (r == null || _saving) return;
    setState(() => _saving = true);
    try {
      final id = await ref.read(libraryActionsProvider).savePlaybook(name: _name.text.trim(), practice: _practice.text.trim(), content: r.content, positions: _positions);
      if (!mounted) return;
      HapticFeedback.lightImpact();
      AppToast.show(context, 'Playbook saved', tone: ToastTone.success);
      final navigator = Navigator.of(context);
      if (id.isEmpty) {
        navigator.pop();
      } else {
        navigator.pushReplacement(MaterialPageRoute<void>(builder: (_) => PlaybookScreen(id: id)));
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      showFailure(context, e, prefix: 'Not saved.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final r = _result;
    final children = <Widget>[
      Text('Word, PDF or text. You review every position before saving.', style: text.meta.copyWith(fontSize: 14)),
      const SizedBox(height: 16),
    ];
    if (_reading) {
      children.add(Row(
        children: [
          const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
          const SizedBox(width: 12),
          Expanded(child: Text('Lisa is reading ${_fileName ?? 'the document'} for positions', style: text.body)),
        ],
      ));
    } else if (r == null) {
      children.add(OutlinedButton.icon(onPressed: _pick, icon: const Icon(Icons.upload_file_outlined, size: 18), label: const Text('Choose a file')));
      children.add(Padding(padding: const EdgeInsets.only(top: 6), child: Text('.docx, .pdf, .txt or .md', style: text.meta.copyWith(fontSize: 12.5))));
    } else {
      children.addAll([
        TextField(controller: _name, onChanged: (_) => setState(() {}), decoration: const InputDecoration(labelText: 'Name')),
        const SizedBox(height: Space.stack),
        TextField(controller: _practice, decoration: const InputDecoration(labelText: 'Practice')),
        const SizedBox(height: Space.stack),
        Text('${_positions.length} positions read from ${_fileName ?? 'the document'}. Remove any that are wrong; edit them on the web after saving.', style: text.meta.copyWith(fontSize: 13.5)),
        const SizedBox(height: Space.x3),
        for (var i = 0; i < _positions.length; i++)
          PositionCard(
            topic: _positions[i].topic,
            preferred: _positions[i].preferred,
            fallback: _positions[i].fallback,
            escalate: _positions[i].escalate,
            severity: Severity.fromWire(_positions[i].severity),
            onRemove: () => setState(() => _positions = [..._positions]..removeAt(i)),
          ),
        const SizedBox(height: 8),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            onPressed: _saving || _name.text.trim().isEmpty || _positions.isEmpty ? null : _save,
            child: _saving ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary)) : const Text('Save playbook'),
          ),
        ),
        TextButton(
          onPressed: _saving ? null : () => setState(() {
            _result = null;
            _positions = [];
          }),
          child: const Text('Start over'),
        ),
      ]);
    }
    if (_error != null) {
      children.add(Padding(
        padding: const EdgeInsets.only(top: 12),
        child: Semantics(liveRegion: true, child: Text(_error!, style: text.meta.copyWith(color: status.blocked, fontSize: 14))),
      ));
    }
    return LibraryPage(
      title: 'Import a playbook',
      child: ListView(padding: EdgeInsets.fromLTRB(16, 12, 16, MediaQuery.paddingOf(context).bottom + 24), children: children),
    );
  }
}
