import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/routes.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/filters.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/approval_display.dart';
import '../../data/citations.dart' show dedash;
import '../../data/clashes.dart';
import '../../data/lisa_text.dart';
import '../../data/models.dart';
import '../../ui/tone.dart';
import '../matters/shell_matters.dart';

// ---------------------------------------------------------------------------
// What Today reads: the same records and filters as the web's Today page
// (app/(os)/today/page.tsx and components/os/today), through PocketBase as the
// signed-in person.
// ---------------------------------------------------------------------------

/// The clock Today reads (replaced in tests).
final todayClockProvider = Provider<DateTime Function()>((ref) => DateTime.now);

/// Time windows for the lists below. The web fixes them once per page load; here
/// they are rounded down to the hour and renewed whenever lists are refreshed
/// (pull to refresh, coming back to the app), so a query keeps the same text
/// for the hour and what the phone saved for it stays usable offline.
@immutable
class TodayWindow {
  const TodayWindow({required this.now, required this.since, required this.deadlinesFrom, required this.until, required this.eventsFrom, required this.eventsTo});

  /// The hour the windows were cut at.
  final DateTime now;

  /// "Completed by Lisa, last 24 hours" starts here.
  final DateTime since;

  /// Open deadlines from here (a day and a half back, so an all-day date stored
  /// at noon UTC is never cut off for a phone west of Greenwich) ...
  final DateTime deadlinesFrom;

  /// ... to 31 days ahead (the next hearing and the week's clashes look this far;
  /// "Coming up" shows the first 21 days).
  final DateTime until;

  /// Calendar events in this span: today and tomorrow, and the week's clashes.
  final DateTime eventsFrom;
  final DateTime eventsTo;

  static TodayWindow at(DateTime now) {
    final hour = DateTime.fromMillisecondsSinceEpoch(now.millisecondsSinceEpoch ~/ 3600000 * 3600000, isUtc: true);
    return TodayWindow(
      now: hour,
      since: hour.subtract(const Duration(hours: 24)),
      deadlinesFrom: hour.subtract(const Duration(hours: 36)),
      until: hour.add(const Duration(days: 31)),
      eventsFrom: hour.subtract(const Duration(hours: 36)),
      eventsTo: hour.add(const Duration(days: 32)),
    );
  }
}

/// The time now, as Today sees it. The screen ticks it every 30 seconds (and on
/// a pull to refresh) so "5 mins ago", the greeting and, past midnight, which day
/// is today and what is overdue keep up.
final todayNowProvider = NotifierProvider<TodayNow, DateTime>(TodayNow.new);

class TodayNow extends Notifier<DateTime> {
  @override
  DateTime build() {
    // Back in the app (every list refreshes then): the clock is read at once,
    // not at the next tick, so "in 5 minutes" is not what it said an hour ago.
    ref.listen(liveRefreshProvider, (_, _) => tick());
    return ref.read(todayClockProvider)();
  }

  /// Reads the clock again.
  void tick() => state = ref.read(todayClockProvider)();
}

final todayWindowProvider = Provider<TodayWindow>((ref) {
  ref.watch(liveRefreshProvider);
  // A new hour cuts new windows; within the hour the queries keep their text.
  final hour = ref.watch(todayNowProvider.select((t) => t.millisecondsSinceEpoch ~/ 3600000));
  return TodayWindow.at(DateTime.fromMillisecondsSinceEpoch(hour * 3600000));
});

const _notArchived = 'matter.status != "archived"';

/// Issues that wait for a lawyer's judgment (the web's "Decisions for you").
const todayJudgmentsQuery = LiveQuery(
  'issues',
  filter: 'status = "needs_judgment" && $_notArchived',
  sort: '-updated',
  fields: 'id,matter,title,severity,status,section,updated',
  all: true,
);

/// Pending approvals, with what the row needs (the shell's badge reads fewer).
const todayApprovalsQuery = LiveQuery(
  'approvals',
  filter: 'status = "pending" && $_notArchived',
  sort: '-created',
  fields: 'id,matter,title,status,action,payload,required_role,risk_class,unresolved_count,basis_count,created,updated',
  all: true,
);

/// Plans that are not finished: the proposed ones wait for a lawyer, the rest tell what Lisa is doing.
const todayPlansQuery = LiveQuery(
  'plans',
  filter: '(status = "compiling" || status = "proposed" || status = "approved" || status = "running" || status = "paused") && $_notArchived',
  sort: '-updated',
  fields: 'id,matter,status,objective,updated,questions',
  all: true,
);

