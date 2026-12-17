import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../data/lisa_text.dart' show plainSummary, summaryAfterActor;
import '../../data/models.dart';
import '../../ui/avatar.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../matters/matter_controller.dart';
import '../matters/matter_ui.dart' show countOf;
import '../today/today_common.dart';
import '../../core/ui/adaptive/native_ui.dart';
import '../../app/theme/spacing.dart';
import '../work/work_export.dart';
import 'tab_kit.dart';

/// The matter's audit trail, newest first; the latest 500 (export has the rest).
LiveQuery matterEventsQuery(String id) => LiveQuery('events', filter: matterFilter(id), sort: '-created', perPage: 500);

/// An audit line and its link in the hash chain.
typedef EventView = ({AuditEvent event, String hash});

final _eventsProvider = Provider.autoDispose.family<AsyncValue<List<EventView>>, String>(
  (ref, id) => ref
      .watch(liveListProvider(matterEventsQuery(id)))
      .whenData((rows) => [for (final r in rows) (event: AuditEvent.fromRecord(r), hash: r.getStringValue('hash'))]),
);

/// What the hash-chain check found.
class ChainCheck {
  const ChainCheck({required this.ok, required this.text});

  final bool ok;
  final String text;
}

/// Checks the hash chain the way the web does: partners and admins verify the
/// firm's whole chain (`/audit-verify`), everyone else this matter's
/// (`/matters/:id/audit?format=json`).
final chainCheckProvider = FutureProvider.autoDispose.family<ChainCheck, String>((ref, id) async {
  final api = ref.read(osApiProvider);
  final role = ref.read(meProvider)?.role ?? Role.unknown;
  if (role == Role.partner || role == Role.admin) {
    final r = await api.get<Map<String, dynamic>>('/audit-verify');
    final ok = r['ok'] == true;
    final n = (r['events'] as num?)?.toInt() ?? 0;
    return ChainCheck(ok: ok, text: ok ? 'Chain verified · ${_thousands(n)} firm events' : '${r['tampered'] ?? 0} tampered · ${r['orphaned'] ?? 0} orphaned');
  }
  final r = await api.get<Map<String, dynamic>>('/matters/${Uri.encodeComponent(id)}/audit', query: {'format': 'json'});
  final integrity = '${r['integrity'] ?? ''}';
  final ok = integrity == 'All events verified';
  return ChainCheck(ok: ok, text: ok ? 'Chain verified · ${r['events'] ?? 0} events' : integrity);
}, retry: (_, _) => null);

String _thousands(int n) => n.toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');

/// Plain areas instead of event codes (the web's `EVENT_AREA`).
const _eventAreas = {
  'model': 'Lisa read',
  'plan': 'Plan',
  'step': 'Plan step',
  'objective': 'Objective',
  'source': 'Document',
  'matter': 'Matter',
  'workproduct': 'Work product',
  'review': 'Review',
  'tabular': 'Review grid',
  'deadlines': 'Calendar',
  'evidence': 'Evidence',
  'judgment': 'Judgment',
  'approval': 'Approval',
  'policy': 'Policy',
  'access': 'Access',
  'people': 'People',
  'monitor': 'Monitoring',
  'library': 'Library',
  'security': 'Security',
  'compliance': 'Compliance',
  'wall': 'Ethical wall',
  'system': 'System',
};

String eventArea(String type) {
  final head = type.split('.').first;
  final known = _eventAreas[head];
  if (known != null) return known;
  final words = head.replaceAll('_', ' ');
  return words.isEmpty ? 'Event' : '${words[0].toUpperCase()}${words.substring(1)}';
}

bool _isPolicy(AuditEvent e) => RegExp(r'^(policy|access|approval|plan\.approved|objective)').hasMatch(e.type);

enum ActivityFilter {
  all('All'),
  lisa('Lisa'),
  people('People'),
  policy('Policy and approvals'),
  model('Lisa reading');

  const ActivityFilter(this.label);

  final String label;

  bool test(AuditEvent e) => switch (this) {
    all => true,
    lisa => e.actorType == ActorType.lisa && e.type != 'model.call',
    people => e.actorType == ActorType.user,
    policy => _isPolicy(e),
    model => e.type == 'model.call',
  };
}

/// Activity: the matter's append-only, hash-chained audit trail, with the
/// chain check, filters and the CSV export to the share sheet.
class ActivityTab extends ConsumerStatefulWidget {
  const ActivityTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<ActivityTab> createState() => _ActivityTabState();
}

