import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../settings/settings_common.dart';
import 'admin_data.dart';

const complianceQuery = LiveQuery('compliance_controls', sort: 'control_id', all: true);

const _statuses = [ControlStatus.notStarted, ControlStatus.inProgress, ControlStatus.implemented, ControlStatus.verified, ControlStatus.notApplicable];

/// "Not started": stored values are Title Case (from the workbook); the phone reads in sentence case.
String controlStatusLabel(ControlStatus s) => s.wire.isEmpty ? 'Unknown' : s.wire[0] + s.wire.substring(1).toLowerCase();

bool _done(ControlStatus s) => s == ControlStatus.implemented || s == ControlStatus.verified;

Tone _statusTone(ControlStatus s) => _done(s) ? Tone.ok : (s == ControlStatus.inProgress ? Tone.run : Tone.muted);

Tone _priorityTone(ControlPriority p) => switch (p) {
  ControlPriority.critical => Tone.blocked,
  ControlPriority.high => Tone.judgment,
  _ => Tone.muted,
};

/// Workbook order (LAW, ORG, BR, MOD...) rather than alphabetical.
List<ComplianceControl> workbookOrder(List<ComplianceControl> items) {
  const prefix = ['LAW', 'ORG', 'BR', 'MOD', 'LOG', 'NET', 'ENC', 'SEC', 'TST'];
  int rank(String id) {
    final parts = id.split('-');
    final p = prefix.indexOf(parts.first);
    return (p < 0 ? 99 : p) * 1000 + (parts.length > 1 ? int.tryParse(parts[1]) ?? 0 : 0);
  }

  return [...items]..sort((a, b) => rank(a.controlId).compareTo(rank(b.controlId)));
}

enum _Filter { all, open, critical, done }

/// Compliance readiness: the firm's go-live controls, live. Admins and partners
/// set a control's status and evidence (`POST /api/os/compliance/:id`).
class CompliancePage extends ConsumerStatefulWidget {
  const CompliancePage({super.key});

  @override
  ConsumerState<CompliancePage> createState() => _CompliancePageState();
}

class _CompliancePageState extends ConsumerState<CompliancePage> {
  var _filter = _Filter.all;
  var _query = '';

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final me = ref.watch(meProvider);
    final rights = AdminRights(me?.role ?? Role.unknown);
    final async = ref.watch(liveListProvider(complianceQuery));
    final records = async.value;

    final List<Widget> body;
    if (records == null && !async.hasError) {
      body = const [SkeletonList(count: 6, padding: EdgeInsets.zero)];
    } else if (records == null) {
      final e = async.error;
      body = [
        if (e is ApiError && e.isForbidden)
          const ErrorState.noAccess()
        else
          ErrorState(title: "Couldn't load the controls", message: e is ApiError ? e.message : null, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll()),
      ];
    } else {
      final items = workbookOrder([for (final r in records) ComplianceControl.fromRecord(r)]);
      final applicable = items.where((c) => c.status != ControlStatus.notApplicable).toList();
      final complete = applicable.where((c) => _done(c.status)).length;
      final critical = applicable.where((c) => c.priority == ControlPriority.critical && !_done(c.status)).length;
      final pct = applicable.isEmpty ? 0 : (complete * 100 / applicable.length).round();
      final q = _query.trim().toLowerCase();
      final shown = items.where((c) {
        final f = switch (_filter) {
          _Filter.all => true,
          _Filter.open => !_done(c.status) && c.status != ControlStatus.notApplicable,
          _Filter.critical => c.priority == ControlPriority.critical && !_done(c.status) && c.status != ControlStatus.notApplicable,
          _Filter.done => _done(c.status),
        };
        return f && (q.isEmpty || '${c.controlId} ${c.requirement} ${c.owner} ${c.target}'.toLowerCase().contains(q));
      }).toList();

      body = [
        if (items.isEmpty)
          const EmptyState(icon: Icons.fact_check_outlined, title: 'No controls loaded', body: 'Seed the firm workbook to track go-live readiness.')
        else ...[
          _Stats(stats: [
            ('Controls', '${items.length}', null),
            ('Complete', '$complete', status.ok),
            ('Critical open', '$critical', critical > 0 ? status.blocked : status.ok),
            ('Readiness', '$pct%', null),
          ]),
          const SizedBox(height: 16),
          TextField(
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search, size: 20), hintText: 'Search controls'),
            onChanged: (v) => setState(() => _query = v),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final (f, label) in [(_Filter.all, 'All'), (_Filter.open, 'Open'), (_Filter.critical, 'Critical open'), (_Filter.done, 'Complete')])
                ChoiceChip(label: Text(label), selected: _filter == f, onSelected: (_) => setState(() => _filter = f)),
            ],
          ),
          const SizedBox(height: Space.stack),
          if (shown.isEmpty)
            const EmptyState(icon: Icons.search_off, title: 'No controls match')
          else
            SettingsGroup(
              children: [
                for (final c in shown)
                  ListRow(
                    title: '${c.controlId} · ${noDash(c.requirement)}',
                    subtitle: [c.priority.wire, c.owner].where((s) => s.isNotEmpty).join(' · '),
                    divider: false,
                    trailing: Pill(label: controlStatusLabel(c.status), tone: _statusTone(c.status)),
                    onTap: () => AppSheet.show<void>(context, useRootNavigator: true, title: c.controlId, child: _ControlSheet(control: c, canEdit: rights.canEditFirm)),
                  ),
              ],
            ),
        ],
      ];
    }

    return SubPage(
      title: 'Compliance readiness',
      onRefresh: () async => ref.read(liveRefreshProvider.notifier).refreshAll(),
      children: [
        Text('Go-live controls from the firm\'s compliance workbook. Every change is audited.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        if (me != null && !rights.canEditFirm) ...[
          const SizedBox(height: 8),
          const Align(alignment: Alignment.centerLeft, child: Pill(label: 'View only', icon: Icons.lock_outline)),
        ],
        const SizedBox(height: 16),
        ...body,
      ],
    );
  }
}

