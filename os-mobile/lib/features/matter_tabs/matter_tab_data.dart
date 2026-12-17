import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/api/api_client.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../matters/matter_controller.dart' show matterFilter, matterIssuesQuery;
import '../today/today_data.dart' show Part;

// ---------------------------------------------------------------------------
// What the Plan, Issues, Court, Work, Review, Graph, Activity and Closure tabs
// read beyond the matter screen's shared lists (matter_controller.dart): the
// same records and filters as the web's MatterDataProvider and tabs, through
// PocketBase as the signed-in person.
// ---------------------------------------------------------------------------

Part<List<R>> _part<R>(Ref ref, LiveQuery q, R Function(RecordModel) build) {
  final v = ref.watch(liveListProvider(q));
  final records = v.value;
  if (records != null) return Part<List<R>>([for (final r in records) build(r)]);
  if (v.hasError) return Part<List<R>>(<R>[], error: v.error);
  return Part<List<R>>(<R>[], loading: true);
}

// ---------------------------------------------------------------- plan steps

/// A plan step with what the model does not carry: its output summary and the
/// parameters it was started with (a review grid's title and questions).
class StepView {
  const StepView(this.step, {this.output = '', this.params = const {}});

  factory StepView.fromRecord(RecordModel r) {
    final out = Fields.fromJson(r.data['output']);
    final params = r.data['params'];
    return StepView(
      PlanStep.fromRecord(r),
      output: out.str('summary'),
      params: params is Map ? Map<String, dynamic>.from(params) : const {},
    );
  }

  final PlanStep step;

  /// `output.summary`: what the step produced, in a line.
  final String output;
  final Map<String, dynamic> params;
}

/// Every step of every plan on the matter, in plan order.
LiveQuery matterStepsQuery(String id) => LiveQuery('plan_steps', filter: matterFilter(id), sort: 'seq', perPage: 500);

final matterStepsProvider = Provider.autoDispose.family<Part<List<StepView>>, String>(
  (ref, id) => _part(ref, matterStepsQuery(id), StepView.fromRecord),
);

// ---------------------------------------------------------------- issues

/// The register reference of every issue ("R-07"): numbered by when each was
/// found, superseded ones included, so a reference never moves (the web's `issueRef`).
final issueRefsProvider = Provider.autoDispose.family<Map<String, String>, String>((ref, id) {
  final records = ref.watch(liveListProvider(matterIssuesQuery(id))).value ?? const <RecordModel>[];
  final sorted = [...records]
    ..sort((a, b) {
      final ca = a.getStringValue('created');
      final cb = b.getStringValue('created');
      final byDate = ca.compareTo(cb);
      return byDate != 0 ? byDate : a.id.compareTo(b.id);
    });
  return {for (var n = 0; n < sorted.length; n++) sorted[n].id: 'R-${(n + 1).toString().padLeft(2, '0')}'};
});

/// Document titles by id, for the register and the review grid.
LiveQuery matterSourceTitlesQuery(String id) =>
    LiveQuery('sources', filter: matterFilter(id), sort: 'title', fields: 'id,title,filename,status,kind,supersedes,created,counterparty', perPage: 500, all: true);

final sourceTitlesProvider = Provider.autoDispose.family<Map<String, String>, String>((ref, id) {
  final records = ref.watch(liveListProvider(matterSourceTitlesQuery(id))).value ?? const <RecordModel>[];
  return {
    for (final r in records)
      r.id: r.getStringValue('title').isNotEmpty ? r.getStringValue('title') : r.getStringValue('filename'),
  };
});

/// The order evidence is listed in: the document first, then the playbook, then authorities.
int authorityRank(AuthorityType t) => switch (t) {
  AuthorityType.clientDocument => 0,
  AuthorityType.firmPrecedent => 1,
  AuthorityType.primaryAuthority => 2,
  AuthorityType.persuasiveAuthority => 3,
  AuthorityType.secondarySource => 4,
  AuthorityType.modelInference => 5,
  AuthorityType.unknown => 9,
};

/// Every evidence record on the matter that backs an issue, by issue, best first.
LiveQuery matterIssueEvidenceQuery(String id) => LiveQuery(
  'evidence',
  filter: matterFilter(id, 'issue != ""'),
  sort: 'created',
  fields: 'id,matter,issue,source,locator,authority_type,verified,match',
  perPage: 500,
  all: true,
);

