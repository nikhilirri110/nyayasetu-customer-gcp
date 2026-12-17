import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import '../settings/settings_common.dart';
import 'admin_data.dart';

const evaluationsQuery = LiveQuery('evaluations', sort: '-run_at,-created');

/// A metric value as the web shows it: a fraction as a percentage, whole
/// numbers with separators, others to three places.
String metricValue(Object? v) {
  if (v is! num) return '$v';
  if (v > 0 && v <= 1 && v != v.roundToDouble()) return '${(v * 100).toStringAsFixed(1)}%';
  if (v == v.roundToDouble()) {
    final s = v.toInt().toString();
    return s.replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  }
  return double.parse(v.toStringAsFixed(3)).toString();
}

/// "presence_f1" as "Presence f1".
String metricLabel(String k) {
  final s = k.replaceAll('_', ' ').trim();
  return s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);
}

/// Evaluations (read only): benchmark runs per dataset and exact model id.
class EvaluationsPage extends ConsumerWidget {
  const EvaluationsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final async = ref.watch(liveListProvider(evaluationsQuery));
    final records = async.value;
    final List<Widget> body;
    if (records == null && !async.hasError) {
      body = const [SkeletonList(count: 3, padding: EdgeInsets.zero)];
    } else if (records == null) {
      final e = async.error;
      body = [
        if (e is ApiError && e.isForbidden)
          const ErrorState.noAccess()
        else
          ErrorState(title: "Couldn't load the evaluations", message: e is ApiError ? e.message : null, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll()),
      ];
    } else if (records.isEmpty) {
      body = const [EmptyState(icon: Icons.science_outlined, title: 'No evaluation runs yet', body: 'Each benchmark run shows its dataset, model and metrics here.')];
    } else {
      body = [
        for (final r in records)
          Builder(builder: (context) {
            final e = EvaluationRun.fromRecord(r);
            final when = e.runAt ?? e.created;
            return SettingsGroup(
              children: [
                GroupBody(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(noDash(e.name), style: text.title.copyWith(fontSize: 17)),
                      const SizedBox(height: 2),
                      Text([noDash(e.dataset), e.model, if (when != null) shortDateAt(when)].where((s) => s.isNotEmpty).join(' · '), style: text.meta),
                      const SizedBox(height: Space.stack),
                      if (e.metrics.isEmpty)
                        Text('No metrics recorded.', style: text.meta)
                      else
                        Wrap(
                          spacing: 20,
                          runSpacing: 12,
                          children: [
                            for (final m in e.metrics.entries)
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(metricLabel(m.key), style: text.meta),
                                  Text(metricValue(m.value), style: text.title.copyWith(fontSize: 20)),
                                ],
                              ),
                          ],
                        ),
                      if (e.notes.isNotEmpty) ...[
                        const SizedBox(height: Space.stack),
                        Text(noDash(e.notes), style: text.meta.copyWith(height: 1.4)),
                      ],
                    ],
                  ),
                ),
              ],
            );
          }),
      ];
    }
    return SubPage(
      title: 'Evaluations',
      onRefresh: () async => ref.read(liveRefreshProvider.notifier).refreshAll(),
      children: [
        Text('Benchmarks on legal workflows, per dataset and exact model id.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        ...body,
      ],
    );
  }
}