const todayStepsQuery = LiveQuery(
  'plan_steps',
  filter: '(plan.status = "running" || plan.status = "approved" || plan.status = "paused") && $_notArchived',
  sort: 'seq',
  fields: 'id,plan,matter,seq,title,status,progress,progress_note,started_at,capability',
  all: true,
);

/// Lisa's finished work: these audit events, newest first. Only Lisa's (and
/// the system's) own: a date a person added is theirs, not something Lisa did.
const doneEventTypes = [
  'step.completed',
  'plan.completed',
  'workproduct.created',
  'review.completed',
  'deadlines.updated',
  'action.external_email_sent',
  'action.external_email_not_delivered',
];

LiveQuery todayEventsQuery(TodayWindow w) => LiveQuery(
  'events',
  filter: '(${doneEventTypes.map((t) => 'type = "$t"').join(' || ')}) && actor_type != "user" && created >= "${pbTime(w.since)}" && $_notArchived',
  sort: '-created',
  perPage: 80,
  fields: 'id,matter,type,summary,model,created,actor_type',
);

LiveQuery todayDeadlinesQuery(TodayWindow w) => LiveQuery(
  'deadlines',
  // Met and missed dates are not listed, but they still count for clashes, as
  // on the calendar (lib/os/calendar-server.ts leaves out only waived ones).
  filter: 'status != "waived" && due >= "${pbTime(w.deadlinesFrom)}" && due <= "${pbTime(w.until)}" && $_notArchived',
  sort: 'due',
  all: true,
);

const todayReportsQuery = LiveQuery(
  'work_products',
  filter: 'kind = "change_report" && status != "superseded" && $_notArchived',
  sort: '-created',
  perPage: 3,
  fields: 'id,matter,kind,status,title,created',
);

const todayChangedQuery = LiveQuery(
  'issues',
  filter: '(change = "new" || change = "changed") && status != "superseded" && $_notArchived',
  sort: '-updated',
  perPage: 6,
  fields: 'id,matter,title,status,change,change_note,updated',
);

LiveQuery todayBriefQuery(String me) => LiveQuery('briefs', filter: 'user = "$me"', sort: '-created', perPage: 1);

LiveQuery todayTasksQuery(String me) => LiveQuery(
  'tasks',
  filter: 'status = "open" && (assignee = "$me" || created_by = "$me")',
  sort: 'due',
  all: true,
);

/// The person's own synced calendar events around today and tomorrow (the
/// collection only ever lists the signed-in person's own).
LiveQuery todayCalendarQuery(TodayWindow w) => LiveQuery(
  'calendar_events',
  filter: 'status != "cancelled" && start >= "${pbTime(w.eventsFrom)}" && start < "${pbTime(w.eventsTo)}"',
  sort: 'start',
  perPage: 500,
  all: true,
);

/// Questions Lisa's browser has put to the lawyer.
/// The person's recordings Lisa has read and that wait to be filed.
LiveQuery todayReadyRecordingsQuery(String me) =>
    LiveQuery('conversations', filter: 'mode != "" && started_by = "$me" && status = "ready"', sort: '-updated', perPage: 20);

const todayBrowserQuery = LiveQuery(
  'browser_tasks',
  filter: 'status = "waiting"',
  sort: '-updated',
  fields: 'id,matter,goal,status,ask,updated',
);

/// The firm's people by id, to say who a delegated task was given to.
const todayPeopleQuery = LiveQuery('users', sort: 'name', fields: 'id,name', all: true);

final todayPeopleProvider = Provider<Map<String, String>>((ref) {
  final records = ref.watch(liveListProvider(todayPeopleQuery)).value;
  return {for (final r in records ?? const <RecordModel>[]) r.id: r.getStringValue('name')};
});

// ---------------------------------------------------------------------------
// What the screen shows
// ---------------------------------------------------------------------------

/// A list as the screen sees it: what there is, whether the first answer is
/// still on its way and whether it failed with nothing to show.
@immutable
class Part<T> {
  const Part(this.data, {this.loading = false, this.error});

  final T data;
  final bool loading;
  final Object? error;

  bool get failed => error != null;
}

/// The last answer for each list whose query follows the hour (Today's
/// window), kept while the next hour's query loads, so the sections do not
/// flash back to skeletons on the hour. One person's never shows to another.
final _windowHoldProvider = Provider<Map<String, List<RecordModel>>>((ref) {
  ref.watch(meProvider.select((u) => u?.id));
  return {};
});

