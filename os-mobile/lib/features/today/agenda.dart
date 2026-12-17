import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import 'today_common.dart';
import 'today_data.dart';

const _kindText = {
  AgendaKind.hearing: 'Hearing',
  AgendaKind.filing: 'Filing',
  AgendaKind.deadline: 'Deadline',
  AgendaKind.task: 'Task',
  AgendaKind.event: 'Event',
};

Tone _toneOf(AgendaKind k) => switch (k) {
  AgendaKind.hearing => Tone.judgment,
  AgendaKind.filing => Tone.blocked,
  AgendaKind.deadline => Tone.primary,
  AgendaKind.task => Tone.ok,
  AgendaKind.event => Tone.muted,
};

/// Today's and tomorrow's hearings, deadlines, tasks and (with the calendar on)
/// events. Date-only items read "Hearing", "Deadline" and so on where a timed
/// one reads its time.
class AgendaSection extends StatelessWidget {
  const AgendaSection({super.key, required this.part, required this.showCalendarLink, required this.onRetry});

  final Part<Agenda> part;
  final bool showCalendarLink;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final a = part.data;
    if (!part.loading && !part.failed && a.isEmpty && a.nextHearing == null && a.weekClashes == 0) return const SizedBox.shrink();
    return TodaySection(
      title: 'Agenda',
      action: showCalendarLink
          ? TextButton(
              onPressed: () => context.go(AppRoutes.calendar),
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: const EdgeInsets.symmetric(horizontal: 8)),
              child: Text('Calendar', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
            )
          : null,
      child: PartBody<Agenda>(
        part: part,
        onRetry: onRetry,
        builder: (agenda) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (agenda.nextHearing != null) _NextHearing(agenda: agenda),
            if (agenda.weekClashes > 0) _ClashLine(count: agenda.weekClashes),
            if (agenda.today.isNotEmpty) _DayCard(label: 'Today', items: agenda.today),
            if (agenda.today.isNotEmpty && agenda.tomorrow.isNotEmpty) const SizedBox(height: Space.stack),
            if (agenda.tomorrow.isNotEmpty) _DayCard(label: 'Tomorrow', items: agenda.tomorrow),
          ],
        ),
      ),
    );
  }
}

/// "2 clashes this week": opens the calendar.
class _ClashLine extends StatelessWidget {
  const _ClashLine({required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final blocked = StatusColors.of(context).blocked;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Semantics(
        button: true,
        child: InkWell(
          onTap: () => context.go(AppRoutes.calendar),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: kMinTouchTarget),
            child: Row(
              children: [
                ExcludeSemantics(child: Icon(Icons.warning_amber_rounded, size: 18, color: blocked)),
                const SizedBox(width: 6),
                Text('$count ${count == 1 ? 'clash' : 'clashes'} this week', style: text.body.copyWith(fontSize: 14, color: blocked).weight(500)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _NextHearing extends StatelessWidget {
  const _NextHearing({required this.agenda});

  final Agenda agenda;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final h = agenda.nextHearing!;
    final days = agenda.nextHearingDays;
    final when = days == 0 ? 'today' : (days == 1 ? 'tomorrow' : 'in $days days');
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        onTap: () => openFromToday(context, h.route!),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text.rich(
              TextSpan(
                style: text.meta.copyWith(fontSize: 14, height: 1.35),
                children: [
                  TextSpan(text: 'Next hearing $when: '),
                  TextSpan(
                    text: h.matterName.isNotEmpty ? h.matterName : h.title,
                    style: text.body.copyWith(fontSize: 14).weight(500),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DayCard extends StatelessWidget {
  const _DayCard({required this.label, required this.items});

  final String label;
  final List<AgendaItem> items;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return TodayCard(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
          child: Semantics(header: true, child: Text(label, style: text.meta.copyWith(fontSize: 13).weight(500))),
        ),
        if (items.isEmpty)
          Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 12), child: Text('Nothing scheduled.', style: text.meta.copyWith(fontSize: 14)))
        else
          for (final i in items) _AgendaRow(item: i),
      ],
    );
  }
}

class _AgendaRow extends StatelessWidget {
  const _AgendaRow({required this.item});

  final AgendaItem item;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final tone = ToneColors.of(context, _toneOf(item.kind));
    final time = item.allDay || item.start == null ? _kindText[item.kind]! : clockTime(item.start!);
    final under = [if (item.matterName.isNotEmpty) item.matterName, if (item.court.isNotEmpty) item.court].join(', ');
    return TodayRowTap(
      onTap: item.route == null ? null : () => openFromToday(context, item.route!),
      padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 76,
            child: Row(
              children: [
                Container(width: 6, height: 6, decoration: BoxDecoration(color: tone.solid, shape: BoxShape.circle)),
                const SizedBox(width: 8),
                Expanded(child: Text(time, style: text.meta.copyWith(fontSize: 13, fontFeatures: const [FontFeature.tabularFigures()]), maxLines: 1, overflow: TextOverflow.clip)),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (item.clash)
                  Text.rich(
                    TextSpan(
                      children: [
                        WidgetSpan(
                          alignment: PlaceholderAlignment.middle,
                          child: Semantics(label: 'Clash', child: Padding(padding: const EdgeInsets.only(right: 4), child: Icon(Icons.warning_amber_rounded, size: 16, color: status.blocked))),
                        ),
                        TextSpan(text: item.title),
                      ],
                      style: text.body.weight(item.kind == AgendaKind.hearing ? 600 : 400),
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  )
                else
                  Text(item.title, style: text.body.weight(item.kind == AgendaKind.hearing ? 600 : 400), maxLines: 2, overflow: TextOverflow.ellipsis),
                if (under.isNotEmpty || item.unconfirmed) ...[
                  const SizedBox(height: 2),
                  Text.rich(
                    TextSpan(
                      style: text.meta,
                      children: [
                        TextSpan(text: under),
                        if (item.unconfirmed) TextSpan(text: under.isEmpty ? 'Unconfirmed' : ' · unconfirmed', style: TextStyle(color: status.judgment)),
                      ],
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ],
            ),
          ),
          if (item.meetingUrl.isNotEmpty)
            TextButton.icon(
              onPressed: () => _join(item.meetingUrl),
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: const EdgeInsets.symmetric(horizontal: 8)),
              icon: const Icon(Icons.videocam_outlined, size: 18),
              label: const Text('Join'),
            )
          else
            const SizedBox(width: 8),
        ],
      ),
    );
  }

  Future<void> _join(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null || !(uri.scheme == 'https' || uri.scheme == 'http')) return;
    try {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      // Nothing can open it; the row still opens the matter or calendar.
    }
  }
}
