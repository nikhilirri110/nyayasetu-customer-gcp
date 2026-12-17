import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import '../listening/listening_bar.dart' show startListening;
import '../listening/listening_controller.dart' show listeningProvider;
import '../matters/matter_controller.dart';
import '../work/work_export.dart';
import 'tab_kit.dart';

// ---------------------------------------------------------------------------
// Matter-level actions, as the web's header menu has them
// (components/os/matter/archive.tsx, data-exit.tsx): export, archive and
// restore for partners, admins and the responsible partner; legal hold and
// delete for firm admins. The server checks the same. They do not depend on
// the closure workflow.
// ---------------------------------------------------------------------------

/// Typed name matches the matter's (the web's `namesMatch`).
bool namesMatch(String typed, String name) {
  String n(String s) => s.trim().replaceAll(RegExp(r'\s+'), ' ').toLowerCase();
  return n(name).isNotEmpty && n(typed) == n(name);
}

/// How long a firm admin can restore a deleted matter.
const graceDays = 30;

/// Who may export, archive and restore the matter.
bool canArchiveMatter(OsUser? me, Matter m) => canManageMatter(me, m);

bool isFirmAdmin(OsUser? me) => me?.role == Role.admin;

String _mid(String id) => Uri.encodeComponent(id);

Future<bool> _run(BuildContext context, Future<void> Function() action, {String? done, String fallback = 'Not changed. Try again.'}) async {
  try {
    await action();
    if (context.mounted && done != null) AppToast.show(context, done, tone: ToastTone.success);
    return true;
  } catch (e) {
    if (context.mounted) showFailure(context, e, fallback);
    return false;
  }
}

/// Archives (after asking) or restores [m].
Future<bool> setArchived(BuildContext context, WidgetRef ref, Matter m, {required bool archive}) async {
  if (archive) {
    final yes = await confirmSheet(
      context,
      title: 'Archive ${m.name}?',
      body: 'It is hidden from ${terms.Matters}, Today, deadlines and approvals, and from Lisa in chat, voice, the phone line and connected apps, unless someone opens it directly or asks for archived ${terms.matters}.',
      note: 'Lisa starts no new work on it. Nothing is deleted, and you can restore it any time.',
      confirmLabel: 'Archive ${terms.matter}',
    );
    if (!yes || !context.mounted) return false;
  }
  return _run(
    context,
    () => ref.read(osApiProvider).patch<Object?>('/matters/${_mid(m.id)}', {'action': archive ? 'archive' : 'unarchive'}),
    done: archive ? '${m.name} archived. Restore it any time from this page or the Archived filter on ${terms.Matters}.' : '${m.name} restored',
  );
}

/// Places (after asking, with an optional reason) or lifts the legal hold.
Future<bool> toggleLegalHold(BuildContext context, WidgetRef ref, Matter m) async {
  final held = m.legalHold;
  var reason = '';
  final yes = await confirmSheet(
    context,
    title: held ? 'Lift the legal hold on ${m.name}?' : 'Place ${m.name} on legal hold?',
    body: held ? 'The ${terms.matter} can be deleted again.' : 'No one can delete it, and a deleted ${terms.matter} is not purged, until the hold is lifted.',
    confirmLabel: held ? 'Lift hold' : 'Place hold',
    fieldLabel: held ? null : 'Reason (optional)',
    fieldHint: 'Litigation, regulator request, retention period',
    onText: (t) => reason = t,
  );
  if (!yes || !context.mounted) return false;
  return _run(
    context,
    () => ref.read(osApiProvider).patch<Object?>('/data/matters/${_mid(m.id)}', held ? {'action': 'release'} : {'action': 'hold', 'note': reason.trim()}),
    done: held ? 'Legal hold lifted' : 'Legal hold placed',
  );
}

/// Deletes [m] once its name is typed; goes to Matters after.
Future<bool> deleteMatter(BuildContext context, WidgetRef ref, Matter m) async {
  if (m.legalHold) {
    AppToast.show(context, 'This ${terms.matter} is on legal hold. Remove the hold first.', tone: ToastTone.error);
    return false;
  }
  var typed = '';
  final yes = await confirmSheet(
    context,
    title: 'Delete ${m.name}?',
    body: 'It disappears for everyone at once, Lisa included. A firm admin can restore it for $graceDays days.',
    note: 'After that, its documents, work product, conversation and records are deleted for good. Only a note that it existed is kept.',
    confirmLabel: 'Delete ${terms.matter}',
    destructive: true,
    fieldLabel: 'Type the ${terms.matter} name to confirm',
    fieldHint: m.name,
    fieldAutocorrect: false,
    canConfirm: (t) => namesMatch(t, m.name),
    onText: (t) => typed = t,
  );
  if (!yes || !context.mounted) return false;
  // Taken now: the matter's removal can reach the screen (and replace this
  // button with "This matter was deleted") before the server's reply does.
  final router = GoRouter.maybeOf(context);
  final app = Navigator.of(context, rootNavigator: true).context;
  final api = ref.read(osApiProvider);
  try {
    await api.patch<Object?>('/data/matters/${_mid(m.id)}', {'action': 'delete', 'confirm': typed});
  } catch (e) {
    if (context.mounted) showFailure(context, e, 'Could not delete. Try again.');
    return false;
  }
  router?.go(AppRoutes.matters);
  if (app.mounted) AppToast.show(app, '${m.name} deleted. A firm admin can restore it for $graceDays days.', tone: ToastTone.success);
  return true;
}