Part<List<R>> _part<R>(Ref ref, LiveQuery q, R Function(RecordModel) build, {bool enabled = true, String? hold}) {
  if (!enabled) return Part<List<R>>(<R>[]);
  final v = ref.watch(liveListProvider(q));
  final held = hold == null ? null : ref.watch(_windowHoldProvider);
  final records = v.value;
  if (records != null) {
    held?[hold!] = records;
    return Part<List<R>>([for (final r in records) build(r)]);
  }
  if (v.hasError) return Part<List<R>>(<R>[], error: v.error);
  final previous = held?[hold!];
  if (previous != null) return Part<List<R>>([for (final r in previous) build(r)]);
  return Part<List<R>>(<R>[], loading: true);
}

bool _anyLoading(Iterable<Part<Object?>> parts) => parts.any((p) => p.loading);
Object? _firstError(Iterable<Part<Object?>> parts) => parts.where((p) => p.failed).map((p) => p.error).firstOrNull;

enum NeedsYouKind { recording, approval, plan, judgment, question }

/// One thing that waits for the lawyer. Opening it never decides anything.
@immutable
class NeedsYouItem {
  const NeedsYouItem({
    required this.kind,
    required this.id,
    required this.title,
    required this.matterId,
    required this.matterName,
    required this.route,
    this.label = '',
    this.tone = Tone.judgment,
    this.when,
    this.severity,
    this.risk,
    this.note = '',
    this.problems = const [],
  });

  final NeedsYouKind kind;
  final String id;
  final String title;
  final String matterId;
  final String matterName;

  /// Where tapping it goes.
  final String route;
  final DateTime? when;
  final Severity? severity;

  /// The status line: "Awaiting review", "Needs a recipient", "Plan to review", "Judgment".
  final String label;
  final Tone tone;

  /// An approval's risk class, shown as a badge.
  final RiskClass? risk;

  /// A short second line (a clause, what Lisa asks).
  final String note;

  /// What stands in the way of approving, in a few words.
  final List<String> problems;
}

/// A matter Lisa is working on, with the plan's steps.
@immutable
class WorkingMatter {
  const WorkingMatter({required this.matter, required this.steps, required this.drafting, required this.objective});

  final Matter matter;

  /// The steps of the matter's current plan, in order.
  final List<PlanStep> steps;

  /// Lisa is writing the plan, not yet running it.
  final bool drafting;
  final String objective;

  int get done => steps.where((s) => const {StepStatus.completed, StepStatus.skipped, StepStatus.cancelled}.contains(s.status)).length;
  List<PlanStep> get running => [for (final s in steps) if (s.status == StepStatus.running) s];
}

@immutable
class FinishedItem {
  const FinishedItem({required this.event, required this.text, required this.matterName});

  final AuditEvent event;
  final String text;
  final String matterName;
}

@immutable
class ChangeItem {
  const ChangeItem({required this.id, required this.title, required this.matterName, required this.route, this.isReport = false, this.change = IssueChange.none, this.note = '', this.when});

  final String id;
  final String title;
  final String matterName;
  final String route;
  final bool isReport;
  final IssueChange change;
  final String note;
  final DateTime? when;
}

enum AgendaKind { hearing, filing, deadline, task, event }

@immutable
class AgendaItem {
  const AgendaItem({
    required this.id,
    required this.kind,
    required this.title,
    required this.day,
    required this.allDay,
    required this.start,
    this.end,
    this.matterId = '',
    this.matterName = '',
    this.court = '',
    this.unconfirmed = false,
    this.meetingUrl = '',
    this.clash = false,
  });

  final String id;
  final AgendaKind kind;
  final String title;

  /// The day it falls on: the stored date for an all-day item, the phone's own
  /// day for a timed one.
  final CalendarDay day;
  final bool allDay;
  final DateTime? start;
  final DateTime? end;
  final String matterId;
  final String matterName;
  final String court;
  final bool unconfirmed;
  final String meetingUrl;

  /// Takes part in a clash (a hearing over a meeting, two courts at once, a weekend date).
  final bool clash;

  AgendaItem withClash(bool value) => AgendaItem(
    id: id,
    kind: kind,
    title: title,
    day: day,
    allDay: allDay,
    start: start,
    end: end,
    matterId: matterId,
    matterName: matterName,
    court: court,
    unconfirmed: unconfirmed,
    meetingUrl: meetingUrl,
    clash: value,
  );

  /// Where it opens: its matter, else the calendar; a task with no matter opens nothing.
  String? get route => matterId.isNotEmpty ? AppRoutes.matter(matterId) : (kind == AgendaKind.task ? null : AppRoutes.calendar);
}

/// Today's and tomorrow's dates, the next hearing and this week's clashes.
@immutable
class Agenda {
  const Agenda({this.today = const [], this.tomorrow = const [], this.nextHearing, this.nextHearingDays = 0, this.weekClashes = 0});