final evidenceByIssueProvider = Provider.autoDispose.family<Map<String, List<Evidence>>, String>((ref, id) {
  final records = ref.watch(liveListProvider(matterIssueEvidenceQuery(id))).value ?? const <RecordModel>[];
  final out = <String, List<Evidence>>{};
  for (final r in records) {
    final e = Evidence.fromRecord(r);
    if (e.issue.isEmpty) continue;
    (out[e.issue] ??= []).add(e);
  }
  for (final list in out.values) {
    list.sort((a, b) => authorityRank(a.authorityType).compareTo(authorityRank(b.authorityType)));
  }
  return out;
});

/// The clause behind an issue: the first matter-document evidence, else the first of any.
Evidence? primaryEvidence(List<Evidence>? list) =>
    list?.where((e) => e.authorityType == AuthorityType.clientDocument).firstOrNull ?? list?.firstOrNull;

// ---------------------------------------------------------------- work product

/// The fields a list of work product needs (not the text or the grid).
const workListFields =
    'id,collectionId,collectionName,matter,kind,title,status,version,plan,step,citations_total,citations_verified,author,approved_by,approved_at,created,updated';

LiveQuery matterWorkQuery(String id) => LiveQuery('work_products', filter: matterFilter(id), sort: '-created', fields: workListFields, perPage: 200);

final matterWorkProvider = Provider.autoDispose.family<Part<List<WorkProduct>>, String>(
  (ref, id) => _part(ref, matterWorkQuery(id), WorkProduct.fromRecord),
);

/// Review grids carry their table in `data`.
LiveQuery matterGridsQuery(String id) =>
    LiveQuery('work_products', filter: matterFilter(id, 'kind = "tabular_review"'), sort: '-created', perPage: 50);

final matterGridsProvider = Provider.autoDispose.family<Part<List<WorkProduct>>, String>(
  (ref, id) => _part(ref, matterGridsQuery(id), WorkProduct.fromRecord),
);

// ---------------------------------------------------------------- jobs

/// One of Lisa's background jobs (collection `lisa_jobs`): a hearing bundle, a closure draft.
class LisaJob {
  const LisaJob({this.id = '', this.kind = '', this.ref = '', this.status = '', this.workProduct = '', this.error = ''});

  factory LisaJob.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return LisaJob(
      id: r.id,
      kind: f.str('kind'),
      ref: f.str('ref'),
      status: f.str('status'),
      workProduct: Fields.fromJson(f.data['output']).str('work_product'),
      error: f.str('error'),
    );
  }

  final String id;
  final String kind;

  /// What the job is about (the hearing's deadline id).
  final String ref;

  /// `queued`, `running`, `done` or `failed`.
  final String status;
  final String workProduct;
  final String error;

  bool get working => status == 'queued' || status == 'running';
}

LiveQuery matterJobsQuery(String id, String kind) =>
    LiveQuery('lisa_jobs', filter: matterFilter(id, 'kind = "$kind"'), sort: '-created', perPage: 20);

final matterJobsProvider = Provider.autoDispose.family<List<LisaJob>, (String, String)>((ref, key) {
  final records = ref.watch(liveListProvider(matterJobsQuery(key.$1, key.$2))).value ?? const <RecordModel>[];
  return [for (final r in records) LisaJob.fromRecord(r)];
});

// ---------------------------------------------------------------- writes

String _id(String id) => Uri.encodeComponent(id);

/// `POST /api/os/plans/:id`.
Future<void> planAction(OsApi api, String planId, String action, {List<String>? skip, String? objective}) => api.post<Object?>('/plans/${_id(planId)}', {
  'action': action,
  'skip': ?skip,
  'objective': ?objective,
});

/// `POST /api/os/issues/:id`.
Future<void> issueAction(OsApi api, String issueId, String action, {String resolution = '', String? reading, String? assignee}) =>
    api.post<Object?>('/issues/${_id(issueId)}', {
      'action': action,
      'resolution': resolution,
      if (reading != null && reading.isNotEmpty) 'reading': reading,
      'assignee': ?assignee,
    });
