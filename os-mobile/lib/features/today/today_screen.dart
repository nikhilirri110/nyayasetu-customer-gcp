import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/screen_frame.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/motion.dart' show withRefreshHaptic;
import '../causelist/confirm_screen.dart';
import '../causelist/court_today.dart';
import '../hearing_update/hearings_today_card.dart';
import '../identity/identity_page.dart';
import '../listening/listening_bar.dart' show ListenButton;
import 'agenda.dart';
import 'brief_and_due.dart';
import 'case_shortcuts.dart';
import 'lisa_activity.dart';
import 'needs_you.dart';
import 'tasks_section.dart';
import 'today_data.dart';

/// Today: what needs me, what Lisa did, what is due. The web's Today page, in
/// one scroll: Needs you first, then the day's agenda, Lisa's work, the brief,
/// tasks, what is coming up and what changed since yesterday.
class TodayScreen extends ConsumerStatefulWidget {
  const TodayScreen({super.key});

  @override
  ConsumerState<TodayScreen> createState() => _TodayScreenState();
}

class _TodayScreenState extends ConsumerState<TodayScreen> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 30), (_) => ref.read(todayNowProvider.notifier).tick());
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && ref.read(indiaSiteProvider)) maybeOfferIdentity(context, ref);
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  /// Makes every live list fetch again and waits (briefly) for the first
  /// answers, so the spinner lasts as long as there is something to wait for.
  Future<void> _refresh() async {
    ref.read(liveRefreshProvider.notifier).refreshAll();
    ref.read(todayNowProvider.notifier).tick();
    try {
      await Future.wait([
        ref.read(liveListProvider(todayApprovalsQuery).future),
        ref.read(liveListProvider(todayJudgmentsQuery).future),
        ref.read(liveListProvider(todayPlansQuery).future),
        Future<void>.delayed(const Duration(milliseconds: 600)),
      ]).timeout(const Duration(seconds: 6));
    } catch (_) {
      // Offline or slow: whatever arrives later still shows.
    }
  }

  void _retry() => ref.read(liveRefreshProvider.notifier).refreshAll();

  @override
  Widget build(BuildContext context) {
    final data = ref.watch(todayProvider);
    // Relative times, the greeting and (past midnight) which day is today keep up with the clock.
    final now = ref.watch(todayNowProvider);
    final features = ref.watch(firmProvider.select((f) => f?.features));
    final bottom = MediaQuery.paddingOf(context).bottom;
    final india = ref.watch(indiaSiteProvider);
    if (india) {
      // The first time on the India site: who you are on the court lists (skippable).
      ref.listen(freshMeStateProvider, (_, _) => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) maybeOfferIdentity(context, ref);
      }));
    }
    final needsYou = NeedsYouSection(part: data.needsYou, now: now, onRetry: _retry);
    final agenda = AgendaSection(part: data.agenda, showCalendarLink: features?.calendar ?? false, onRetry: _retry);
    final lisa = LisaSection(working: data.working, workingLoading: data.workingLoading, workingError: data.workingError, finished: data.finished, now: now, onRetry: _retry);
    final brief = data.briefEnabled ? BriefSection(part: data.brief, now: now, onRetry: _retry) : null;
    final tasks = TasksSection(part: data.tasks, today: data.today, onRetry: _retry);
    final comingUp = ComingUpSection(part: data.comingUp, today: data.today, matterName: data.matterNames, onRetry: _retry);
    final since = SinceYesterday(part: data.changes, now: now, onRetry: _retry);
    final cases = CaseShortcutsSection(today: data.today);
    final first = ref.watch(meProvider.select((u) => u?.name.trim().split(RegExp(r'\s+')).first ?? ''));
    // The tab bar already says Today: the page's title is the greeting, with
    // the date under it.
    return TabScreen(
      title: '${greetingFor(now)}${first.isEmpty ? '' : ', $first'}',
      subtitle: longDay(now),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: RefreshIndicator.adaptive(
              onRefresh: withRefreshHaptic(_refresh),
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: EdgeInsets.fromLTRB(Space.gutter, Space.x2, Space.gutter, bottom + Space.x8),
                children: india
                    // The advocate's day (spec 2.5): court first, then Listen,
                    // what needs them, Lisa's work and tasks, then the rest.
                    ? [
                        _Status(data: data),
                        const HearingsTodayCard(),
                        const CauselistConfirmCard(),
                        const IdentityTodayCard(),
                        CourtTodaySection(onRetry: _retry),
                        const ListenButton(),
                        needsYou,
                        cases,
                        lisa,
                        tasks,
                        agenda,
                        ?brief,
                        comingUp,
                        since,
                      ]
                    : [
                        _Status(data: data),
                        const ListenButton(),
                        needsYou,
                        cases,
                        agenda,
                        lisa,
                        ?brief,
                        tasks,
                        comingUp,
                        since,
                      ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

String greetingFor(DateTime now) {
  final h = now.hour;
  return h < 5
      ? 'Good evening'
      : h < 12
          ? 'Good morning'
          : h < 18
              ? 'Good afternoon'
              : 'Good evening';
}

/// One quiet line at the top, only when it says something the sections do
/// not: that nothing needs the lawyer (the page's one empty state), or that it
/// could not be checked. Otherwise nothing: the Needs you count says it.
class _Status extends StatelessWidget {
  const _Status({required this.data});

  final TodayData data;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final String? line = data.statusLoading
        ? null
        : data.statusFailed
            ? "Couldn't check what needs you."
            : data.attention == 0
                ? 'Nothing needs you right now.'
                : null;
    if (line == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: Space.x1),
      child: Text(line, style: text.body.copyWith(color: StatusColors.of(context).mutedFg)),
    );
  }
}
