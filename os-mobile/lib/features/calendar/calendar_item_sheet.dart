import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../app/platform_only_screen.dart' show webLauncherProvider;
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/files/opener.dart';
import '../../core/format.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/clashes.dart';
import '../../data/models.dart';
import '../../ui/external_link.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import 'calendar_data.dart';
import 'calendar_widgets.dart';

/// Hands a calendar file to the phone (its Calendar offers to add it). Replaced in tests.
final deviceCalendarProvider = Provider<Future<OpenOutcome> Function(String path)>((ref) => openWithOs);

/// Writes a calendar file for the phone to take and returns its path. Replaced in tests.
final calendarFileWriterProvider = Provider<Future<String> Function(String name, String content)>(
  (ref) => (name, content) async {
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}${Platform.pathSeparator}$name');
    await file.writeAsString(content);
    return file.path;
  },
);

/// One calendar item, opened: what it is, where, and what the lawyer can do
/// with it (confirm a date Lisa found, mark it met or missed, move it, put it in
/// the phone's calendar or the connected one, join the meeting, file an event
/// under its matter).
abstract final class CalendarItemSheet {
  static Future<void> show(
    BuildContext context, {
    required CalItem item,
    required List<Clash> clashes,
    required bool canWrite,
    required void Function(String matterId) onOpenMatter,
    required VoidCallback onChanged,
  }) {
    return AppSheet.show<void>(
      context,
      useRootNavigator: true,
      child: CalendarItemDetail(item: item, clashes: clashes, canWrite: canWrite, onOpenMatter: onOpenMatter, onChanged: onChanged),
    );
  }
}

class CalendarItemDetail extends ConsumerStatefulWidget {
  const CalendarItemDetail({
    super.key,
    required this.item,
    required this.clashes,
    required this.canWrite,
    required this.onOpenMatter,
    required this.onChanged,
  });

  final CalItem item;
  final List<Clash> clashes;
  final bool canWrite;
  final void Function(String matterId) onOpenMatter;
  final VoidCallback onChanged;

  @override
  ConsumerState<CalendarItemDetail> createState() => _CalendarItemDetailState();
}

class _CalendarItemDetailState extends ConsumerState<CalendarItemDetail> {
  String? _busy;

  CalItem get i => widget.item;

  /// Tells the calendar a change was made (it may be gone by now: nothing to reload then).
  void _changed() {
    try {
      widget.onChanged();
    } catch (_) {}
  }