class _ActivityTabState extends ConsumerState<ActivityTab> {
  var _filter = ActivityFilter.all;
  var _exporting = false;

  Future<void> _export(Rect? origin) async {
    if (_exporting) return;
    setState(() => _exporting = true);
    try {
      final shared = await downloadAndShare(
        context,
        ref,
        '/matters/${Uri.encodeComponent(widget.matterId)}/audit?format=csv',
        preparing: 'Preparing the audit trail…',
        origin: origin,
      );
      if (shared && mounted) AppToast.show(context, 'Audit trail exported. The export itself is logged.', tone: ToastTone.success);
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final value = ref.watch(_eventsProvider(widget.matterId));
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    final check = ref.watch(chainCheckProvider(widget.matterId));
    final items = value.value ?? const <EventView>[];
    final now = DateTime.now();
    final reads = items.where((v) => v.event.type == 'model.call');
    final readCost = reads.fold<double>(0, (a, v) => a + v.event.costUsd);
    final cost = (matter?.health.costUsd ?? 0) > 0 ? matter!.health.costUsd : readCost;
    final shown = [
      for (final v in items)
        if (_filter.test(v.event)) v,
    ];

    final (IconData icon, Color color, String headline) = switch (check) {
      AsyncData(:final value) => (value.ok ? Icons.verified_user_outlined : Icons.gpp_bad_outlined, value.ok ? status.ok : status.blocked, value.text),
      AsyncError() => (Icons.verified_user_outlined, status.mutedFg, 'Append-only audit trail'),
      _ => (Icons.hourglass_empty_rounded, status.mutedFg, 'Verifying the hash chain…'),
    };

    final rows = !value.hasValue || shown.isEmpty ? 0 : shown.length;
    return TabSlivers(
      waitFor: matterEventsQuery(widget.matterId),
      slivers: [
        SliverList.list(
          children: [
            const SizedBox(height: Space.stack),
            TabPanel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    liveRegion: true,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(icon, size: 22, color: color),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(headline, style: text.body.weight(500)),
                              const SizedBox(height: 2),
                              Text(
                                'Hash-chained and append-only. No one, including Lisa, can edit or delete an event.',
                                style: text.meta.copyWith(fontSize: 13),
                              ),
                              if (check.hasError) Text('Could not verify the chain just now.', style: text.meta.copyWith(fontSize: 13, color: status.blocked)),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(usd(cost), style: text.body.copyWith(fontSize: 18, fontFeatures: const [FontFeature.tabularFigures()]).weight(600)),
                  Text('API-equivalent · ${countOf(reads.length, 'read')}', style: text.meta.copyWith(fontSize: 12.5)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Builder(
                        builder: (button) => OutlinedButton.icon(
                          style: compactButton(),
                          onPressed: _exporting ? null : () => _export(NativeUi.rectOf(button)),
                          icon: const Icon(Icons.ios_share_rounded, size: 18),
                          label: const Text('Export CSV'),
                        ),
                      ),
                      TextButton(
                        style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                        onPressed: check.isLoading ? null : () => ref.invalidate(chainCheckProvider(widget.matterId)),
                        child: const Text('Re-verify'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final f in ActivityFilter.values)
                    if (f == ActivityFilter.all || f == _filter || items.any((v) => f.test(v.event)))
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(
                          selected: _filter == f,
                          showCheckmark: false,
                          materialTapTargetSize: MaterialTapTargetSize.padded,
                          label: Text('${f.label} ${items.where((v) => f.test(v.event)).length}'),
                          onSelected: (_) => setState(() => _filter = f),
                        ),
                      ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            if (value.isLoading && !value.hasValue)
              const SectionSkeleton(rows: 6)
            else if (value.hasError && !value.hasValue)
              FailedLine(error: value.error!, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll())
            else if (shown.isEmpty)
              QuietLine(items.isEmpty ? 'No activity yet.' : 'No events for this filter.'),
          ],
        ),
        // Up to 500 rows: built as they scroll into view.
        SliverList.builder(
          itemCount: rows,
          itemBuilder: (context, i) => _RowFrame(
            first: i == 0,
            last: i == rows - 1,
            child: _EventRow(view: shown[i], now: now),
          ),
        ),
        if (items.length >= 500)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(
                'Showing the latest 500 events. Export CSV for the full trail.',
                textAlign: TextAlign.center,
                style: text.meta.copyWith(fontSize: 12.5),
              ),
            ),
          ),
      ],
    );
  }
}

/// One row of a card that is drawn row by row: sides always, rounded top on the
/// first, rounded bottom on the last, a hairline between.
class _RowFrame extends StatelessWidget {
  const _RowFrame({required this.first, required this.last, required this.child});

