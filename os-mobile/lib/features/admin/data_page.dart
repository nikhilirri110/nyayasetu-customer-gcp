import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../settings/settings_common.dart';

final _recordId = RegExp(r'^[a-z0-9]{1,30}$');

/// This admin's own firm exports, newest first, live (as the web Data tab).
LiveQuery firmExportsQuery(String userId) => LiveQuery(
  'data_exports',
  filter: 'scope = "firm" && requested_by = "${_recordId.hasMatch(userId) ? userId : '-'}"',
  sort: '-created',
  perPage: 5,
);

(String, Tone) exportStatus(ExportStatus s) => switch (s) {
  ExportStatus.queued => ('Waiting', Tone.run),
  ExportStatus.running => ('Building', Tone.run),
  ExportStatus.ready => ('Ready', Tone.ok),
  ExportStatus.failed => ('Failed', Tone.blocked),
  ExportStatus.expired => ('Expired', Tone.muted),
  ExportStatus.unknown => ('Unknown', Tone.muted),
};

/// Data exports (admins only): one zip of the whole firm, built in the
/// background (`POST /api/os/data/exports {scope: firm}`); the admin is emailed
/// the link. Restoring deleted matters and legal holds stay on the web.
class DataPage extends ConsumerStatefulWidget {
  const DataPage({super.key});

  @override
  ConsumerState<DataPage> createState() => _DataPageState();
}

class _DataPageState extends ConsumerState<DataPage> {
  var _starting = false;

  Future<void> _export() async {
    setState(() => _starting = true);
    try {
      await ref.read(osApiProvider).post<Object?>('/data/exports', {'scope': 'firm'});
      if (mounted) AppToast.show(context, 'Firm export started. We email you when it is ready.', tone: ToastTone.success);
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e, fallback: 'Could not start the export.');
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final me = ref.watch(meProvider);
    final records = me == null ? null : ref.watch(liveListProvider(firmExportsQuery(me.id))).value;
    final exports = [for (final r in records ?? const []) DataExport.fromRecord(r)];
    final latest = exports.firstOrNull;
    final live = latest != null && (latest.status == ExportStatus.queued || latest.status == ExportStatus.running);

    return SubPage(
      title: 'Data exports',
      onRefresh: () async => ref.read(liveRefreshProvider.notifier).refreshAll(),
      children: [
        Text(
          "One zip with every ${terms.matter} (documents, work product and records), people, the library, templates, playbooks and settings. No passwords or keys. ${terms.Matters} you are walled from are left out. The link stays open for 7 days.",
          style: text.meta.copyWith(fontSize: 14, height: 1.45),
        ),
        const SizedBox(height: 16),
        ActionButton(label: live ? 'Exporting' : 'Export firm data', busy: _starting || live, onPressed: _export),
        const SizedBox(height: 6),
        Text('We email you when it is ready. Large firms take a while.', style: text.meta),
        const SizedBox(height: 20),
        if (exports.isNotEmpty)
          SettingsGroup(
            title: 'Your firm exports',
            footer: 'Download a ready export from the link in your email, or on the web.',
            children: [
              for (final x in exports)
                Builder(builder: (context) {
                  final (label, tone) = exportStatus(x.status);
                  final building = x.status == ExportStatus.queued || x.status == ExportStatus.running;
                  return ListRow(
                    title: x.created == null ? 'Firm export' : 'Started ${shortDateAt(x.created)}',
                    subtitle: [
                      if (building) x.note.isNotEmpty ? x.note : (x.status == ExportStatus.queued ? 'Waiting to start' : 'Building the zip'),
                      if (building) '${x.progress.clamp(0, 100).round()}%',
                      if (x.status == ExportStatus.ready && x.size > 0) fileSize(x.size),
                      if (x.status == ExportStatus.ready && x.expires != null) 'until ${shortDateAt(x.expires)}',
                      if (x.status == ExportStatus.failed) x.error.isNotEmpty ? x.error : 'The export failed.',
                    ].join(' · '),
                    divider: false,
                    trailing: Pill(label: label, tone: tone),
                  );
                }),
            ],
          ),
        SettingsGroup(
          title: 'On the web',
          children: [
            ListRow(
              title: 'Deleted ${terms.matters} and legal holds',
              subtitle: 'Restore a deleted ${terms.matter}, or keep one from deletion',
              leading: Icon(Icons.open_in_new_rounded, size: 20, color: status.mutedFg),
              divider: false,
              onTap: () => openOnWeb(context, ref, '/admin#data'),
            ),
          ],
        ),
      ],
    );
  }
}
