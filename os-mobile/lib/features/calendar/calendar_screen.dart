import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/skeleton.dart';
import '../../ui/tone.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import '../matters/matter_picker.dart';
import '../matters/matters_screen.dart' show FilterPill;
import '../matters/shell_matters.dart';
import '../today/today_data.dart' show todayClockProvider;
import 'add_date_sheet.dart';
import 'calendar_data.dart';
import 'calendar_item_sheet.dart';
import 'calendar_widgets.dart';

enum CalView { agenda, month }

/// How many days the agenda shows at a time (the web's agenda range).
const kAgendaDays = 30;

/// Calendar: hearings and deadlines on the lawyer's matters, their tasks and
/// their own Google or Outlook events, with clashes flagged. Agenda first (a
/// phone's natural view), or a month at a glance. Partners and admins can
/// switch to the firm view, where colleagues' own events show only as busy.
class CalendarScreen extends ConsumerStatefulWidget {
  const CalendarScreen({super.key});

  @override
  ConsumerState<CalendarScreen> createState() => _CalendarScreenState();
}

class _CalendarScreenState extends ConsumerState<CalendarScreen> {
  var _view = CalView.agenda;
  var _firm = false;
  var _matter = '';
  var _hearingsOnly = false;

  /// The agenda's first day, or any day of the month shown.
  late CalendarDay _anchor = _today;
  CalendarDay? _picked;
  Timer? _tick;
  var _wasHidden = false;

  CalendarDay get _today => dayOf(ref.read(todayClockProvider)(), allDay: false)!;

