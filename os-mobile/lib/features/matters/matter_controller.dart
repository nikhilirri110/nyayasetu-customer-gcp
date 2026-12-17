import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/pb/filters.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../today/today_data.dart' show Part, todayClockProvider;
import 'matter_ui.dart';

// ---------------------------------------------------------------------------
// What the matter screens read: the same records and filters as the web's
// MatterDataProvider (components/os/matter/data.tsx), through PocketBase as the
// signed-in person. Every tab of the matter screen reads these, so switching
// tabs shows what is already loaded and the whole screen moves together while
// Lisa works.
// ---------------------------------------------------------------------------

/// PocketBase filter for the records of one matter. The id can come from a
/// link, so quotes and backslashes in it are escaped.
String matterFilter(String id, [String also = '']) {
  final safe = id.replaceAll(r'\', r'\\').replaceAll('"', r'\"');
  return 'matter = "$safe"${also.isEmpty ? '' : ' && ($also)'}';
}

LiveRecordQuery matterRecordQuery(String id) => LiveRecordQuery('matters', id);

/// Newest first; a matter has a handful of plans.
LiveQuery matterPlansQuery(String id) => LiveQuery('plans', filter: matterFilter(id), sort: '-created', perPage: 50);

/// Every issue (a big matter has more than one page of them).
LiveQuery matterIssuesQuery(String id) => LiveQuery('issues', filter: matterFilter(id), sort: '-created', perPage: 500, all: true);

/// Only the approvals still waiting (the Approvals tab reads its own).
LiveQuery matterPendingApprovalsQuery(String id) =>
    LiveQuery('approvals', filter: matterFilter(id, 'status = "pending"'), sort: '-created', perPage: 50);

/// Open deadlines, earliest first.
LiveQuery matterDeadlinesQuery(String id) =>
    LiveQuery('deadlines', filter: matterFilter(id, 'status = "open"'), sort: 'due', perPage: 100);

/// Just what counting documents needs; the Documents tab reads the full records.
LiveQuery matterSourcesQuery(String id) =>
    LiveQuery('sources', filter: matterFilter(id), sort: 'folder,title', fields: 'id,matter,kind,status,supersedes', perPage: 500, all: true);

/// The matter brief is the work product that carries `data.brief` (the web finds
/// it among all of them); the newest first.
LiveQuery matterBriefQuery(String id) =>
    LiveQuery('work_products', filter: matterFilter(id, 'data.brief = true && status != "superseded"'), sort: '-created', perPage: 5);

/// The newest change report, for "What changed". Just enough to list it.
LiveQuery matterChangeReportQuery(String id) => LiveQuery(
  'work_products',
  filter: matterFilter(id, 'kind = "change_report"'),
  sort: '-created',
  perPage: 1,
  fields: 'id,matter,kind,title,status,created',
);

/// The latest audit lines; the Activity tab reads more.
LiveQuery matterRecentEventsQuery(String id) => LiveQuery('events', filter: matterFilter(id), sort: '-created', perPage: 20);

Part<List<R>> _part<R>(Ref ref, LiveQuery q, R Function(RecordModel) build) {
  final v = ref.watch(liveListProvider(q));
  final records = v.value;
  if (records != null) return Part<List<R>>([for (final r in records) build(r)]);
  if (v.hasError) return Part<List<R>>(<R>[], error: v.error);
  return Part<List<R>>(<R>[], loading: true);
}

/// The matter itself, live. An error arrives as an [ApiError]: forbidden or
/// notFound when the person may not (or can no longer) see it.
final matterProvider = Provider.autoDispose.family<AsyncValue<Matter>, String>(
  (ref, id) => ref.watch(liveRecordProvider(matterRecordQuery(id))).whenData(Matter.fromRecord),
);

final matterPlansProvider = Provider.autoDispose.family<Part<List<Plan>>, String>(
  (ref, id) => _part(ref, matterPlansQuery(id), Plan.fromRecord),
);

/// Issues that are not superseded (the web hides those everywhere).
final matterIssuesProvider = Provider.autoDispose.family<Part<List<Issue>>, String>((ref, id) {
  final part = _part(ref, matterIssuesQuery(id), Issue.fromRecord);
  return Part<List<Issue>>(
    [for (final i in part.data) if (i.status != IssueStatus.superseded) i],
    loading: part.loading,
    error: part.error,
  );
});

final matterPendingApprovalsProvider = Provider.autoDispose.family<Part<List<Approval>>, String>(
  (ref, id) => _part(ref, matterPendingApprovalsQuery(id), Approval.fromRecord),
);

final matterDeadlinesProvider = Provider.autoDispose.family<Part<List<Deadline>>, String>(
  (ref, id) => _part(ref, matterDeadlinesQuery(id), Deadline.fromRecord),
);

final matterSourcesProvider = Provider.autoDispose.family<Part<List<Source>>, String>(
  (ref, id) => _part(ref, matterSourcesQuery(id), Source.fromRecord),
);

/// The matter's brief, if Lisa has written one: the newest work product that is flagged as one.
final matterBriefProvider = Provider.autoDispose.family<Part<WorkProduct?>, String>((ref, id) {
  final part = _part(ref, matterBriefQuery(id), WorkProduct.fromRecord);
  // The query already asks for these; checking again keeps one stray record from standing in.
  final brief = part.data.where((w) => w.isBrief && w.status != WorkProductStatus.superseded).firstOrNull;
  return Part<WorkProduct?>(brief, loading: part.loading, error: part.error);
});

final matterChangeReportProvider = Provider.autoDispose.family<Part<WorkProduct?>, String>((ref, id) {
  final part = _part(ref, matterChangeReportQuery(id), WorkProduct.fromRecord);
  final report = part.data.where((w) => w.kind == WorkProductKind.changeReport).firstOrNull;
  return Part<WorkProduct?>(report, loading: part.loading, error: part.error);
});

final matterRecentEventsProvider = Provider.autoDispose.family<Part<List<AuditEvent>>, String>(
  (ref, id) => _part(ref, matterRecentEventsQuery(id), AuditEvent.fromRecord),
);

/// The plan the matter is on: the newest one that was not cancelled (the web's
/// `plan`). Null when there is none.
Plan? currentPlan(List<Plan> plans) {
  for (final p in plans) {
    if (p.status != PlanStatus.cancelled) return p;
  }
  return null;
}

/// The numbers that say where a matter stands, worked out once so the header,
/// the tab badges and Overview always agree. They follow the live lists (the
/// web computes them the same way); while a list has not arrived, or failed
/// with nothing to show, the matter's own stored `health` stands in.
class MatterStanding {
  const MatterStanding({
    this.openIssues = 0,
    this.highIssues = 0,
    this.judgments = 0,
    this.approvalsPending = 0,
    this.documents = 0,
    this.sourcesTotal = 0,
    this.sourcesReviewed = 0,
    this.nextTitle = '',
    this.nextDay,
  });

  final int openIssues;
  final int highIssues;
  final int judgments;
  final int approvalsPending;

  /// Documents in the matter, newer versions only (the Documents tab's count).
  final int documents;

  /// Documents Lisa reviews and how many she has (playbooks are not reviewed).
  final int sourcesTotal;
  final int sourcesReviewed;
  final String nextTitle;

  /// The next open deadline from today on; the earliest if all are past. Null when none.
  final CalendarDay? nextDay;
}

final matterStandingProvider = Provider.autoDispose.family<MatterStanding, String>((ref, id) {
  final health = ref.watch(matterProvider(id).select((m) => m.value?.health)) ?? MatterHealth.empty;
  final today = calendarToday(ref.watch(todayClockProvider)());
  final issues = ref.watch(matterIssuesProvider(id));
  final approvals = ref.watch(matterPendingApprovalsProvider(id));
  final sources = ref.watch(matterSourcesProvider(id));
  final deadlines = ref.watch(matterDeadlinesProvider(id));
  bool have(Part<Object?> p) => !p.loading && !p.failed;

  final active = [for (final i in issues.data) if (i.status.isActive) i];

  // Documents: a source is out of the count once another one supersedes it.
  final replaced = {for (final s in sources.data) if (s.supersedes.isNotEmpty) s.supersedes};
  final current = [for (final s in sources.data) if (!replaced.contains(s.id)) s];
  final reviewable = [for (final s in current) if (s.kind != 'playbook') s];
  // As the web: the stored total when there is one, else what the list shows.
  final useStored = health.sourcesTotal > 0 || !have(sources);

  // The next date: open deadlines are in date order.
  Deadline? next;
  final dated = [for (final d in deadlines.data) if (d.dueDay != null) d];
  for (final d in dated) {
    if (d.dueDay!.compareTo(today) >= 0) {
      next = d;
      break;
    }
  }
  next ??= dated.firstOrNull;
  final stored = health.nextDeadline;

  return MatterStanding(
    openIssues: have(issues) ? active.length : health.openIssues,
    highIssues: have(issues) ? active.where((i) => i.severity == Severity.high).length : health.highIssues,
    judgments: have(issues) ? issues.data.where((i) => i.status == IssueStatus.needsJudgment).length : health.judgments,
    approvalsPending: have(approvals) ? approvals.data.length : health.approvalsPending,
    documents: have(sources) ? current.length : health.sourcesTotal,
    sourcesTotal: useStored ? health.sourcesTotal : reviewable.length,
    sourcesReviewed: useStored ? health.sourcesReviewed : reviewable.where((s) => s.status == SourceStatus.reviewed).length,
    nextTitle: have(deadlines) ? (next?.title ?? '') : (stored?.title ?? ''),
    nextDay: have(deadlines) ? next?.dueDay : stored?.dueDay,
  );
});

/// A client's name, once it has loaded. Empty for no client or while loading.
final clientNameProvider = Provider.autoDispose.family<String, String>((ref, clientId) {
  if (clientId.isEmpty) return '';
  final record = ref.watch(liveRecordProvider(LiveRecordQuery('clients', clientId, fields: 'id,name'))).value;
  return record == null ? '' : FirmClient.fromRecord(record).name;
});

// ---------------------------------------------------------------------------
// The matters list
// ---------------------------------------------------------------------------

/// Every matter the person can see, archived ones too (the list filters). Only
/// the fields the list reads.
const mattersListQuery = LiveQuery(
  'matters',
  sort: '-last_activity,-updated',
  perPage: 500,
  all: true,
  fields: 'id,name,number,client,practice,status,lisa_state,lisa_note,health,target_date,team,responsible_partner,last_activity,updated,region',
);

class MattersList {
  const MattersList({this.matters = const [], this.loaded = false, this.error});

  final List<Matter> matters;

  /// The first answer (or a saved copy) has arrived.
  final bool loaded;

  /// Why there is nothing to show: it failed and nothing was saved.
  final Object? error;

  bool get loading => !loaded && error == null;
}

final mattersListProvider = Provider.autoDispose<MattersList>((ref) {
  final v = ref.watch(liveListProvider(mattersListQuery));
  final records = v.value;
  if (records == null) return MattersList(error: v.hasError ? v.error : null);
  return MattersList(matters: [for (final r in records) Matter.fromRecord(r)], loaded: true);
});

/// Client names for the matters listed, by client id. The names are fetched 50
/// ids at a time (PocketBase refuses a longer filter).
final clientNamesProvider = Provider.autoDispose<Map<String, String>>((ref) {
  final ids =
      ref.watch(
        mattersListProvider.select((l) => (l.matters.map((m) => m.client).where((c) => c.isNotEmpty).toSet().toList()..sort()).join(',')),
      );
  final names = <String, String>{};
  if (ids.isEmpty) return names;
  for (final filter in idFilter('id', ids.split(','))) {
    final records = ref.watch(liveListProvider(LiveQuery('clients', filter: filter, sort: 'name', fields: 'id,name', perPage: maxIdsPerFilter))).value;
    for (final r in records ?? const <RecordModel>[]) {
      names[r.id] = FirmClient.fromRecord(r).name;
    }
  }
  return names;
});

// ---------------------------------------------------------------------------
// No access
// ---------------------------------------------------------------------------

/// Which boundary keeps a person out of a matter.
enum MatterDenialKind {
  /// An ethical wall screens the person from it.
  wall,

  /// The person is not on the matter team.
  team,

  /// The matter does not exist (or was deleted).
  missing,

  /// The server did not say.
  unknown,
}

/// Asks the server why the matter cannot be opened, as the web does
/// (components/os/matter/cockpit.tsx `AccessDenied`). The answer carries
/// nothing about the matter, only the boundary. Throws an [ApiError] of kind
/// network when the server cannot be reached.
final matterDenialProvider = FutureProvider.autoDispose.family<MatterDenialKind, String>((ref, id) async {
  try {
    await ref.read(osApiProvider).get<Object?>('/matters/${Uri.encodeComponent(id)}/closure');
    return MatterDenialKind.unknown;
  } on ApiError catch (e) {
    if (e.isForbidden) return RegExp('wall|screened', caseSensitive: false).hasMatch(e.message) ? MatterDenialKind.wall : MatterDenialKind.team;
    if (e.isNotFound) return MatterDenialKind.missing;
    if (e.isNetwork) rethrow;
    return MatterDenialKind.unknown;
  }
});

// ---------------------------------------------------------------------------
// Giving Lisa the objective
// ---------------------------------------------------------------------------

/// An objective that was sent and whose plan has not reached the live list yet.
class PendingObjective {
  const PendingObjective({required this.planId, required this.objective});

  final String planId;
  final String objective;
}

/// Bridges the moment between "Lisa is drafting a plan" (the server accepted
/// the objective) and the new plan arriving over realtime, so the screen shows
/// the plan compiling at once.
final pendingObjectivesProvider = NotifierProvider<PendingObjectives, Map<String, PendingObjective>>(PendingObjectives.new);

class PendingObjectives extends Notifier<Map<String, PendingObjective>> {
  @override
  Map<String, PendingObjective> build() => const {};

  void add(String matterId, PendingObjective pending) => state = {...state, matterId: pending};

  void clear(String matterId) {
    if (state.containsKey(matterId)) state = {...state}..remove(matterId);
  }
}

/// `POST /api/os/matters/:id/objective`. Returns the new plan's id.
Future<String> sendObjective(WidgetRef ref, String matterId, String objective) async {
  final res = await ref.read(osApiProvider).post<Object?>('/matters/${Uri.encodeComponent(matterId)}/objective', {'objective': objective});
  final plan = res is Map ? res['plan'] : null;
  return plan is String ? plan : '';
}
