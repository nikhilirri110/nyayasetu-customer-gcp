import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../browser/browser_data.dart';
import '../browser/live_view.dart';
import '../journey/journey_logic.dart' show dayMonthYear;
import '../matter_tabs/matter_tab_data.dart' show matterSourceTitlesQuery;
import '../matter_tabs/tab_kit.dart';
import '../matters/matter_controller.dart' show matterProvider, matterRecordQuery;
import '../today/today_common.dart';
import 'portals.dart';

/// `POST /api/os/matters/:id/portal`. Returns the browser task's id.
Future<String> startPortalTask(OsApi api, String matterId, {required String portal, required String action, List<String> documents = const []}) async {
  final r = await api.post<Map<String, dynamic>?>('/matters/${Uri.encodeComponent(matterId)}/portal', {
    'portal': portal,
    'action': action,
    if (documents.isNotEmpty) 'documents': documents,
  });
  return '${r?['browser_task'] ?? ''}';
}

/// Court portals on a matter (spec section 10): Lisa checks the case status or
/// files online in the matter's own cloud browser, and stops for the advocate
/// at codes, CAPTCHAs and before anything goes out. The live view is here
/// while she works, with take over on the phone.
class PortalsTab extends ConsumerStatefulWidget {
  const PortalsTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<PortalsTab> createState() => _PortalsTabState();
}

class _PortalsTabState extends ConsumerState<PortalsTab> {
  String _busy = '';

  Future<void> _start(Portal p, String action) async {
    List<String> docs = const [];
    if (action == 'file') {
      final picked = await AppSheet.show<List<String>>(context, title: 'Documents to file', useRootNavigator: true, child: _DocumentPicker(matterId: widget.matterId));
      if (picked == null || !mounted) return;
      docs = picked;
    }
    setState(() => _busy = '${p.id}:$action');
    try {
      final task = await startPortalTask(ref.read(osApiProvider), widget.matterId, portal: p.id, action: action, documents: docs);
      if (!mounted) return;
      AppToast.show(context, action == 'status' ? 'Lisa is opening the case status page.' : 'Lisa is opening the e-filing site.', tone: ToastTone.success);
      if (task.isNotEmpty) context.push(AppRoutes.browserTask(task));
    } on ApiError catch (e) {
      if (mounted) AppToast.show(context, e.isNotFound ? 'Court portals are not on your site yet.' : failureText(e), tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    final me = ref.watch(freshMeProvider);
    final userId = ref.watch(meProvider.select((u) => u?.id ?? ''));
    final tasks = [for (final r in ref.watch(liveListProvider(browserTasksQuery(matterId: widget.matterId, userId: userId))).value ?? const <RecordModel>[]) BrowserTask.fromRecord(r)];
    final live = tasks.where((t) => t.status.isLive).firstOrNull;
    final record = ref.watch(liveRecordProvider(matterRecordQuery(widget.matterId))).value;
    final filings = record == null ? const <FilingNumber>[] : MatterClosing.fromRecord(record).filingNumbers;
    // The server's list (its registry and order); the mirror until it answers.
    final list = ref.watch(matterPortalsProvider(widget.matterId)).value ?? portalsFor(court: matter?.courtCode ?? CourtCode.none, mine: me?.courts ?? const []);
    final first = list.firstOrNull?.id;
    return TabList(
      children: [
        const SizedBox(height: 8),
        Text(
          "Lisa works on court sites in this ${terms.matter}'s own browser on our server. She stops for you at login codes, eSign, CAPTCHAs, and before anything is submitted, uploaded, paid or agreed.",
          style: text.meta.copyWith(fontSize: 14, height: 1.45),
        ),
        if (live != null) ...[
          const SizedBox(height: Space.stack),
          LiveView(matterId: widget.matterId),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
              onPressed: () => context.push(AppRoutes.browserTask(live.id)),
              icon: const Icon(Icons.list_alt_rounded, size: 18),
              label: Text(live.status == BrowserTaskStatus.waiting ? 'Lisa needs you: see her steps' : "See Lisa's steps"),
            ),
          ),
        ],
        if (filings.isNotEmpty)
          TodaySection(
            title: 'Filing numbers',
            topGap: 16,
            child: TodayCard(
              children: [
                for (final f in filings)
                  Padding(
                    padding: const EdgeInsets.all(14),
                    child: Text('${f.number}${f.portal.isEmpty ? '' : ', ${f.portal}'}${f.on == null ? '' : ', ${dayMonthYear(f.on!)}'}', style: text.body.weight(500)),
                  ),
              ],
            ),
          ),
        TodaySection(
          title: 'Portals',
          topGap: 16,
          child: Column(
            children: [
              for (final p in list) ...[
                TabPanel(
                  key: Key('portal-${p.id}'),
                  tone: p.id == first ? Tone.primary : null,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(p.name, style: text.body.weight(600)),
                      Text(p.forWhat, style: text.meta),
                      if (p.needs.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Wrap(spacing: 6, runSpacing: 4, children: [for (final n in p.needs) Pill(label: n.label)]),
                      ],
                      if (p.status || p.file) ...[
                        const SizedBox(height: Space.x3),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (p.status)
                              OutlinedButton.icon(
                                key: Key('portal-status-${p.id}'),
                                style: compactButton(),
                                onPressed: _busy.isNotEmpty || live != null ? null : () => _start(p, 'status'),
                                icon: const Icon(Icons.manage_search_rounded, size: 18),
                                label: const Text('Check case status'),
                              ),
                            if (p.file)
                              OutlinedButton.icon(
                                key: Key('portal-file-${p.id}'),
                                style: compactButton(),
                                onPressed: _busy.isNotEmpty || live != null ? null : () => _start(p, 'file'),
                                icon: const Icon(Icons.upload_file_rounded, size: 18),
                                label: const Text('File online'),
                              ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: Space.x3),
              ],
              if (live != null) Text('Lisa is already working in this browser. Stop that task to start another.', style: text.meta.copyWith(color: status.mutedFg)),
            ],
          ),
        ),
      ],
    );
  }
}

/// Picks the matter's documents Lisa should attach to a filing.
class _DocumentPicker extends ConsumerStatefulWidget {
  const _DocumentPicker({required this.matterId});

  final String matterId;

  @override
  ConsumerState<_DocumentPicker> createState() => _DocumentPickerState();
}

class _DocumentPickerState extends ConsumerState<_DocumentPicker> {
  final _picked = <String>{};

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final rows = ref.watch(liveListProvider(matterSourceTitlesQuery(widget.matterId))).value ?? const <RecordModel>[];
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.7),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('Lisa attaches these when the site asks for them, and asks for your OK before each upload.', style: text.meta),
          const SizedBox(height: 8),
          Flexible(
            child: rows.isEmpty
                ? QuietLine('No documents on this ${terms.matter} yet.')
                : ListView(
                    shrinkWrap: true,
                    children: [
                      for (final r in rows)
                        CheckboxListTile(
                          value: _picked.contains(r.id),
                          title: Text(r.getStringValue('title').isNotEmpty ? r.getStringValue('title') : r.getStringValue('filename')),
                          onChanged: (v) => setState(() => v == true ? _picked.add(r.id) : _picked.remove(r.id)),
                        ),
                    ],
                  ),
          ),
          const SizedBox(height: Space.stack),
          SizedBox(
            height: kDecisionButtonHeight,
            child: FilledButton(key: const Key('portal-docs-go'), onPressed: () => Navigator.of(context).pop(_picked.toList()), child: Text(_picked.isEmpty ? 'Start without documents' : 'Start with ${_picked.length}')),
          ),
        ],
      ),
    );
  }
}