  final List<AgendaItem> today;
  final List<AgendaItem> tomorrow;
  final AgendaItem? nextHearing;
  final int nextHearingDays;

  /// Clashes among this week's dates (today and the six days after).
  final int weekClashes;

  bool get isEmpty => today.isEmpty && tomorrow.isEmpty;
}

@immutable
class TaskView {
  const TaskView({required this.task, required this.matterName, required this.assigneeId});

  final Task task;
  final String matterName;
  final String assigneeId;
}

@immutable
class TasksPart {
  const TasksPart({this.mine = const [], this.delegated = const []});

  /// Open tasks that are the person's, soonest first.
  final List<TaskView> mine;

  /// Tasks they gave to someone else.
  final List<TaskView> delegated;
}

/// Everything Today shows, as one value.
@immutable
class TodayData {
  const TodayData({
    required this.today,
    required this.needsYou,
    required this.attention,
    required this.statusLoading,
    required this.statusFailed,
    required this.working,
    required this.workingLoading,
    required this.workingError,
    required this.finished,
    required this.agenda,
    required this.comingUp,
    required this.changes,
    required this.brief,
    required this.briefEnabled,
    required this.tasks,
    required this.matterNames,
    this.readyRecordings = 0,
  });

  /// The phone's calendar day today.
  final CalendarDay today;
  final Part<List<NeedsYouItem>> needsYou;

  /// How many matters need the person (the line under the greeting).
  final int attention;

  /// Recordings Lisa has read that wait to be filed (also under the greeting).
  final int readyRecordings;
  final bool statusLoading;

  /// What needs the person could not be worked out (a list it reads failed).
  final bool statusFailed;
  final List<WorkingMatter> working;
  final bool workingLoading;

  /// Why Lisa's work could not be listed; null when it could.
  final Object? workingError;
  final Part<List<FinishedItem>> finished;
  final Part<Agenda> agenda;
  final Part<List<Deadline>> comingUp;
  final Part<List<ChangeItem>> changes;
  final Part<Brief?> brief;
  final bool briefEnabled;
  final Part<TasksPart> tasks;
  final String Function(String matterId) matterNames;
}

const _severityRank = {Severity.high: 0, Severity.medium: 1, Severity.low: 2};

/// Highest severity first, then the most recently changed.
List<Issue> sortDecisions(List<Issue> issues) => [...issues]
  ..sort((a, b) {
    final r = _severityRank[a.severity]!.compareTo(_severityRank[b.severity]!);
    if (r != 0) return r;
    return (b.updated ?? DateTime.fromMillisecondsSinceEpoch(0)).compareTo(a.updated ?? DateTime.fromMillisecondsSinceEpoch(0));
  });