  /// The web reloads every minute; so does the calendar here, but only while it
  /// is on screen: another tab, a page pushed over it or a backgrounded app turn
  /// tickers off (the shell's other branches and covered routes sit in a
  /// disabled TickerMode), and the timer with them.
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final visible = TickerMode.valuesOf(context).enabled;
    if (visible && _tick == null) {
      _tick = Timer.periodic(const Duration(minutes: 1), (_) {
        if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.paused) ref.invalidate(calendarProvider);
      });
      // Back on screen after another tab or a page over it: load again now,
      // not up to a minute later.
      if (_wasHidden) {
        _wasHidden = false;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) ref.invalidate(calendarProvider);
        });
      }
    } else if (!visible && _tick != null) {
      _tick!.cancel();
      _tick = null;
      _wasHidden = true;
    }
  }

  /// Whether the minute reload is running (for tests).
  @visibleForTesting
  bool get ticking => _tick != null;

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  CalendarQuery get _query => _view == CalView.agenda
      ? CalendarQuery(from: _anchor, days: kAgendaDays, firm: _firm, matter: _matter)
      : CalendarQuery(from: monthGridStart(_anchor.year, _anchor.month), days: 42, firm: _firm, matter: _matter);

  void _step(int dir) => setState(() {
    _picked = null;
    _anchor = _view == CalView.agenda
        ? addDays(_anchor, kAgendaDays * dir)
        : CalendarDay(DateTime.utc(_anchor.year, _anchor.month + dir).year, DateTime.utc(_anchor.year, _anchor.month + dir).month, 1);
  });

  void _goToday() => setState(() {
    _anchor = _today;
    _picked = null;
  });

  Future<void> _refresh() async {
    ref.invalidate(calendarProvider);
    try {
      await ref.read(calendarProvider(_query).future).timeout(const Duration(seconds: 8));
    } catch (_) {
      // What arrives later still shows.
    }
  }

  void _openItem(CalItem item, CalendarData data) => CalendarItemSheet.show(
    context,
    item: item,
    clashes: data.clashes,
    canWrite: data.canWrite,
    onOpenMatter: (id) => context.push(AppRoutes.matter(id)),
    onChanged: () => ref.invalidate(calendarProvider),
  );

  Future<void> _add(List<Matter> matters) async {
    final added = await AddDateSheet.show(context, matters: matters, matter: _matter, day: _picked ?? (_view == CalView.agenda ? _today : _anchor));
    if (added == true) ref.invalidate(calendarProvider);
  }

  Future<void> _pickMatter(List<Matter> matters) async {
    final picked = await pickMatter(context, matters: matters, selected: _matter, title: 'Show dates for', allLabel: 'All my ${terms.matters}');
    if (picked != null) setState(() => _matter = picked);
  }

  @override
  Widget build(BuildContext context) {
    final role = ref.watch(meProvider.select((u) => u?.role));
    final canFirm = role == Role.partner || role == Role.admin;
    final matters = ref.watch(shellMattersProvider).live;
    final query = _query;
    final async = ref.watch(calendarProvider(query));
    final data = async.value;
    final today = _today;
    final matterName = _matter.isEmpty ? null : ref.watch(shellMattersProvider.select((s) => s.all[_matter]?.name));

    final items = data == null ? const <CalItem>[] : [for (final i in data.items) if (!_hearingsOnly || i.kind == CalKind.hearing) i];
    final clashing = data?.clashing ?? const <String>{};

    Widget body;
    if (data == null && async.hasError) {
      final err = async.error;
      body = err is ApiError && err.isForbidden
          ? const ErrorState.noAccess()
          : ErrorState(title: "Couldn't load the calendar", message: err is ApiError ? err.message : null, onRetry: () => ref.invalidate(calendarProvider));
    } else if (data == null) {
      body = const SkeletonList(count: 5);
    } else if (_view == CalView.agenda) {
      body = _Agenda(
        days: groupByDay(items, from: query.from, days: query.days),
        today: today,
        clashing: clashing,
        onOpen: (i) => _openItem(i, data),
      );
    } else {
      final picked = _picked ?? (today.year == _anchor.year && today.month == _anchor.month ? today : CalendarDay(_anchor.year, _anchor.month, 1));
      body = _Month(
        year: _anchor.year,
        month: _anchor.month,
        items: items,
        today: today,
        picked: picked,
        clashing: clashing,
        onPick: (d) => setState(() => _picked = d),
        onOpen: (i) => _openItem(i, data),
      );
    }

    final header = <Widget>[
      const ConnectivityBanner(),
      SizedBox(
        height: kMinTouchTarget,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          children: [
            FilterPill(label: 'Agenda', selected: _view == CalView.agenda, onTap: () => setState(() {
              _view = CalView.agenda;
              _anchor = _today;
              _picked = null;
            })),
            FilterPill(label: 'Month', selected: _view == CalView.month, onTap: () => setState(() {
              _view = CalView.month;
              _picked = null;
            })),
            if (canFirm) ...[
              const SizedBox(width: 8),
              FilterPill(label: 'Mine', selected: !_firm, onTap: () => setState(() => _firm = false)),
              FilterPill(label: 'Firm', selected: _firm, onTap: () => setState(() => _firm = true)),
            ],
            const SizedBox(width: 8),
            FilterPill(label: matterName ?? 'All my ${terms.matters}', selected: _matter.isNotEmpty, menu: true, onTap: () => _pickMatter(matters)),
            FilterPill(label: 'Hearings only', selected: _hearingsOnly, onTap: () => setState(() => _hearingsOnly = !_hearingsOnly)),
          ],
        ),
      ),
      _RangeBar(
        label: _view == CalView.agenda
            ? '${shortDay(query.from)} to ${shortDay(addDays(query.from, query.days - 1))}'
            : monthTitle(_anchor),
        onEarlier: () => _step(-1),
        onLater: () => _step(1),
        onToday: _goToday,
      ),
      if (data != null) ..._notes(data, items),
    ];

    return TabScreen(
      title: 'Calendar',
      actions: [
        IconButton(
          tooltip: 'Add a hearing or date',
          icon: const Icon(Icons.add_rounded),
          onPressed: matters.isEmpty ? null : () => _add(matters),
        ),
      ],
      child: RefreshIndicator.adaptive(
        onRefresh: withRefreshHaptic(_refresh),
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverList.list(children: header),
            if (body is _Agenda || body is _Month)
              SliverToBoxAdapter(child: body)
            else
              SliverFillRemaining(hasScrollBody: false, child: body),
            SliverToBoxAdapter(child: SizedBox(height: MediaQuery.paddingOf(context).bottom + 24)),
          ],
        ),
      ),
    );
  }

  /// The connection note and the clash lines above the list.
  List<Widget> _notes(CalendarData data, List<CalItem> items) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final shown = {for (final i in items) i.id: i};
    // A clash with itself is a weekend date; one line each.
    final lines = [
      for (final c in data.clashes)
        if (shown[c.a] != null) (c, shown[c.a]!),
    ];
    return [
      if (!data.connectedCalendar)
        _Note(
          onTap: () => context.push(AppRoutes.settings),
          child: Text.rich(
            TextSpan(children: [
              TextSpan(text: 'Connect Google or Outlook', style: TextStyle(color: scheme.primary, fontWeight: FontWeight.w500)),
              const TextSpan(text: ' to see your own events here.'),
            ]),
            style: text.meta.copyWith(fontSize: 13.5),
          ),
        )
      else if (data.connectionStatus == 'needs_reconnect')
        _Note(
          onTap: () => context.push(AppRoutes.settings),
          child: Text('Your calendar connection stopped working. Connect again in Settings.', style: text.meta.copyWith(fontSize: 13.5, color: status.blocked)),
        ),
      if (lines.isNotEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
          child: Semantics(
            container: true,
            liveRegion: true,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: status.blockedSoft,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: status.blocked.withValues(alpha: 0.3)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final (c, item) in lines.take(5))
                    InkWell(
                      onTap: () => _openItem(item, data),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                        child: Row(
                          children: [
                            Icon(Icons.warning_amber_rounded, size: 16, color: status.blocked),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                '${c.reason}: ${item.title}, ${shortDay(item.dayIn(phoneZone))}',
                                style: text.body.copyWith(fontSize: 13.5, color: status.blocked),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  if (lines.length > 5)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(24, 0, 0, 8),
                      child: Text('and ${lines.length - 5} more', style: text.meta.copyWith(fontSize: 12.5, color: status.blocked)),
                    ),
                ],
              ),
            ),
          ),
        ),
    ];
  }
}

