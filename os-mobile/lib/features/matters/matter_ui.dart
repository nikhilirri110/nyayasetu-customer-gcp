import '../../core/format.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/tone.dart';

/// How a matter's Lisa state reads: the word, the tone of its dot, and whether
/// the dot breathes (the web's `LISA_STATE`).
class LisaStateView {
  const LisaStateView(this.label, this.tone, {this.pulse = false});

  final String label;
  final Tone tone;
  final bool pulse;

  /// Lisa is planning or running.
  bool get working => pulse;
}

LisaStateView lisaStateView(LisaState state) => switch (state) {
  LisaState.running => const LisaStateView('Running', Tone.run, pulse: true),
  LisaState.planning => const LisaStateView('Planning', Tone.run, pulse: true),
  LisaState.waiting => const LisaStateView('Waiting on you', Tone.judgment),
  LisaState.blocked => const LisaStateView('Blocked', Tone.blocked),
  LisaState.idle || LisaState.unknown => const LisaStateView('Idle', Tone.muted),
};

String matterStatusLabel(MatterStatus s) => switch (s) {
  MatterStatus.onboarding => 'Onboarding',
  MatterStatus.active => 'Active',
  MatterStatus.onHold => 'On hold',
  MatterStatus.closed => 'Closed',
  MatterStatus.archived => 'Archived',
  MatterStatus.deleted => 'Deleted',
  MatterStatus.unknown => '',
};

/// A word to show next to a matter that is not simply active; empty for an active one.
String matterStatusNote(MatterStatus s) => s == MatterStatus.active ? '' : matterStatusLabel(s);

/// Today's date on the phone's calendar.
CalendarDay calendarToday(DateTime now) {
  final l = now.toLocal();
  return CalendarDay(l.year, l.month, l.day);
}

/// Whole days from [from] to [to] (negative when [to] is earlier).
int daysBetween(CalendarDay from, CalendarDay to) =>
    DateTime.utc(to.year, to.month, to.day).difference(DateTime.utc(from.year, from.month, from.day)).inDays;

/// "today", "tomorrow", "in 6 days", "yesterday", "3 days ago".
String dayPhrase(CalendarDay day, CalendarDay today) {
  final n = daysBetween(today, day);
  if (n == 0) return 'today';
  if (n == 1) return 'tomorrow';
  if (n == -1) return 'yesterday';
  return n > 0 ? 'in $n days' : '${-n} days ago';
}

/// "Oct 24 · in 6 days" for a date that is a day on the calendar.
String dayWithPhrase(CalendarDay day, CalendarDay today) => '${shortMonthDay(day)} · ${dayPhrase(day, today)}';

/// "Oct 24", with the year when it is not this year.
String shortMonthDay(CalendarDay day, [CalendarDay? today]) {
  final full = calendarDayLabel(day); // Oct 24, 2026
  if (today != null && today.year != day.year) return full;
  return full.substring(0, full.lastIndexOf(','));
}

/// The matter's next deadline as one line: "Hearing · Oct 24 · in 6 days".
/// Null when there is none.
String? nextDeadlineLine(NextDeadline? d, CalendarDay today) {
  final day = d?.dueDay;
  if (d == null || day == null) return null;
  final when = dayWithPhrase(day, today);
  return d.title.isEmpty ? when : '${d.title} · $when';
}

/// True for a next deadline within a week (or already past).
bool soonDay(CalendarDay day, CalendarDay today) => daysBetween(today, day) <= 7;

/// "1 judgment", "3 judgments".
String countOf(int n, String one, [String? many]) => '$n ${n == 1 ? one : (many ?? '${one}s')}';

/// The numbers that matter on a matter card, as short phrases with the tone to
/// draw them in. Zeros are left out (a zero is not news).
List<({String text, Tone tone})> healthHints(MatterHealth h) => [
  if (h.highIssues > 0) (text: '${h.highIssues} high', tone: Tone.blocked),
  if (h.judgments > 0) (text: countOf(h.judgments, 'judgment'), tone: Tone.judgment),
  if (h.approvalsPending > 0) (text: countOf(h.approvalsPending, 'approval'), tone: Tone.judgment),
];

/// A mono reference like "#23-0412".
/// The firm's own number for a matter: "#26-0001", or on the India site "File 26-0001", so it
/// is never read as the court's case number shown beside it.
String matterRef(String number) => number.isEmpty ? '' : (terms.cases ? 'File $number' : '#$number');