/// What waits for the lawyer, in the order they should look at it: plans to
/// review and approvals first (they are the decisions only they can give, and
/// what Lisa is held up on), then judgments by severity, then Lisa's questions.
List<NeedsYouItem> buildNeedsYou({
  required List<Plan> plans,
  required List<Approval> approvals,
  required List<Issue> judgments,
  required List<BrowserTask> questions,
  required String Function(String matterId) matterName,
  required Role? role,
  List<Conversation> recordings = const [],
}) {
  final out = <NeedsYouItem>[];
  // A recording Lisa has read waits on one tap to file it; it is never lost from view.
  for (final c in recordings.where((c) => c.status == ConversationStatus.ready)) {
    out.add(NeedsYouItem(
      kind: NeedsYouKind.recording,
      id: c.id,
      title: readyRecordingTitle(c),
      matterId: c.matter,
      matterName: c.matter.isEmpty ? '' : matterName(c.matter),
      route: AppRoutes.conversation(c.id),
      label: 'Ready to file',
      tone: Tone.judgment,
      when: c.updated ?? c.created,
    ));
  }
  for (final p in plans.where((p) => p.status == PlanStatus.proposed)) {
    out.add(NeedsYouItem(
      kind: NeedsYouKind.plan,
      id: p.id,
      title: cleanRefs(p.objective),
      matterId: p.matter,
      matterName: matterName(p.matter),
      route: AppRoutes.matter(p.matter, tab: 'plan'),
      label: 'Plan to review',
      when: p.updated,
      note: p.questions.isEmpty ? '' : (p.questions.length == 1 ? 'Lisa has a question' : 'Lisa has ${p.questions.length} questions'),
    ));
  }
  for (final a in approvals) {
    // Only what stands in the way of approving (the web's compact approval card).
    final ready = approvalReadiness(a);
    final problems = <String>[
      if (a.unresolvedCount > 0) plural(a.unresolvedCount, 'unresolved issue'),
      if (a.basisCount <= 0) 'No verified sources',
      if (!canRoleApprove(a.requiredRole, role)) 'Reviewer: ${requiredRoleLabel(a.requiredRole)} (not you)',
    ];
    out.add(NeedsYouItem(
      kind: NeedsYouKind.approval,
      id: a.id,
      title: dedash(a.title),
      matterId: a.matter,
      matterName: matterName(a.matter),
      route: AppRoutes.approval(a.id),
      label: ready.label,
      tone: ready.tone == ReadinessTone.blocked ? Tone.blocked : Tone.judgment,
      risk: a.riskClass,
      when: a.created,
      problems: problems,
    ));
  }
  for (final i in sortDecisions(judgments)) {
    out.add(NeedsYouItem(
      kind: NeedsYouKind.judgment,
      id: i.id,
      title: cleanRefs(i.title),
      matterId: i.matter,
      matterName: matterName(i.matter),
      route: AppRoutes.matter(i.matter, tab: 'issues', issue: i.id),
      label: 'Judgment',
      when: i.updated,
      severity: i.severity,
      note: i.section,
    ));
  }
  for (final t in questions) {
    out.add(NeedsYouItem(
      kind: NeedsYouKind.question,
      id: t.id,
      title: cleanRefs(t.ask?.message.isNotEmpty == true ? t.ask!.message : t.goal),
      matterId: t.matter,
      matterName: t.matter.isEmpty ? '' : matterName(t.matter),
      route: AppRoutes.browserTask(t.id),
      label: 'Question from Lisa',
      tone: Tone.run,
      when: t.updated,
      note: t.goal.isNotEmpty && t.ask?.message.isNotEmpty == true ? cleanRefs(t.goal) : '',
    ));
  }
  return out;
}

/// A ready recording's title: the client Lisa heard, else what was said first.
String readyRecordingTitle(Conversation c) {
  final client = c.extraction.clientName.trim();
  if (client.isNotEmpty) return 'Conversation with $client';
  // No client name: the first words said, never Lisa's own notes.
  for (final s in c.segments) {
    final t = dedash(s.text).trim();
    if (t.isNotEmpty) return '“$t”';
  }
  return 'A conversation Lisa listened to';
}

/// The matters that need a lawyer, once each: a judgment, an approval, a plan to
/// review or a matter held up by policy.
int attentionCount({
  required List<Issue> judgments,
  required List<Approval> approvals,
  required List<Plan> plans,
  required List<Matter> matters,
}) {
  final ids = <String>{
    for (final i in judgments) i.matter,
    for (final a in approvals) a.matter,
    for (final p in plans) if (p.status == PlanStatus.proposed) p.matter,
    for (final m in matters) if (m.lisaState == LisaState.blocked) m.id,
  }..remove('');
  return ids.length;
}

/// The matters Lisa is on, each with its current plan's steps.
List<WorkingMatter> buildWorking({required List<Matter> matters, required List<Plan> plans, required List<PlanStep> steps}) {
  final out = <WorkingMatter>[];
  for (final m in matters.where((m) => m.lisaState == LisaState.running || m.lisaState == LisaState.planning)) {
    final mine = steps.where((s) => s.matter == m.id).toList();
    final planIds = {for (final s in mine) s.plan};
    final plan = plans.where((p) => p.matter == m.id && (planIds.contains(p.id) || p.status == PlanStatus.compiling)).firstOrNull;
    final planSteps = mine.where((s) => plan == null || s.plan == plan.id).toList();
    out.add(WorkingMatter(
      matter: m,
      steps: planSteps,
      drafting: m.lisaState == LisaState.planning || plan?.status == PlanStatus.compiling,
      objective: cleanRefs(m.objective.isNotEmpty ? m.objective : (plan?.objective ?? '')),
    ));
  }
  return out;
}

AgendaKind _kindOf(DeadlineKind k) => switch (k) {
  DeadlineKind.hearing => AgendaKind.hearing,
  DeadlineKind.filing => AgendaKind.filing,
  _ => AgendaKind.deadline,
};

/// All-day items first, then by start (what the web's day columns do).
int _byStart(AgendaItem a, AgendaItem b) {
  if (a.allDay != b.allDay) return a.allDay ? -1 : 1;
  final x = a.start, y = b.start;
  if (x == null || y == null) return 0;
  return x.compareTo(y);
}

