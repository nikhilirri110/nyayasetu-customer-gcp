import 'package:flutter/material.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../ui/pill.dart';
import '../../ui/tone.dart';
import 'calendar_data.dart';

/// Hearings carry the strongest colour; the lawyer's own events stay quiet;
/// busy time is grey (the web's KIND_STYLE).
Tone kindTone(CalKind k) => switch (k) {
  CalKind.hearing => Tone.judgment,
  CalKind.filing => Tone.blocked,
  CalKind.deadline => Tone.primary,
  CalKind.task => Tone.ok,
  CalKind.event || CalKind.busy => Tone.muted,
};

/// "All day", "3:00 PM" or "3:00 PM to 4:00 PM".
String whenLabel(CalItem i) => i.allDay ? 'All day' : '${clockTime(i.start)}${i.end != null ? ' to ${clockTime(i.end!)}' : ''}';

String statusLabel(String status) => switch (status) {
  'met' => 'Met',
  'missed' => 'Missed',
  'waived' => 'Waived',
  _ => '',
};

/// One item in a day's list: its time, kind colour, title, matter and where,
/// and flags for an unconfirmed date or a clash.
class CalendarRow extends StatelessWidget {
  const CalendarRow({super.key, required this.item, required this.clash, required this.onTap});

  final CalItem item;
  final bool clash;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final tone = ToneColors.of(context, kindTone(item.kind));
    final closed = item.closed && item.kind != CalKind.event;
    final meta = [
      if (item.matterName.isNotEmpty) item.matterName,
      if (item.court.isNotEmpty) item.court,
      if (item.location.isNotEmpty) item.location,
      if (item.personName.isNotEmpty) item.personName,
    ].join(' · ');
    final state = statusLabel(item.status);
    return Semantics(
      button: true,
      label: [
        kindLabels[item.kind]!,
        item.title,
        whenLabel(item),
        if (item.unconfirmed) 'Unconfirmed',
        if (state.isNotEmpty) state,
        if (clash) 'Clash',
      ].join(', '),
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 56),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 4,
                height: 38,
                margin: const EdgeInsets.only(right: 12, top: 2),
                decoration: BoxDecoration(
                  color: item.kind == CalKind.busy ? status.border : tone.solid,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(child: Text(whenLabel(item), style: text.mono.copyWith(fontSize: 12.5, color: status.mutedFg), maxLines: 1, overflow: TextOverflow.ellipsis)),
                        const SizedBox(width: 8),
                        Text(kindLabels[item.kind]!, style: text.meta.copyWith(fontSize: 12.5, color: tone.foreground).weight(500)),
                        if (clash) ...[
                          const SizedBox(width: 6),
                          Icon(Icons.warning_amber_rounded, size: 15, color: status.blocked),
                        ],
                      ],
                    ),
                    const SizedBox(height: 2),
                    Text(
                      item.title,
                      style: text.body.copyWith(
                        fontSize: 15,
                        color: closed ? status.mutedFg : null,
                        decoration: closed ? TextDecoration.lineThrough : null,
                      ).weight(500),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (meta.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(meta, style: text.meta.copyWith(fontSize: 13), maxLines: 2, overflow: TextOverflow.ellipsis),
                    ],
                    if (item.unconfirmed || state.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: [
                          if (item.unconfirmed) const Pill(label: 'Unconfirmed', tone: Tone.judgment),
                          if (state.isNotEmpty) Pill(label: state),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
