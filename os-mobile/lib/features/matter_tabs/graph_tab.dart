import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/platform_only_screen.dart' show webLauncherProvider;
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../evidence/source_viewer.dart';
import '../matters/matter_controller.dart';
import '../today/today_common.dart';
import 'matter_tab_data.dart';
import 'tab_kit.dart';

LiveQuery matterGraphQuery(String id) => LiveQuery('matter_graphs', filter: matterFilter(id), sort: '-updated', perPage: 1);

final _graphProvider = Provider.autoDispose.family<AsyncValue<MatterGraph?>, String>((ref, id) {
  final v = ref.watch(liveListProvider(matterGraphQuery(id)));
  return v.whenData((rows) => rows.isEmpty ? null : MatterGraph.fromRecord(rows.first));
});

(String, IconData, Tone) insightView(InsightKind k) => switch (k) {
  InsightKind.contradiction => ('Contradiction', Icons.warning_amber_rounded, Tone.blocked),
  InsightKind.bridge => ('Bridge', Icons.hub_outlined, Tone.primary),
  InsightKind.gap => ('Gap in the record', Icons.blur_circular_outlined, Tone.run),
  InsightKind.pattern => ('Pattern', Icons.repeat_rounded, Tone.ok),
  InsightKind.timeline => ('Timeline', Icons.schedule_rounded, Tone.judgment),
  InsightKind.perspective => ('Other side’s view', Icons.visibility_outlined, Tone.primary),
  InsightKind.unknown => ('Insight', Icons.lightbulb_outline, Tone.muted),
};

/// The matter's graph on the web, where the full map is.
Uri _graphWebUri(String baseUrl, String matterId) =>
    Uri.parse('$baseUrl/matters/${Uri.encodeComponent(matterId)}').replace(queryParameters: {'tab': 'graph'});

/// Graph: the people, organisations, events, laws and facts across the
/// matter's documents and how they connect, as a list to read on the phone.
/// The map itself is for a large screen; the graph is built (or refreshed)
/// from here.
class GraphTab extends ConsumerStatefulWidget {
  const GraphTab({super.key, required this.matterId});

  final String matterId;

  @override
  ConsumerState<GraphTab> createState() => _GraphTabState();
}

class _GraphTabState extends ConsumerState<GraphTab> {
  var _requesting = false;
  final _expanded = <GraphNodeType>{};

  Future<void> _build() async {
    if (_requesting) return;
    setState(() => _requesting = true);
    try {
      await ref.read(osApiProvider).post<Object?>('/matters/${Uri.encodeComponent(widget.matterId)}/graph', <String, Object>{});
      if (mounted) AppToast.show(context, 'Lisa is building the knowledge graph.', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _requesting = false);
    }
  }