  final bool first;
  final bool last;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final side = BorderSide(color: status.border);
    const r = Radius.circular(12);
    return Material(
      color: Theme.of(context).colorScheme.surfaceContainerLowest,
      clipBehavior: Clip.antiAlias,
      shape: _RowBorder(side: side, first: first, last: last, radius: r),
      child: child,
    );
  }
}

/// The outline of one row of a card: sides, plus the top edge and rounded
/// corners on the first row, the bottom edge and corners on the last, and a
/// hairline on top of every row after the first.
class _RowBorder extends OutlinedBorder {
  const _RowBorder({super.side, required this.first, required this.last, required this.radius});

  final bool first;
  final bool last;
  final Radius radius;

  BorderRadius get _radius => BorderRadius.only(
    topLeft: first ? radius : Radius.zero,
    topRight: first ? radius : Radius.zero,
    bottomLeft: last ? radius : Radius.zero,
    bottomRight: last ? radius : Radius.zero,
  );

  @override
  OutlinedBorder copyWith({BorderSide? side}) => _RowBorder(side: side ?? this.side, first: first, last: last, radius: radius);

  @override
  EdgeInsetsGeometry get dimensions => EdgeInsets.all(side.width);

  @override
  Path getInnerPath(Rect rect, {TextDirection? textDirection}) => Path()..addRRect(_radius.toRRect(rect).deflate(side.width));

  @override
  Path getOuterPath(Rect rect, {TextDirection? textDirection}) => Path()..addRRect(_radius.toRRect(rect));

  @override
  void paint(Canvas canvas, Rect rect, {TextDirection? textDirection}) {
    final paint = side.toPaint();
    final rr = _radius.toRRect(rect.deflate(side.width / 2));
    final path = Path()..addRRect(rr);
    // Sides and the rounded ends; the edge shared with the next row is drawn by that row.
    canvas.save();
    if (!last) canvas.clipRect(Rect.fromLTRB(rect.left - 1, rect.top - 1, rect.right + 1, rect.bottom - side.width));
    canvas.drawPath(path, paint);
    canvas.restore();
  }

  @override
  ShapeBorder scale(double t) => _RowBorder(side: side.scale(t), first: first, last: last, radius: radius * t);
}

class _EventRow extends StatelessWidget {
  const _EventRow({required this.view, required this.now});

  final EventView view;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final e = view.event;
    final policy = _isPolicy(e);
    final actor = e.actorLabel.isNotEmpty ? e.actorLabel : (e.actorType == ActorType.system ? 'System' : 'Lisa');
    final Widget avatar = switch (e.actorType) {
      ActorType.lisa => const LisaMark(size: 24),
      ActorType.user => Avatar(name: e.actorLabel, size: 24),
      _ => Container(
        width: 24,
        height: 24,
        decoration: BoxDecoration(color: status.muted, shape: BoxShape.circle),
        child: Icon(Icons.settings_outlined, size: 14, color: status.mutedFg),
      ),
    };
    final tone = ToneColors.of(context, policy ? Tone.judgment : Tone.muted);
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ExcludeSemantics(child: avatar),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: actor,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      const TextSpan(text: ' '),
                      TextSpan(text: summaryAfterActor(plainSummary(e.summary, model: e.model), actor)),
                    ],
                  ),
                  style: text.body.copyWith(fontSize: 14, height: 1.4),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                      decoration: BoxDecoration(color: policy ? tone.background : status.muted, borderRadius: BorderRadius.circular(4)),
                      child: Text(eventArea(e.type), style: text.meta.copyWith(fontSize: 12, color: policy ? tone.foreground : null)),
                    ),
                    Tooltip(
                      message: e.created == null ? '' : dateTime(e.created!.toIso8601String()),
                      child: Text(relTimeAt(e.created, now: now), style: text.meta.copyWith(fontSize: 12)),
                    ),
                    if (e.costUsd > 0) Text(usd(e.costUsd), style: text.meta.copyWith(fontSize: 12)),
                    if (view.hash.isNotEmpty)
                      Tooltip(
                        message: view.hash,
                        triggerMode: TooltipTriggerMode.tap,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.fingerprint, size: 13, color: status.mutedFg),
                            const SizedBox(width: 2),
                            Text(
                              view.hash.length > 10 ? view.hash.substring(0, 10) : view.hash,
                              style: text.mono.copyWith(fontSize: 11.5, color: status.mutedFg),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
