import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'record_reader.dart';

enum GraphBuildStatus implements WireEnum {
  idle('idle'),
  queued('queued'),
  building('building'),
  ready('ready'),
  failed('failed'),
  unknown('');

  const GraphBuildStatus(this.wire);

  @override
  final String wire;

  static GraphBuildStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum GraphNodeType implements WireEnum {
  document('document', 'Documents', 'Document'),
  person('person', 'People', 'Person'),
  organization('organization', 'Organizations', 'Organization'),
  place('place', 'Places', 'Place'),
  event('event', 'Events', 'Event'),
  law('law', 'Laws', 'Law'),
  asset('asset', 'Assets', 'Asset'),
  claim('claim', 'Claims & facts', 'Claim or fact'),
  issue('issue', 'Issues', 'Register issue'),
  unknown('', 'Other', 'Other');

  const GraphNodeType(this.wire, this.plural, this.singular);

  @override
  final String wire;
  final String plural;
  final String singular;

  static GraphNodeType fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum InsightKind implements WireEnum {
  contradiction('contradiction'),
  bridge('bridge'),
  gap('gap'),
  pattern('pattern'),
  timeline('timeline'),
  perspective('perspective'),
  unknown('');

  const InsightKind(this.wire);

  @override
  final String wire;

  static InsightKind fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A quote that backs a node or an edge.
@immutable
class GraphEvidence {
  const GraphEvidence({
    this.source = '',
    this.locator = '',
    this.quote = '',
    this.start = 0,
    this.end = 0,
    this.verified = false,
  });

  factory GraphEvidence.fromFields(Fields f) => GraphEvidence(
    source: f.str('source'),
    locator: f.str('locator'),
    quote: f.str('quote'),
    start: f.integer('start'),
    end: f.integer('end'),
    verified: f.boolean('verified'),
  );

  final String source;
  final String locator;
  final String quote;
  final int start;
  final int end;
  final bool verified;
}

@immutable
class GraphNode {
  const GraphNode({
    this.id = '',
    this.type = GraphNodeType.unknown,
    this.label = '',
    this.aliases = const [],
    this.summary = '',
    this.date = '',
    this.sources = const [],
    this.evidence = const [],
    this.community = 0,
    this.centrality = 0,
    this.degree = 0,
    this.tag = '',
    this.ref = '',
  });

  factory GraphNode.fromFields(Fields f) => GraphNode(
    id: f.str('id'),
    type: GraphNodeType.fromWire(f.data['type']),
    label: f.str('label'),
    aliases: f.strings('aliases'),
    summary: f.str('summary'),
    date: f.str('date'),
    sources: f.strings('sources'),
    evidence: f.objects('evidence', GraphEvidence.fromFields),
    community: f.integer('community'),
    centrality: f.number('centrality'),
    degree: f.integer('degree'),
    tag: f.str('tag'),
    ref: f.str('ref'),
  );

  final String id;
  final GraphNodeType type;
  final String label;
  final List<String> aliases;
  final String summary;

  /// For an event, when it happened, as written in the documents.
  final String date;
  final List<String> sources;
  final List<GraphEvidence> evidence;
  final int community;
  final double centrality;
  final int degree;

  /// For an issue node, its severity (`high`, `medium`, `low`).
  final String tag;

  /// For an issue node, its register reference.
  final String ref;
}

@immutable
class GraphEdge {
  const GraphEdge({
    this.id = '',
    this.source = '',
    this.target = '',
    this.kind = '',
    this.label = '',
    this.weight = 0,
    this.evidence = const [],
    this.docs = const [],
  });

  factory GraphEdge.fromFields(Fields f) => GraphEdge(
    id: f.str('id'),
    source: f.str('source'),
    target: f.str('target'),
    kind: f.str('kind'),
    label: f.str('label'),
    weight: f.number('weight'),
    evidence: f.objects('evidence', GraphEvidence.fromFields),
    docs: f.strings('docs'),
  );

  /// The node ids at each end.
  final String source;
  final String target;
  final String id;
  final String kind;
  final String label;
  final double weight;
  final List<GraphEvidence> evidence;
  final List<String> docs;
}

@immutable
class GraphCommunity {
  const GraphCommunity({this.id = 0, this.label = '', this.summary = '', this.size = 0});

  factory GraphCommunity.fromFields(Fields f) =>
      GraphCommunity(id: f.integer('id'), label: f.str('label'), summary: f.str('summary'), size: f.integer('size'));

  final int id;
  final String label;
  final String summary;
  final int size;
}

@immutable
class GraphInsight {
  const GraphInsight({
    this.id = '',
    this.kind = InsightKind.unknown,
    this.title = '',
    this.detail = '',
    this.nodes = const [],
    this.edges = const [],
    this.weight = '',
  });

  factory GraphInsight.fromFields(Fields f) => GraphInsight(
    id: f.str('id'),
    kind: InsightKind.fromWire(f.data['kind']),
    title: f.str('title'),
    detail: f.str('detail'),
    nodes: f.strings('nodes'),
    edges: f.strings('edges'),
    weight: f.str('weight'),
  );

  final String id;
  final InsightKind kind;
  final String title;
  final String detail;
  final List<String> nodes;
  final List<String> edges;

  /// `high`, `medium` or `low`.
  final String weight;
}

@immutable
class GraphStats {
  const GraphStats({
    this.documents = 0,
    this.entities = 0,
    this.relations = 0,
    this.communities = 0,
    this.verifiedPct = 0,
    this.byType = const {},
  });

  factory GraphStats.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    final by = Fields.fromJson(f.data['by_type']);
    return GraphStats(
      documents: f.integer('documents'),
      entities: f.integer('entities'),
      relations: f.integer('relations'),
      communities: f.integer('communities'),
      verifiedPct: f.number('verified_pct'),
      byType: Map.unmodifiable({
        for (final t in GraphNodeType.values)
          if (t != GraphNodeType.unknown && by.has(t.wire)) t: by.integer(t.wire),
      }),
    );
  }

  final int documents;
  final int entities;
  final int relations;
  final int communities;
  final double verifiedPct;
  final Map<GraphNodeType, int> byType;
}

/// The built graph itself (`matter_graphs.graph`). Large; list screens should ask
/// for the record without it (`fields`) and open it only on the Graph screen.
@immutable
class GraphData {
  const GraphData({
    this.builtAt,
    this.headline = '',
    this.nodes = const [],
    this.edges = const [],
    this.communities = const [],
    this.insights = const [],
    this.stats = const GraphStats(),
  });

  factory GraphData.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return GraphData(
      builtAt: f.date('built_at'),
      headline: f.str('headline'),
      nodes: f.objects('nodes', GraphNode.fromFields),
      edges: f.objects('edges', GraphEdge.fromFields),
      communities: f.objects('communities', GraphCommunity.fromFields),
      insights: f.objects('insights', GraphInsight.fromFields),
      stats: GraphStats.fromJson(f.data['stats']),
    );
  }

  final DateTime? builtAt;
  final String headline;
  final List<GraphNode> nodes;
  final List<GraphEdge> edges;
  final List<GraphCommunity> communities;
  final List<GraphInsight> insights;
  final GraphStats stats;
}

/// A matter's knowledge graph (collection `matter_graphs`).
class MatterGraph extends OsRecord {
  const MatterGraph({
    super.id,
    super.created,
    super.updated,
    this.matter = '',
    this.status = GraphBuildStatus.unknown,
    this.progress = 0,
    this.note = '',
    this.graph,
    this.stats = const GraphStats(),
    this.builtAt,
    this.costUsd = 0,
    this.error = '',
  });

  factory MatterGraph.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return MatterGraph(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      matter: f.str('matter'),
      status: GraphBuildStatus.fromWire(f.data['status']),
      progress: f.number('progress'),
      note: f.str('note'),
      graph: f.sub('graph') == null ? null : GraphData.fromJson(f.data['graph']),
      stats: GraphStats.fromJson(f.data['stats']),
      builtAt: f.date('built_at'),
      costUsd: f.number('cost_usd'),
      error: f.str('error'),
    );
  }

  final String matter;
  final GraphBuildStatus status;

  /// 0 to 100 while building.
  final double progress;
  final String note;

  /// Null until the graph is built, or when the record was fetched without it.
  final GraphData? graph;
  final GraphStats stats;
  final DateTime? builtAt;
  final double costUsd;
  final String error;
}