/// The "more" button in the matter screen's bar: Listen (Lisa listens to the
/// meeting and files it to this matter) for everyone, then the matter-level
/// actions for those who may take them.
class MatterActionsButton extends ConsumerWidget {
  const MatterActionsButton({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final matter = ref.watch(matterProvider(matterId)).value;
    final me = ref.watch(meProvider);
    if (matter == null) return const SizedBox.shrink();
    final manage = canArchiveMatter(me, matter);
    final admin = isFirmAdmin(me);
    final listening = ref.watch(listeningProvider);
    final live = listening.recorder.active && listening.conversationId != null;
    final archived = matter.status == MatterStatus.archived;
    final actions = [
      SheetAction('listen', live ? Icons.graphic_eq_rounded : Icons.mic_none_rounded, live ? 'Lisa is listening' : 'Listen', symbol: live ? 'waveform' : 'mic'),
      if (manage) SheetAction('export', Icons.download_outlined, 'Export ${terms.matter}', symbol: 'square.and.arrow.down'),
      if (manage && !archived) SheetAction('archive', Icons.archive_outlined, 'Archive ${terms.matter}', symbol: 'archivebox'),
      if (manage && archived) const SheetAction('restore', Icons.unarchive_outlined, 'Restore from the archive', symbol: 'arrow.uturn.backward'),
      if (admin) SheetAction('hold', Icons.gavel_outlined, matter.legalHold ? 'Lift legal hold' : 'Legal hold', symbol: matter.legalHold ? 'lock.open' : 'lock.doc'),
      if (admin) SheetAction('delete', Icons.delete_outline, 'Delete ${terms.matter}', destructive: true, symbol: 'trash'),
    ];
    Future<void> act(String? pick) async {
      if (!context.mounted) return;
      switch (pick) {
        case 'listen':
          final s = ref.read(listeningProvider);
          if (s.recorder.active && s.conversationId != null) {
            await GoRouter.of(context).push(AppRoutes.conversation(s.conversationId!));
          } else if (!s.starting) {
            await startListening(context, ref, matter: matter.id);
          }
        case 'export':
          await ExportMatterSheet.show(context, matter);
        case 'archive':
          await setArchived(context, ref, matter, archive: true);
        case 'restore':
          await setArchived(context, ref, matter, archive: false);
        case 'hold':
          await toggleLegalHold(context, ref, matter);
        case 'delete':
          await deleteMatter(context, ref, matter);
      }
    }

    return IconButton(
      tooltip: '${terms.Matter} actions',
      icon: const Icon(Icons.more_horiz),
      onPressed: () async => act(await showAdaptiveMenu(context, title: matter.name, actions: actions)),
    );
  }
}

/// Under the header of an archived matter: since when, what it means, and Restore.
class ArchivedBanner extends ConsumerStatefulWidget {
  const ArchivedBanner({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<ArchivedBanner> createState() => _ArchivedBannerState();
}

class _ArchivedBannerState extends ConsumerState<ArchivedBanner> {
  var _busy = false;

  @override
  Widget build(BuildContext context) {
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    if (matter == null || matter.status != MatterStatus.archived) return const SizedBox.shrink();
    final text = AppText.of(context);
    final can = canArchiveMatter(ref.watch(meProvider), matter);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Semantics(
        container: true,
        liveRegion: true,
        child: TabPanel(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.archive_outlined, size: 18, color: StatusColors.of(context).mutedFg),
                  const SizedBox(width: 8),
                  Expanded(child: Text('Archived${matter.archivedAt == null ? '' : ' since ${shortDateAt(matter.archivedAt)}'}', style: text.body.weight(500))),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'Hidden from lists, Today and Lisa. Lisa starts no new work on it, and nothing was deleted.${can ? '' : ' A partner or admin on the matter can restore it.'}',
                style: text.meta.copyWith(fontSize: 13.5),
              ),
              if (can) ...[
                const SizedBox(height: Space.x3),
                FilledButton.icon(
                  onPressed: _busy
                      ? null
                      : () async {
                          setState(() => _busy = true);
                          await setArchived(context, ref, matter, archive: false);
                          if (mounted) setState(() => _busy = false);
                        },
                  icon: const Icon(Icons.unarchive_outlined, size: 18),
                  label: Text(_busy ? 'Restoring…' : 'Restore'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// The person's latest export of this matter.
final latestExportProvider = Provider.autoDispose.family<DataExport?, (String, String)>((ref, key) {
  final me = key.$2.replaceAll('"', '');
  final q = LiveQuery('data_exports', filter: matterFilter(key.$1, 'requested_by = "$me"'), sort: '-created', perPage: 1);
  final rows = ref.watch(liveListProvider(q)).value;
  return rows == null || rows.isEmpty ? null : DataExport.fromRecord(rows.first);
});

/// Export the matter: what goes in the zip, where the last export stands, and
/// start or download.
class ExportMatterSheet extends ConsumerStatefulWidget {
  const ExportMatterSheet({super.key, required this.matter});

  final Matter matter;

  static Future<void> show(BuildContext context, Matter matter) => AppSheet.show<void>(
    context,
    title: 'Export ${matter.name}',
    useRootNavigator: true,
    child: ExportMatterSheet(matter: matter),
  );

  @override
  ConsumerState<ExportMatterSheet> createState() => _ExportMatterSheetState();
}

class _ExportMatterSheetState extends ConsumerState<ExportMatterSheet> {
  var _busy = false;

  Future<void> _go(Future<void> Function() action) async {
    if (_busy) return;
    setState(() => _busy = true);
    await action();
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _start() => _go(
    () => _run(
      context,
      () => ref.read(osApiProvider).post<Object?>('/data/exports', {'scope': 'matter', 'matter': widget.matter.id}),
      done: 'Export started. We email you when it is ready.',
      fallback: 'Could not start the export. Try again.',
    ),
  );

  Future<void> _download(DataExport x) => _go(() async {
    try {
      final r = await ref.read(osApiProvider).post<Map<String, dynamic>>('/data/exports/${Uri.encodeComponent(x.id)}/link', null);
      final url = '${r['url'] ?? ''}';
      if (!url.startsWith('/api/os/')) throw StateError('no link');
      if (mounted) await downloadAndShare(context, ref, url.substring('/api/os'.length), preparing: 'Downloading the export…');
    } catch (e) {
      if (mounted) showFailure(context, e, 'Could not start the download. Try again.');
    }
  });

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final x = ref.watch(latestExportProvider((widget.matter.id, ref.watch(meProvider)?.id ?? '')));
    final live = x != null && const {ExportStatus.queued, ExportStatus.running, ExportStatus.ready}.contains(x.status);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'A zip with every document, each work product in Word and Markdown, and the ${terms.matter} record: parties, deadlines, tasks, issues, notes, approvals and the audit trail.',
          style: text.body.copyWith(height: 1.45),
        ),
        const SizedBox(height: 6),
        Text(
          'Large ${terms.matters} take a few minutes. We email you when it is ready, and the download stays open for 2 days.',
          style: text.meta.copyWith(fontSize: 13.5),
        ),
        if (x != null) ...[
          const SizedBox(height: 16),
          TabPanel(
            padding: const EdgeInsets.all(14),
            child: switch (x.status) {
              ExportStatus.queued || ExportStatus.running => Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    x.note.isEmpty ? (x.status == ExportStatus.queued ? 'Waiting to start' : 'Building the zip') : dedash(x.note),
                    style: text.meta.copyWith(fontSize: 13.5),
                  ),
                  const SizedBox(height: 8),
                  ThinProgress(value: x.progress < 3 ? 3 : x.progress),
                ],
              ),
              ExportStatus.failed => Text(
                x.error.isEmpty ? 'The export failed.' : dedash(x.error),
                style: text.meta.copyWith(color: status.blocked, fontSize: 13.5),
              ),
              ExportStatus.expired => Text('Expired. Start a new export.', style: text.meta.copyWith(fontSize: 13.5)),
              _ => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(
                    height: kDecisionButtonHeight,
                    child: FilledButton.icon(
                      onPressed: _busy ? null : () => _download(x),
                      icon: const Icon(Icons.download_rounded, size: 18),
                      label: Text('Download${x.size > 0 ? ' (${fileSize(x.size)})' : ''}'),
                    ),
                  ),
                  if (x.expires != null) ...[const SizedBox(height: 6), Text('Until ${shortDateAt(x.expires)}', style: text.meta.copyWith(fontSize: 12.5))],
                ],
              ),
            },
          ),
        ],
        if (!live) ...[
          const SizedBox(height: 16),
          SizedBox(
            height: kDecisionButtonHeight,
            child: FilledButton(onPressed: _busy ? null : _start, child: Text(x == null ? 'Start export' : 'Export again')),
          ),
        ],
      ],
    );
  }
}