  /// Runs one change; on success says so, closes the sheet and reloads the calendar.
  Future<void> _act(String key, Future<void> Function() fn, String done) async {
    if (_busy != null) return;
    setState(() => _busy = key);
    try {
      await fn();
      // The change is made: the calendar loads again even if the sheet was
      // swiped away meanwhile.
      _changed();
      if (!mounted) return;
      HapticFeedback.lightImpact();
      AppToast.show(context, done, tone: ToastTone.success);
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = null);
      AppToast.show(context, e is ApiError ? 'Not done. ${e.message}' : 'Not done. Try again.', tone: ToastTone.error);
    }
  }

  void _deadline(String action) {
    final actions = ref.read(calendarActionsProvider);
    final done = switch (action) {
      'confirm' => 'Date confirmed',
      'reopen' => 'Reopened',
      _ => 'Marked $action',
    };
    _act(action, () => actions.deadline(i.recordId, action), done);
  }

  Future<void> _move() async {
    final day = i.dayIn(phoneZone);
    final picked = await showAdaptiveDate(
      context,
      initialDate: day.toLocal(),
      firstDate: DateTime(day.year - 2),
      lastDate: DateTime(day.year + 5),
      helpText: 'Move to',
    );
    if (picked == null || !mounted) return;
    TimeOfDay? time;
    if (!i.allDay) {
      time = await showAdaptiveTime(context, initialTime: TimeOfDay.fromDateTime(i.start.toLocal()));
      if (time == null || !mounted) return;
    }
    final to = CalendarDay(picked.year, picked.month, picked.day);
    final due = deadlineDue(to, time: time);
    await _act('move', () => ref.read(calendarActionsProvider).deadline(i.recordId, 'edit', due: due), 'Date moved to ${shortDay(to)}');
  }

  Future<void> _toPhone() async {
    if (_busy != null) return;
    setState(() => _busy = 'phone');
    try {
      final name = '${i.recordId.replaceAll(RegExp(r'[^A-Za-z0-9]'), '')}.ics';
      final path = await ref.read(calendarFileWriterProvider)(name, icsFor(i, now: DateTime.now()));
      final outcome = await ref.read(deviceCalendarProvider)(path);
      if (!mounted) return;
      if (outcome == OpenOutcome.noApp) AppToast.show(context, 'Nothing on this phone can add calendar entries.', tone: ToastTone.error);
    } catch (_) {
      if (mounted) AppToast.show(context, 'Could not add it to your phone calendar.', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  /// Puts the date into the connected calendar; the event link the server
  /// returns opens through the confirmed external-link flow, like every other link.
  Future<void> _toConnected() async {
    if (_busy != null) return;
    setState(() => _busy = 'cal');
    try {
      final url = await ref.read(calendarActionsProvider).addToConnectedCalendar(i.recordId);
      _changed();
      if (!mounted) return;
      HapticFeedback.lightImpact();
      AppToast.show(context, 'Added to your calendar', tone: ToastTone.success);
      // Done: the spinner stops while the link asks to leave the app.
      setState(() => _busy = null);
      if (url.isNotEmpty) await openExternalLink(context, url, siteBase: ref.read(siteProvider).baseUrl, launch: ref.read(webLauncherProvider));
      if (!mounted) return;
      Navigator.of(context).pop();
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = null);
      AppToast.show(context, e is ApiError ? 'Not done. ${e.message}' : 'Not done. Try again.', tone: ToastTone.error);
    }
  }

  void _open(String href) =>
      openExternalLink(context, href, siteBase: ref.read(siteProvider).baseUrl, launch: ref.read(webLauncherProvider));

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final tone = ToneColors.of(context, kindTone(i.kind));
    final mine = [for (final c in widget.clashes) if (c.a == i.id || c.b == i.id) c.reason];
    final open = !i.closed;
    final state = statusLabel(i.status);
    final busy = _busy != null;
    final day = i.dayIn(phoneZone);

    // The pending proposal that would file this event under its suggested matter.
    RecordModel? link;
    if (i.suggestedMatter.isNotEmpty) {
      final proposals = ref.watch(liveListProvider(const LiveQuery('proposals', filter: 'status = "pending" && change = "link_event"', perPage: 50))).value;
      for (final p in proposals ?? const <RecordModel>[]) {
        final payload = p.data['payload'];
        if (payload is Map && payload['event'] == i.recordId) link = p;
      }
    }

    Widget spin(String key, IconData icon, {Color? color}) => _busy == key
        ? SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: color))
        : Icon(icon, size: 18);

    final actions = <Widget>[
      if (i.isDate && i.unconfirmed && open)
        FilledButton.icon(onPressed: busy ? null : () => _deadline('confirm'), icon: spin('confirm', Icons.check_rounded, color: scheme.onPrimary), label: const Text('Confirm date')),
      if (i.isDate && i.status == 'open') ...[
        OutlinedButton(onPressed: busy ? null : () => _deadline('met'), child: const Text('Mark met')),
        OutlinedButton(onPressed: busy ? null : () => _deadline('missed'), child: const Text('Mark missed')),
        OutlinedButton.icon(onPressed: busy ? null : _move, icon: spin('move', Icons.edit_calendar_outlined), label: const Text('Change date')),
      ],
      if (i.isDate && !open) OutlinedButton(onPressed: busy ? null : () => _deadline('reopen'), child: const Text('Reopen')),
      if (i.kind == CalKind.task && i.status == 'open')
        FilledButton.icon(
          onPressed: busy ? null : () => _act('task', () => ref.read(calendarActionsProvider).taskDone(i.recordId), 'Task done'),
          icon: spin('task', Icons.check_rounded, color: scheme.onPrimary),
          label: const Text('Mark done'),
        ),
      if (i.kind != CalKind.busy)
        OutlinedButton.icon(onPressed: busy ? null : _toPhone, icon: spin('phone', Icons.event_available_outlined), label: const Text('Add to phone calendar')),
      if (i.isDate && widget.canWrite)
        OutlinedButton.icon(onPressed: busy ? null : _toConnected, icon: spin('cal', Icons.calendar_month_outlined), label: const Text('Add to my calendar')),
      if (i.meetingUrl.isNotEmpty) FilledButton.icon(onPressed: () => _open(i.meetingUrl), icon: const Icon(Icons.videocam_outlined, size: 18), label: const Text('Join')),
      if (i.webLink.isNotEmpty)
        OutlinedButton.icon(onPressed: () => _open(i.webLink), icon: const Icon(Icons.open_in_new_rounded, size: 18), label: const Text('Open in your calendar')),
      if (link != null)
        OutlinedButton.icon(
          onPressed: busy ? null : () => _act('link', () => ref.read(calendarActionsProvider).approveProposal(link!.id), 'Linked to the ${terms.matter}'),
          icon: spin('link', Icons.link_rounded),
          label: Text('Link to the ${terms.matter}'),
        ),
      if (i.matter.isNotEmpty)
        TextButton(
          onPressed: () {
            Navigator.of(context).pop();
            widget.onOpenMatter(i.matter);
          },
          child: Text('Open ${terms.matter}'),
        ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(width: 8, height: 8, decoration: BoxDecoration(color: i.kind == CalKind.busy ? status.mutedFg : tone.solid, shape: BoxShape.circle)),
                const SizedBox(width: 6),
                Text(kindLabels[i.kind]!, style: text.meta.copyWith(fontSize: 13).weight(500)),
              ],
            ),
            if (i.unconfirmed) const Pill(label: 'Unconfirmed', tone: Tone.judgment),
            if (state.isNotEmpty) Pill(label: state),
          ],
        ),
        const SizedBox(height: 8),
        Semantics(header: true, child: Text(i.title, style: text.title.copyWith(fontSize: 22, height: 1.25))),
        const SizedBox(height: 4),
        Text('${longDay(day.toLocal())} · ${whenLabel(i)}', style: text.meta.copyWith(fontSize: 14)),
        if (mine.isNotEmpty) ...[
          const SizedBox(height: Space.stack),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: status.blockedSoft, borderRadius: BorderRadius.circular(10)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final r in mine)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 2),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Padding(padding: const EdgeInsets.only(top: 2), child: Icon(Icons.warning_amber_rounded, size: 16, color: status.blocked)),
                        const SizedBox(width: 6),
                        Expanded(child: Text(r, style: text.body.copyWith(fontSize: 14, color: status.blocked))),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: Space.stack),
        if (i.matterName.isNotEmpty) _Row(label: terms.Matter, value: i.matterName),
        if (i.court.isNotEmpty) _Row(label: 'Court', value: i.court),
        if (i.location.isNotEmpty) _Row(label: 'Where', value: i.location),
        if (i.personName.isNotEmpty) _Row(label: 'Who', value: i.personName),
        if (i.unconfirmed)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text('Lisa took this date from a document, email or hearing note. Check it against the source, then confirm.', style: text.meta.copyWith(fontSize: 13)),
          ),
        if (i.kind == CalKind.busy)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text("A colleague's own calendar shows them busy. Titles are never shared.", style: text.meta.copyWith(fontSize: 13)),
          ),
        const SizedBox(height: 14),
        Wrap(spacing: 8, runSpacing: 6, children: actions),
        if (i.isDate && !widget.canWrite)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(
              'To put dates straight into Google or Outlook, connect your calendar with "Add events" on in Settings.',
              style: text.meta.copyWith(fontSize: 12.5),
            ),
          ),
      ],
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 72, child: Text(label, style: text.meta.copyWith(fontSize: 14))),
          Expanded(child: Text(value, style: text.body.copyWith(fontSize: 14))),
        ],
      ),
    );
  }
}