  Future<void> _openOnWeb() async {
    final opened = await ref.read(webLauncherProvider)(_graphWebUri(ref.read(siteProvider).baseUrl, widget.matterId));
    if (!opened && mounted) AppToast.show(context, 'Could not open the web browser.', tone: ToastTone.error);
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final value = ref.watch(_graphProvider(widget.matterId));
    final sources = ref.watch(liveListProvider(matterSourceTitlesQuery(widget.matterId))).value ?? const <RecordModel>[];
    final superseded = {for (final s in sources) if (s.getStringValue('supersedes').isNotEmpty) s.getStringValue('supersedes')};
    final readable = [
      for (final s in sources)
        if (const {'indexed', 'reviewed', 'reviewing'}.contains(s.getStringValue('status')) && !superseded.contains(s.id)) s,
    ];

    if (value.isLoading && !value.hasValue) {
      return ListView(padding: const EdgeInsets.all(16), children: const [Skeleton(height: 120, radius: 12), SizedBox(height: Space.stack), Skeleton(height: 200, radius: 12)]);
    }
    if (value.hasError && !value.hasValue) {
      return TabList(children: [const SizedBox(height: Space.stack), FailedLine(error: value.error!, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll())]);
    }
    final rec = value.value;
    final graph = rec?.graph;
    final working = rec != null && (rec.status == GraphBuildStatus.queued || rec.status == GraphBuildStatus.building);

    if (graph == null || graph.nodes.isEmpty) {
      Widget action;
      if (working) {
        action = _BuildProgress(rec: rec);
      } else if (rec?.status == GraphBuildStatus.failed) {
        action = Column(
          children: [
            Text(
              'The last build did not finish${rec!.error.isEmpty ? '' : ': ${dedash(rec.error.length > 160 ? rec.error.substring(0, 160) : rec.error)}'}.',
              textAlign: TextAlign.center,
              style: text.meta.copyWith(color: StatusColors.of(context).blocked),
            ),
            const SizedBox(height: Space.stack),
            FilledButton(onPressed: _requesting ? null : _build, child: const Text('Try again')),
          ],
        );
      } else {
        action = Column(
          children: [
            FilledButton(onPressed: _requesting || readable.isEmpty ? null : _build, child: const Text('Build the knowledge graph')),
            const SizedBox(height: 8),
            Text(
              readable.isEmpty ? 'Add documents to the ${terms.matter} first.' : 'About a minute for a typical ${terms.matter}. Stays inside the firm.',
              textAlign: TextAlign.center,
              style: text.meta.copyWith(fontSize: 13),
            ),
          ],
        );
      }
      return TabList(
        waitFor: matterGraphQuery(widget.matterId),
        children: [
          EmptyState(
            icon: Icons.hub_outlined,
            title: 'See how this ${terms.matter} fits together',
            body:
                'Lisa maps the people, organisations, events, laws and facts across ${readable.isEmpty ? 'every document' : readable.length == 1 ? 'the one document' : 'all ${readable.length} documents'}. '
                'Every link carries a verified quote, and she flags contradictions, bridges and gaps.',
            action: action,
          ),
        ],
      );
    }

    final byId = {for (final n in graph.nodes) n.id: n};
    final builtAt = rec!.builtAt ?? graph.builtAt;
    final newDocs = builtAt == null ? 0 : readable.where((s) => (parseStamp(s.getStringValue('created')) ?? DateTime(0)).isAfter(builtAt)).length;
    final insights = [...graph.insights]..sort((a, b) => _weight(a.weight).compareTo(_weight(b.weight)));
    final types = [for (final t in GraphNodeType.values) if (graph.nodes.any((n) => n.type == t)) t];
    final stats = graph.stats;

    return TabList(
      waitFor: matterGraphQuery(widget.matterId),
      children: [
        const SizedBox(height: 8),
        TabPanel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (graph.headline.isNotEmpty) ...[Text(dedash(graph.headline), style: text.title.copyWith(fontSize: 19, height: 1.35)), const SizedBox(height: 8)],
              Text(
                [
                  '${stats.entities > 0 ? stats.entities : graph.nodes.length} entities',
                  '${stats.relations > 0 ? stats.relations : graph.edges.length} links',
                  if (stats.documents > 0) '${stats.documents} documents',
                  if (stats.verifiedPct > 0) '${stats.verifiedPct.round()}% of links verified',
                ].join(' · '),
                style: text.meta.copyWith(fontSize: 13.5),
              ),
              if (builtAt != null) ...[const SizedBox(height: 2), Text('Built ${relTimeAt(builtAt)}', style: text.meta.copyWith(fontSize: 13))],
              if (working) ...[const SizedBox(height: Space.stack), _BuildProgress(rec: rec)],
              if (!working && newDocs > 0) ...[
                const SizedBox(height: 8),
                Text('${newDocs == 1 ? '1 document was' : '$newDocs documents were'} added since this was built.', style: text.meta.copyWith(fontSize: 13, color: StatusColors.of(context).judgment)),
              ],
              const SizedBox(height: Space.stack),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    style: compactButton(),
                    onPressed: working || _requesting ? null : _build,
                    icon: const Icon(Icons.refresh_rounded, size: 18),
                    label: const Text('Rebuild'),
                  ),
                  OutlinedButton.icon(
                    style: compactButton(),
                    onPressed: _openOnWeb,
                    icon: const Icon(Icons.open_in_new_rounded, size: 18),
                    label: const Text('Open the map on the web'),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text('The interactive map needs a larger screen. Open it on your desktop to trace paths and explore.', style: text.meta.copyWith(fontSize: 12.5)),
            ],
          ),
        ),
        if (insights.isNotEmpty)
          TodaySection(
            title: 'What Lisa sees',
            count: insights.length,
            child: TodayCard(
              children: [
                for (final i in insights)
                  TodayRowTap(
                    onTap: i.nodes.isEmpty ? null : () => _showInsight(context, i, byId),
                    child: _InsightRow(insight: i),
                  ),
              ],
            ),
          ),
        for (final t in types)
          TodaySection(
            title: t.plural,
            count: graph.nodes.where((n) => n.type == t).length,
            child: _EntityList(
              nodes: [for (final n in graph.nodes) if (n.type == t) n]..sort((a, b) => b.centrality.compareTo(a.centrality)),
              expanded: _expanded.contains(t),
              onExpand: () => setState(() => _expanded.add(t)),
              onOpen: (n) => _showNode(context, n, graph, byId),
            ),
          ),
      ],
    );
  }

  static int _weight(String w) => switch (w) {
    'high' => 0,
    'medium' => 1,
    _ => 2,
  };

  void _showInsight(BuildContext context, GraphInsight i, Map<String, GraphNode> byId) {
    final (label, _, _) = insightView(i.kind);
    AppSheet.show<void>(
      context,
      title: dedash(i.title),
      useRootNavigator: true,
      child: Builder(
        builder: (sheet) {
          final text = AppText.of(sheet);
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(label, style: text.meta.weight(500)),
              const SizedBox(height: 6),
              Text(dedash(i.detail), style: text.body.copyWith(height: 1.5)),
              const SizedBox(height: Space.stack),
              const CapsLabel('Involves'),
              const SizedBox(height: 6),
              for (final id in i.nodes)
                if (byId[id] != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Text('${byId[id]!.type.singular}: ${byId[id]!.label}', style: text.body.copyWith(fontSize: 14.5)),
                  ),
            ],
          );
        },
      ),
    );
  }

  void _showNode(BuildContext context, GraphNode n, GraphData graph, Map<String, GraphNode> byId) {
    final links = [
      for (final e in graph.edges)
        if (e.kind != 'shares' && (e.source == n.id || e.target == n.id)) (edge: e, other: byId[e.source == n.id ? e.target : e.source]),
    ]..removeWhere((l) => l.other == null);
    links.sort((a, b) => b.edge.weight.compareTo(a.edge.weight));
    AppSheet.show<void>(
      context,
      title: n.label,
      useRootNavigator: true,
      child: Builder(
        builder: (sheet) {
          final text = AppText.of(sheet);
          final status = StatusColors.of(sheet);
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text([n.type.singular, if (n.date.isNotEmpty) n.date, if (n.ref.isNotEmpty) n.ref].join(' · '), style: text.meta),
              if (n.summary.isNotEmpty) ...[const SizedBox(height: 8), Text(dedash(n.summary), style: text.body.copyWith(height: 1.5))],
              if (n.aliases.isNotEmpty) ...[const SizedBox(height: 6), Text('Also called ${n.aliases.join(', ')}', style: text.meta.copyWith(fontSize: 13))],
              const SizedBox(height: 6),
              Text('In ${n.sources.length == 1 ? '1 document' : '${n.sources.length} documents'} · ${links.length == 1 ? '1 link' : '${links.length} links'}', style: text.meta.copyWith(fontSize: 13)),
              if (links.isNotEmpty) ...[
                const SizedBox(height: 16),
                const CapsLabel('Links'),
                const SizedBox(height: 6),
                for (final l in links.take(30))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(text: l.edge.label.isEmpty ? l.edge.kind.replaceAll('_', ' ') : dedash(l.edge.label), style: TextStyle(color: status.mutedFg)),
                              const TextSpan(text: '  '),
                              TextSpan(text: l.other!.label, style: const TextStyle(fontWeight: FontWeight.w500)),
                            ],
                          ),
                          style: text.body.copyWith(fontSize: 14.5),
                        ),
                        for (final ev in l.edge.evidence.take(1)) _GraphQuote(evidence: ev),
                      ],
                    ),
                  ),
              ],
              if (n.evidence.isNotEmpty) ...[
                const SizedBox(height: Space.stack),
                const CapsLabel('Quotes'),
                for (final ev in n.evidence.take(5)) _GraphQuote(evidence: ev),
              ],
            ],
          );
        },
      ),
    );
  }
}