/// Headline numbers in a row of small tiles that wrap at large text sizes.
class _Stats extends StatelessWidget {
  const _Stats({required this.stats});

  final List<(String, String, Color?)> stats;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return LayoutBuilder(
      builder: (context, box) {
        final width = (box.maxWidth - 8) / 2;
        return Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (label, value, colour) in stats)
              Container(
                width: width,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(border: Border.all(color: status.border), borderRadius: BorderRadius.circular(10)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(label, style: text.meta),
                    Text(value, style: text.title.copyWith(fontSize: 22, color: colour)),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}

class _ControlSheet extends ConsumerStatefulWidget {
  const _ControlSheet({required this.control, required this.canEdit});

  final ComplianceControl control;
  final bool canEdit;

  @override
  ConsumerState<_ControlSheet> createState() => _ControlSheetState();
}

class _ControlSheetState extends ConsumerState<_ControlSheet> {
  late final _evidence = TextEditingController(text: widget.control.evidence);
  late var _status = widget.control.status;

  /// What the server holds now: the control as opened, then each saved change.
  late var _savedStatus = widget.control.status;
  late var _savedEvidence = widget.control.evidence;
  var _busy = false;

  @override
  void initState() {
    super.initState();
    _evidence.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _evidence.dispose();
    super.dispose();
  }

  Future<void> _update(Map<String, Object> patch) async {
    setState(() => _busy = true);
    try {
      await ref.read(osApiProvider).post<Object?>('/compliance/${Uri.encodeComponent(widget.control.id)}', patch);
      if (!mounted) return;
      setState(() {
        if (patch['status'] is String) _savedStatus = ControlStatus.fromWire(patch['status']);
        if (patch['evidence'] is String) _savedEvidence = patch['evidence'] as String;
      });
      AppToast.show(context, '${widget.control.controlId} updated. Recorded in the audit trail.', tone: ToastTone.success);
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() => _status = _savedStatus);
      AppToast.show(context, '${widget.control.controlId} not updated. ${e.message}', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final c = widget.control;
    Widget field(String label, String value) => Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label.toUpperCase(), style: text.section),
          const SizedBox(height: 4),
          SelectableText(value.isEmpty ? 'Not recorded' : noDash(value), style: text.body.copyWith(height: 1.4)),
        ],
      ),
    );
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.75),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(noDash(c.requirement), style: text.body.weight(500).copyWith(height: 1.4)),
            const SizedBox(height: 4),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                if (c.domain.isNotEmpty) Pill(label: c.domain),
                if (c.priority != ControlPriority.unknown) Pill(label: c.priority.wire, tone: _priorityTone(c.priority)),
              ],
            ),
            const SizedBox(height: 16),
            field('Owner', c.owner),
            field('Target', c.target),
            field('Verification', c.verification),
            if (widget.canEdit) ...[
              DropdownButtonFormField<ControlStatus>(
                initialValue: _statuses.contains(_status) ? _status : null,
                decoration: const InputDecoration(labelText: 'Status'),
                items: [for (final s in _statuses) DropdownMenuItem(value: s, child: Text(controlStatusLabel(s)))],
                onChanged: _busy
                    ? null
                    : (s) {
                        if (s == null || s == _status) return;
                        setState(() => _status = s);
                        _update({'status': s.wire});
                      },
              ),
              const SizedBox(height: Space.stack),
              TextField(
                controller: _evidence,
                enabled: !_busy,
                minLines: 2,
                maxLines: 5,
                maxLength: 4000,
                decoration: const InputDecoration(labelText: 'Evidence', hintText: 'Link or describe the evidence for auditors', alignLabelWithHint: true),
              ),
              ActionButton(
                label: 'Save evidence',
                busy: _busy,
                onPressed: _evidence.text == _savedEvidence ? null : () => _update({'evidence': _evidence.text}),
              ),
            ] else ...[
              field('Status', controlStatusLabel(c.status)),
              field('Evidence', c.evidence),
            ],
          ],
        ),
      ),
    );
  }
}