/// Today's and tomorrow's hearings, deadlines, the person's own tasks and (when
/// the firm has the calendar on) their synced events. A date-only item sits on
/// its stored date; a timed one on the day it falls in the phone's time zone.
Agenda buildAgenda({
  required List<Deadline> deadlines,
  required List<Task> tasks,
  required List<CalendarEvent> events,
  required String meId,
  required DateTime now,
  required String Function(String matterId) matterName,
  Set<String> hidden = const {},
  DateTime Function(DateTime utc)? inZone,
}) {
  final today = dayOf(now, allDay: false)!;
  final next = dayOf(now.add(const Duration(days: 1)), allDay: false)!;
  final items = <AgendaItem>[];
  // Met and missed dates: not on the agenda, but compared for clashes like the calendar does.
  final settled = <AgendaItem>[];
  for (final d in deadlines) {
    final day = d.dueDay;
    if (day == null || d.status == DeadlineStatus.waived) continue;
    (d.status == DeadlineStatus.open ? items : settled).add(AgendaItem(
      id: 'd:${d.id}',
      kind: _kindOf(d.kind),
      title: cleanRefs(d.title),
      day: day,
      allDay: d.allDay,
      start: d.due,
      matterId: d.matter,
      matterName: matterName(d.matter),
      court: d.court,
      unconfirmed: d.unconfirmed,
    ));
  }
  for (final t in tasks) {
    final day = t.dueDay;
    // A task just checked off leaves the agenda too, before the server has answered.
    if (day == null || t.assignee != meId || t.status != TaskStatus.open || hidden.contains(t.id)) continue;
    items.add(AgendaItem(id: 't:${t.id}', kind: AgendaKind.task, title: t.title, day: day, allDay: true, start: t.due, matterId: t.matter, matterName: t.matter.isEmpty ? '' : matterName(t.matter)));
  }
  for (final e in events) {
    final day = e.startDay;
    if (day == null || e.status == CalendarEventStatus.cancelled) continue;
    items.add(AgendaItem(
      id: 'e:${e.id}',
      kind: AgendaKind.event,
      title: e.title.isEmpty ? 'Busy' : e.title,
      day: day,
      allDay: e.allDay,
      start: e.start,
      end: e.end,
      matterId: e.matter,
      matterName: e.matter.isEmpty ? '' : matterName(e.matter),
      meetingUrl: e.meetingUrl,
    ));
  }

  // Clashes among the dates ahead (31 days, like the web); this week's are counted.
  final horizon = dayOf(now.add(const Duration(days: 31)), allDay: false)!;
  final weekEnd = dayOf(now.add(const Duration(days: 7)), allDay: false)!;
  final ahead = [for (final i in [...items, ...settled]) if (i.kind != AgendaKind.task && i.start != null && i.day.compareTo(today) >= 0 && i.day.compareTo(horizon) <= 0) i];
  final clashes = findClashes([
    for (final i in ahead)
      ClashItem(
        id: i.id,
        kind: switch (i.kind) {
          AgendaKind.hearing => ClashKind.hearing,
          AgendaKind.filing => ClashKind.filing,
          AgendaKind.event => ClashKind.event,
          _ => ClashKind.deadline,
        },
        title: i.title,
        start: i.start!,
        end: i.end,
        allDay: i.allDay,
        court: i.court,
      ),
  ], inZone: inZone);
  final clashing = clashIds(clashes);
  final dayOfId = {for (final i in ahead) i.id: i.day};
  final weekClashes = clashes.where((c) {
    final d = dayOfId[c.a];
    return d != null && d.compareTo(weekEnd) < 0;
  }).length;

  List<AgendaItem> on(CalendarDay d) => [for (final i in items) if (i.day == d) i.withClash(clashing.contains(i.id))]..sort(_byStart);

  AgendaItem? nextHearing;
  for (final i in items.where((i) => i.kind == AgendaKind.hearing && (i.start?.isAfter(now) ?? false))) {
    if (nextHearing == null || i.start!.isBefore(nextHearing.start!)) nextHearing = i;
  }
  return Agenda(
    today: on(today),
    tomorrow: on(next),
    nextHearing: nextHearing,
    nextHearingDays: nextHearing == null ? 0 : daysUntil(today, nextHearing.day),
    weekClashes: weekClashes,
  );
}

/// Whole days from [from] to [to], never negative.
int daysUntil(CalendarDay from, CalendarDay to) {
  final d = DateTime.utc(to.year, to.month, to.day).difference(DateTime.utc(from.year, from.month, from.day)).inDays;
  return d < 0 ? 0 : d;
}

