import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/avatar.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import '../settings/settings_common.dart';

const firmEventsQuery = LiveQuery('events', sort: '-created', perPage: 50);

/// Audit and integrity: the firm-wide hash chain, checked on the server
/// (`GET /api/os/audit-verify`), and the latest firm events, live.
class AuditPage extends ConsumerStatefulWidget {
  const AuditPage({super.key});

  @override
  ConsumerState<AuditPage> createState() => _AuditPageState();
}

class _AuditPageState extends ConsumerState<AuditPage> {
  final _verify = GlobalKey<ApiLoadState<Map<String, dynamic>>>();
  var _checking = false;

  Future<void> _check() async {
    setState(() => _checking = true);
    await _verify.currentState?.reload();
    if (mounted) setState(() => _checking = false);
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final async = ref.watch(liveListProvider(firmEventsQuery));
    final records = async.value;

    final List<Widget> events;
    if (records == null && !async.hasError) {
      events = const [SkeletonList(count: 5, padding: EdgeInsets.zero)];
    } else if (records == null) {
      final e = async.error;
      events = [
        if (e is ApiError && e.isForbidden)
          const ErrorState.noAccess()
        else
          ErrorState(title: "Couldn't load the events", message: e is ApiError ? e.message : null, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll()),
      ];
    } else if (records.isEmpty) {
      events = [EmptyState(icon: Icons.history, title: 'No events yet', body: 'Opening a ${terms.matter}, running a plan or changing a policy writes here.')];
    } else {
      events = [
        SettingsGroup(
          footer: 'Firm events, plus events on ${terms.matters} you can see. Ethical walls apply here too.',
          children: [for (final r in records) _EventRow(event: AuditEvent.fromRecord(r))],
        ),
      ];
    }

    return SubPage(
      title: 'Audit and integrity',
      onRefresh: () async {
        ref.read(liveRefreshProvider.notifier).refreshAll();
        await _check();
      },
      children: [
        Text('Append-only and hash-chained: altering any past event breaks the chain, and verification shows where.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        SettingsGroup(
          title: 'Chain verification',
          action: TextButton.icon(
            onPressed: _checking ? null : _check,
            icon: const Icon(Icons.refresh_rounded, size: 18),
            label: const Text('Verify now'),
          ),
          children: [
            GroupBody(
              child: ApiLoad<Map<String, dynamic>>(
                key: _verify,
                load: (api) => api.get<Map<String, dynamic>>('/audit-verify'),
                errorTitle: 'Verification failed',
                builder: (context, v, _) {
                  final ok = v['ok'] == true;
                  final tampered = (v['tampered'] as num?)?.toInt() ?? 0;
                  final orphaned = (v['orphaned'] as num?)?.toInt() ?? 0;
                  final count = (v['events'] as num?)?.toInt() ?? 0;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Semantics(
                        liveRegion: true,
                        child: Row(
                          children: [
                            Icon(ok ? Icons.verified_user_outlined : Icons.gpp_bad_outlined, color: ok ? status.ok : status.blocked),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                ok ? 'Intact: no tampering detected' : 'Integrity failure',
                                style: text.title.copyWith(fontSize: 17, color: ok ? status.ok : status.blocked),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: Space.x3),
                      Text('$count events checked · $tampered hash mismatches · $orphaned broken links', style: text.body),
                      const SizedBox(height: 6),
                      Text('Recomputed on the server across the firm ${ago('${v['checked_at'] ?? ''}')}. ${terms.Matter} exports carry each event\'s hash.', style: text.meta),
                    ],
                  );
                },
              ),
            ),
          ],
        ),
        Text('RECENT FIRM EVENTS', style: text.section),
        const SizedBox(height: 8),
        ...events,
      ],
    );
  }
}

class _EventRow extends StatelessWidget {
  const _EventRow({required this.event});

  final AuditEvent event;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final e = event;
    final actor = e.actorLabel.isNotEmpty ? e.actorLabel : e.actorType.wire;
    // Summaries often open with the actor's name; show it once.
    final summary = e.summary.startsWith('$actor ') ? e.summary.substring(actor.length + 1) : e.summary;
    final Widget mark = switch (e.actorType) {
      ActorType.lisa => const LisaMark(size: 22),
      ActorType.user => Avatar(name: actor, size: 22),
      _ => Container(
        width: 22,
        height: 22,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: status.muted, shape: BoxShape.circle),
        child: Text('SYS', style: text.mono.copyWith(fontSize: 7, color: status.mutedFg)),
      ),
    };
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(padding: const EdgeInsets.only(top: 2), child: ExcludeSemantics(child: mark)),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text.rich(
                  TextSpan(children: [
                    TextSpan(text: actor, style: text.body.weight(500)),
                    TextSpan(text: summary.startsWith(':') || e.summary.startsWith('$actor ') ? ' $summary' : ' · $summary', style: text.body),
                  ]),
                ),
                const SizedBox(height: 2),
                Text(
                  [e.type, if (e.model.isNotEmpty) e.model, if (e.created != null) agoAt(e.created)].join(' · '),
                  style: text.meta.copyWith(fontSize: 12),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