const _monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/// "October 2026".
String monthTitle(CalendarDay d) => '${_monthNames[d.month - 1]} ${d.year}';

class _Note extends StatelessWidget {
  const _Note({required this.child, required this.onTap});

  final Widget child;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 16),
    child: InkWell(
      onTap: onTap,
      child: ConstrainedBox(constraints: const BoxConstraints(minHeight: kMinTouchTarget), child: Align(alignment: Alignment.centerLeft, child: child)),
    ),
  );
}

class _RangeBar extends StatelessWidget {
  const _RangeBar({required this.label, required this.onEarlier, required this.onLater, required this.onToday});

  final String label;
  final VoidCallback onEarlier;
  final VoidCallback onLater;
  final VoidCallback onToday;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 0, 8, 0),
      child: Row(
        children: [
          IconButton(tooltip: 'Earlier', onPressed: onEarlier, icon: const Icon(Icons.chevron_left_rounded)),
          Expanded(child: Text(label, style: text.title.copyWith(fontSize: 17), maxLines: 1, overflow: TextOverflow.ellipsis)),
          IconButton(tooltip: 'Later', onPressed: onLater, icon: const Icon(Icons.chevron_right_rounded)),
          TextButton(onPressed: onToday, child: const Text('Today')),
        ],
      ),
    );
  }
}

/// The days that have something on them, each with its items.
class _Agenda extends StatelessWidget {
  const _Agenda({required this.days, required this.today, required this.clashing, required this.onOpen});

  final List<(CalendarDay, List<CalItem>)> days;
  final CalendarDay today;
  final Set<String> clashing;
  final void Function(CalItem) onOpen;

  @override
  Widget build(BuildContext context) {
    if (days.isEmpty) {
      return const Padding(
        padding: EdgeInsets.only(top: 24),
        child: EmptyState(icon: Icons.event_available_outlined, title: 'Nothing on the calendar for these days', body: 'Hearings, deadlines, tasks and your own events show here.'),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (day, items) in days) ...[
          _DayHeader(day: day, today: today),
          for (final i in items) CalendarRow(item: i, clash: clashing.contains(i.id), onTap: () => onOpen(i)),
        ],
      ],
    );
  }
}

class _DayHeader extends StatelessWidget {
  const _DayHeader({required this.day, required this.today});