/// The tasks as the Tasks section lists them. [hidden] holds tasks checked off
/// but not yet confirmed (or gone) so they leave the list at once.
TasksPart buildTasks({required List<Task> tasks, required String meId, required Set<String> hidden, required String Function(String matterId) matterName}) {
  int rank(Task t) => t.due?.millisecondsSinceEpoch ?? 1 << 52;
  TaskView view(Task t) => TaskView(task: t, matterName: t.matter.isEmpty ? '' : matterName(t.matter), assigneeId: t.assignee);
  final mine = tasks.where((t) => t.assignee == meId && !hidden.contains(t.id)).toList()..sort((a, b) => rank(a).compareTo(rank(b)));
  final delegated = tasks.where((t) => t.createdBy == meId && t.assignee.isNotEmpty && t.assignee != meId).toList()..sort((a, b) => rank(a).compareTo(rank(b)));
  return TasksPart(mine: [for (final t in mine) view(t)], delegated: [for (final t in delegated) view(t)]);
}

final todayProvider = Provider<TodayData>((ref) {
  final me = ref.watch(meProvider);
  final firm = ref.watch(firmProvider);
  final features = firm?.features;
  final window = ref.watch(todayWindowProvider);
  // The ticking clock: past midnight, today, the agenda's split and Overdue move on.
  final now = ref.watch(todayNowProvider);
  final shell = ref.watch(shellMattersProvider);
  final meId = me?.id ?? '';
  String matterName(String id) => shell.all[id]?.name ?? terms.Matter;

  final judgments = _part(ref, todayJudgmentsQuery, Issue.fromRecord);
  final approvals = _part(ref, todayApprovalsQuery, Approval.fromRecord);
  final plans = _part(ref, todayPlansQuery, Plan.fromRecord);
  final steps = _part(ref, todayStepsQuery, PlanStep.fromRecord);
  final events = _part(ref, todayEventsQuery(window), AuditEvent.fromRecord, hold: 'events');
  final deadlines = _part(ref, todayDeadlinesQuery(window), Deadline.fromRecord, hold: 'deadlines');
  final reports = _part(ref, todayReportsQuery, WorkProduct.fromRecord);
  final changed = _part(ref, todayChangedQuery, Issue.fromRecord);
  final questions = _part(ref, todayBrowserQuery, BrowserTask.fromRecord, enabled: features?.webBrowser ?? false);
  final briefOn = features?.dailyBrief ?? false;
  final briefs = _part(ref, todayBriefQuery(meId), Brief.fromRecord, enabled: briefOn && meId.isNotEmpty);
  final taskRows = _part(ref, todayTasksQuery(meId), Task.fromRecord, enabled: meId.isNotEmpty);
  final calendarRows = _part(ref, todayCalendarQuery(window), CalendarEvent.fromRecord, enabled: features?.calendar ?? false, hold: 'calendar');
  // Not one of the parts that can fail the section: an older server's conversations just do not show.
  final readyRecordings = _part(ref, todayReadyRecordingsQuery(meId), Conversation.fromRecord, enabled: meId.isNotEmpty);

  final needsParts = [approvals, plans, judgments];
  final needsError = _firstError(needsParts);
  final needsYou = Part<List<NeedsYouItem>>(
    buildNeedsYou(
      plans: plans.data,
      approvals: approvals.data,
      judgments: judgments.data,
      questions: [for (final q in questions.data) if (!shell.archivedIds.contains(q.matter)) q],
      matterName: matterName,
      role: me?.role,
      recordings: [for (final c in readyRecordings.data) if (c.isFeature) c],
    ),
    loading: _anyLoading(needsParts),
    error: needsError,
  );

  final working = buildWorking(matters: shell.live, plans: plans.data, steps: steps.data);

  final finished = Part<List<FinishedItem>>(
    [
      for (final e in events.data)
        if (e.actorType != ActorType.user)
          FinishedItem(
            event: e,
            text: cleanRefs(plainSummary(e.summary, model: e.model).replaceFirst(RegExp(r'^Completed:\s*'), '')),
            matterName: e.matter.isEmpty ? '' : (shell.all[e.matter]?.name ?? ''),
          ),
    ],
    loading: events.loading,
    error: events.error,
  );

  final hidden = ref.watch(checkedOffTasksProvider);
  final agenda = Part<Agenda>(
    buildAgenda(deadlines: deadlines.data, tasks: taskRows.data, events: calendarRows.data, meId: meId, now: now, matterName: matterName, hidden: hidden),
    loading: _anyLoading([deadlines, taskRows, calendarRows]),
    error: _firstError([deadlines]),
  );

  final today = dayOf(now, allDay: false)!;
  final tomorrow = dayOf(now.add(const Duration(days: 1)), allDay: false)!;
  final comingEnd = dayOf(now.add(const Duration(days: 21)), allDay: false)!;
  final comingUp = Part<List<Deadline>>(
    [
      for (final d in deadlines.data)
        // Today and tomorrow are in the agenda; a date already past is not "coming up"; 21 days ahead.
        // Met and missed dates are read for clashes only; they are not coming up.
        if (d.status == DeadlineStatus.open && d.dueDay != null && d.dueDay!.compareTo(tomorrow) > 0 && d.dueDay!.compareTo(comingEnd) <= 0) d,
    ],
    loading: deadlines.loading,
    error: deadlines.error,
  );

  final changes = Part<List<ChangeItem>>(
    [
      for (final r in reports.data)
        ChangeItem(id: r.id, title: cleanRefs(r.title), matterName: matterName(r.matter), route: AppRoutes.workProduct(r.id), isReport: true, when: r.created),
      for (final i in changed.data)
        ChangeItem(
          id: i.id,
          title: cleanRefs(i.title),
          matterName: matterName(i.matter),
          route: AppRoutes.matter(i.matter, tab: 'issues', issue: i.id),
          change: i.change,
          note: cleanRefs(i.changeNote),
          when: i.updated,
        ),
    ],
    loading: reports.loading || changed.loading,
    error: reports.error ?? changed.error,
  );

  return TodayData(
    today: today,
    needsYou: needsYou,
    attention: attentionCount(judgments: judgments.data, approvals: approvals.data, plans: plans.data, matters: shell.live),
    readyRecordings: readyRecordings.data.where((c) => c.isFeature && c.status == ConversationStatus.ready).length,
    statusLoading: shell.loading || needsYou.loading,
    statusFailed: needsYou.failed || shell.error != null,
    working: working,
    workingLoading: shell.loading || steps.loading || plans.loading,
    workingError: shell.error ?? steps.error,
    finished: finished,
    agenda: agenda,
    comingUp: comingUp,
    changes: changes,
    brief: Part<Brief?>(briefs.data.firstOrNull, loading: briefs.loading, error: briefs.error),
    briefEnabled: briefOn,
    tasks: Part<TasksPart>(
      buildTasks(tasks: taskRows.data, meId: meId, hidden: hidden, matterName: matterName),
      loading: taskRows.loading,
      error: taskRows.error,
    ),
    matterNames: matterName,
  );
});