class _BuildProgress extends StatelessWidget {
  const _BuildProgress({required this.rec});

  final MatterGraph rec;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Semantics(
      liveRegion: true,
      child: Column(
        children: [
          ThinProgress(value: rec.progress < 4 ? 4 : rec.progress),
          const SizedBox(height: 8),
          Text(rec.status == GraphBuildStatus.queued ? 'Waiting for Lisa…' : (rec.note.isEmpty ? 'Building…' : dedash(rec.note)), style: text.meta.copyWith(fontSize: 13)),
        ],
      ),
    );
  }
}

class _InsightRow extends StatelessWidget {
  const _InsightRow({required this.insight});

  final GraphInsight insight;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final (label, icon, tone) = insightView(insight.kind);
    final color = ToneColors.of(context, tone).foreground;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 18, color: color),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: text.meta.copyWith(fontSize: 12.5, color: color).weight(500)),
              const SizedBox(height: 2),
              Text(dedash(insight.title), style: text.body.weight(500)),
              if (insight.detail.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(dedash(insight.detail), style: text.meta.copyWith(fontSize: 13.5), maxLines: 3, overflow: TextOverflow.ellipsis),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _EntityList extends StatelessWidget {
  const _EntityList({required this.nodes, required this.expanded, required this.onExpand, required this.onOpen});

  static const shown = 8;

  final List<GraphNode> nodes;
  final bool expanded;
  final VoidCallback onExpand;
  final ValueChanged<GraphNode> onOpen;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final list = expanded ? nodes : nodes.take(shown).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TodayCard(
          children: [
            for (final n in list)
              TodayRowTap(
                onTap: () => onOpen(n),
                label: '${n.type.singular}: ${n.label}',
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text(n.label, style: text.body.weight(500), maxLines: 2, overflow: TextOverflow.ellipsis)),
                        if (n.type == GraphNodeType.issue && n.tag.isNotEmpty) Pill(label: '${n.tag[0].toUpperCase()}${n.tag.substring(1)}', tone: n.tag == 'high' ? Tone.blocked : Tone.judgment),
                        if (n.date.isNotEmpty) Text(n.date, style: text.meta.copyWith(fontSize: 12.5)),
                      ],
                    ),
                    if (n.summary.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(dedash(n.summary), style: text.meta.copyWith(fontSize: 13.5), maxLines: 2, overflow: TextOverflow.ellipsis),
                    ],
                  ],
                ),
              ),
          ],
        ),
        if (!expanded && nodes.length > shown)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
              onPressed: onExpand,
              child: Text('Show all ${nodes.length}'),
            ),
          ),
      ],
    );
  }
}

/// A quote behind a link or an entity; opens the document at the passage.
class _GraphQuote extends StatelessWidget {
  const _GraphQuote({required this.evidence});

  final GraphEvidence evidence;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final ev = evidence;
    final placed = ev.end > ev.start;
    final quote = Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(ev.verified ? Icons.verified_user_outlined : Icons.gpp_maybe_outlined, size: 14, color: ev.verified ? status.ok : status.judgment),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              '“${dedash(ev.quote)}”${ev.locator.isEmpty ? '' : '  ${ev.locator}'}',
              style: text.meta.copyWith(fontFamily: text.title.fontFamily, fontSize: 13.5, height: 1.4),
              maxLines: 4,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
    if (ev.source.isEmpty) return quote;
    return InkWell(
      onTap: () => SourceViewer.show(
        context,
        sourceId: ev.source,
        start: placed ? ev.start : -1,
        end: placed ? ev.end : -1,
        label: ev.locator,
        status: ev.verified ? 'Quote verified against source' : 'Quote not verified',
        tone: ev.verified ? Tone.ok : Tone.judgment,
      ),
      child: quote,
    );
  }
}