  final CalendarDay day;
  final CalendarDay today;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final rel = day == today ? 'Today' : (day == addDays(today, 1) ? 'Tomorrow' : '');
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 6),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
      child: Semantics(
        header: true,
        child: Row(
          children: [
            Text(shortDay(day), style: text.body.copyWith(fontSize: 14, color: day == today ? scheme.primary : null).weight(600)),
            if (rel.isNotEmpty) ...[const SizedBox(width: 8), Text(rel, style: text.meta.copyWith(fontSize: 13))],
          ],
        ),
      ),
    );
  }
}

/// A month at a glance: six weeks from Monday, a dot per kind on each day
/// (red ring for a clash), and the picked day's items below.
class _Month extends StatelessWidget {
  const _Month({
    required this.year,
    required this.month,
    required this.items,
    required this.today,
    required this.picked,
    required this.clashing,
    required this.onPick,
    required this.onOpen,
  });

  final int year;
  final int month;
  final List<CalItem> items;
  final CalendarDay today;
  final CalendarDay picked;
  final Set<String> clashing;
  final ValueChanged<CalendarDay> onPick;
  final void Function(CalItem) onOpen;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final start = monthGridStart(year, month);
    final byDay = {for (final (d, list) in groupByDay(items, from: start, days: 42)) d: list};
    final dayItems = byDay[picked] ?? const <CalItem>[];
    const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: Column(
            children: [
              ExcludeSemantics(
                child: Row(
                  children: [for (final w in weekdays) Expanded(child: Center(child: Text(w, style: text.meta.copyWith(fontSize: 12))))],
                ),
              ),
              const SizedBox(height: 4),
              for (var week = 0; week < 6; week++)
                Row(
                  children: [
                    for (var d = 0; d < 7; d++)
                      Expanded(
                        child: Builder(builder: (context) {
                          final day = addDays(start, week * 7 + d);
                          final list = byDay[day] ?? const <CalItem>[];
                          final inMonth = day.month == month;
                          final isToday = day == today;
                          final isPicked = day == picked;
                          final clash = list.any((i) => clashing.contains(i.id));
                          final kinds = <CalKind>{for (final i in list) i.kind}.take(3).toList();
                          return Semantics(
                            button: true,
                            selected: isPicked,
                            label: '${shortDay(day)}, ${list.isEmpty ? 'nothing' : '${list.length} item${list.length == 1 ? '' : 's'}'}${clash ? ', clash' : ''}',
                            excludeSemantics: true,
                            child: InkWell(
                              borderRadius: BorderRadius.circular(10),
                              onTap: () => onPick(day),
                              child: Container(
                                constraints: const BoxConstraints(minHeight: kMinTouchTarget + 4),
                                margin: const EdgeInsets.all(1),
                                decoration: BoxDecoration(
                                  color: isPicked ? scheme.primary.withValues(alpha: 0.1) : null,
                                  borderRadius: BorderRadius.circular(10),
                                  border: clash ? Border.all(color: status.blocked.withValues(alpha: 0.6)) : null,
                                ),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Container(
                                      width: 26,
                                      height: 26,
                                      alignment: Alignment.center,
                                      decoration: isToday ? BoxDecoration(color: scheme.primary, shape: BoxShape.circle) : null,
                                      child: FittedBox(
                                        child: Text(
                                          '${day.day}',
                                          style: text.body.copyWith(
                                            fontSize: 14,
                                            color: isToday ? scheme.onPrimary : (inMonth ? null : status.mutedFg.withValues(alpha: 0.6)),
                                          ).weight(isToday || isPicked ? 600 : 400),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(height: 3),
                                    SizedBox(
                                      height: 6,
                                      child: Row(
                                        mainAxisAlignment: MainAxisAlignment.center,
                                        children: [
                                          for (final k in kinds)
                                            Container(
                                              width: 5,
                                              height: 5,
                                              margin: const EdgeInsets.symmetric(horizontal: 1),
                                              decoration: BoxDecoration(color: ToneColors.of(context, kindTone(k)).solid, shape: BoxShape.circle),
                                            ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        }),
                      ),
                  ],
                ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        _DayHeader(day: picked, today: today),
        if (dayItems.isEmpty)
          Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 12), child: Text('Nothing on this day.', style: text.meta.copyWith(fontSize: 14)))
        else
          for (final i in dayItems) CalendarRow(item: i, clash: clashing.contains(i.id), onTap: () => onOpen(i)),
      ],
    );
  }
}