// ---------------------------------------------------------------------------
// Tasks: check off, add
// ---------------------------------------------------------------------------

/// Tasks the person has just checked off. A task is here from the tap, so its
/// row leaves the list at once; if the server refuses, it comes back. Once the
/// server's open list no longer has it (the server agrees), it is let go, so a
/// task reopened elsewhere later shows again.
final checkedOffTasksProvider = NotifierProvider<CheckedOffTasks, Set<String>>(CheckedOffTasks.new);

class CheckedOffTasks extends Notifier<Set<String>> {
  /// Checked off and accepted by the server, still waiting for the open list to drop them.
  final _sent = <String>{};
  ProviderSubscription<AsyncValue<List<RecordModel>>>? _watch;

  @override
  Set<String> build() {
    ref.onDispose(_stopWatching);
    return const {};
  }

  /// Marks [id] done by running [send]. False when it was already checked off
  /// (a second tap does nothing, not even a second request). Throws what the
  /// server answered, after putting the task back.
  Future<bool> complete(String id, Future<void> Function() send) async {
    if (state.contains(id)) return false;
    state = {...state, id};
    try {
      await send();
    } catch (_) {
      state = {...state}..remove(id);
      rethrow;
    }
    _sent.add(id);
    _watchOpenTasks();
    return true;
  }

  /// Follows the person's open tasks while any accepted check-off is waiting to settle.
  void _watchOpenTasks() {
    if (_watch != null) return;
    final me = ref.read(meProvider)?.id ?? '';
    if (me.isEmpty) return;
    _watch = ref.listen(liveListProvider(todayTasksQuery(me)), (_, next) => _settle(next.value), fireImmediately: true);
  }

  void _settle(List<RecordModel>? open) {
    if (open == null) return;
    final ids = {for (final r in open) r.id};
    final gone = {for (final id in _sent) if (!ids.contains(id)) id};
    if (gone.isEmpty) return;
    _sent.removeAll(gone);
    state = {...state}..removeAll(gone);
    if (_sent.isEmpty) _stopWatching();
  }

  void _stopWatching() {
    _watch?.close();
    _watch = null;
  }
}
