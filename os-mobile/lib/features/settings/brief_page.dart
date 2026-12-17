import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'settings_common.dart';

const _zones = ['Asia/Kolkata', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Asia/Dubai', 'Asia/Singapore'];
const _days = [(1, 'Mon'), (2, 'Tue'), (3, 'Wed'), (4, 'Thu'), (5, 'Fri'), (6, 'Sat'), (0, 'Sun')];

/// One brief: on or off, when, which days (empty: every day), and by email too.
@immutable
class BriefSlot {
  const BriefSlot({this.enabled = false, this.at = '07:30', this.email = false, this.weekdays = const [], this.nextRun = ''});

  factory BriefSlot.fromJson(Object? json) {
    final m = json is Map ? json : const {};
    return BriefSlot(
      enabled: m['enabled'] == true,
      at: m['at'] is String ? m['at'] as String : '07:30',
      email: m['email'] == true,
      weekdays: [for (final d in (m['weekdays'] is List ? m['weekdays'] as List : const [])) if (d is num) d.toInt()],
      nextRun: m['next_run'] is String ? m['next_run'] as String : '',
    );
  }

  final bool enabled;
  final String at;
  final bool email;
  final List<int> weekdays;
  final String nextRun;

  BriefSlot copyWith({bool? enabled, String? at, bool? email, List<int>? weekdays}) =>
      BriefSlot(enabled: enabled ?? this.enabled, at: at ?? this.at, email: email ?? this.email, weekdays: weekdays ?? this.weekdays, nextRun: nextRun);

  Map<String, Object> toJson() => {'enabled': enabled, 'at': at, 'email': email, 'weekdays': weekdays};

  bool on(int day) => weekdays.isEmpty || weekdays.contains(day);

  /// Every day picked is stored as "every day".
  BriefSlot toggled(int day) {
    final all = {...(weekdays.isEmpty ? [for (final d in _days) d.$1] : weekdays)};
    all.contains(day) ? all.remove(day) : all.add(day);
    return copyWith(weekdays: all.length == 7 || all.isEmpty ? const [] : (all.toList()..sort()));
  }

  @override
  bool operator ==(Object other) =>
      other is BriefSlot && other.enabled == enabled && other.at == at && other.email == email && _sameList(other.weekdays, weekdays);

  @override
  int get hashCode => Object.hash(enabled, at, email, Object.hashAll(weekdays));
}

bool _sameList(List<int> a, List<int> b) => a.length == b.length && [for (var i = 0; i < a.length; i++) a[i] == b[i]].every((x) => x);

/// Brief and reminders (`/api/os/briefs/settings`): the morning and end-of-day
/// brief in the person's time zone, and email reminders before hearings and
/// filing deadlines. All off by default.
class BriefPage extends ConsumerStatefulWidget {
  const BriefPage({super.key});

  @override
  ConsumerState<BriefPage> createState() => _BriefPageState();
}

class _BriefPageState extends ConsumerState<BriefPage> {
  final _load = GlobalKey<ApiLoadState<Map<String, dynamic>>>();
  String? _tz;
  BriefSlot? _morning;
  BriefSlot? _evening;
  bool? _reminders;
  Map<String, dynamic>? _savedFrom;
  var _busy = false;

  void _adopt(Map<String, dynamic> s) {
    if (identical(s, _savedFrom)) return;
    _savedFrom = s;
    _tz = '${s['timezone'] ?? 'America/New_York'}';
    _morning = BriefSlot.fromJson(s['morning']);
    _evening = BriefSlot.fromJson(s['evening']);
    _reminders = (s['reminders'] is Map) && (s['reminders'] as Map)['enabled'] == true;
  }

  bool _dirty(Map<String, dynamic> s) =>
      _tz != '${s['timezone'] ?? ''}' ||
      _morning != BriefSlot.fromJson(s['morning']) ||
      _evening != BriefSlot.fromJson(s['evening']) ||
      _reminders != ((s['reminders'] is Map) && (s['reminders'] as Map)['enabled'] == true);

  Future<void> _save(Future<void> Function() reload) async {
    setState(() => _busy = true);
    try {
      await ref.read(osApiProvider).put<Object?>('/briefs/settings', {
        'timezone': _tz,
        'morning': _morning!.toJson(),
        'evening': _evening!.toJson(),
        'reminders': {'enabled': _reminders},
      });
      if (mounted) AppToast.show(context, 'Saved', tone: ToastTone.success);
      _savedFrom = null;
      await reload();
    } on ApiError catch (e) {
      if (mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return SubPage(
      title: 'Brief and reminders',
      children: [
        Text('Your morning and end-of-day brief, on Today and by email if you want, and reminders before hearings.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        ApiLoad<Map<String, dynamic>>(
          key: _load,
          load: (api) => api.get<Map<String, dynamic>>('/briefs/settings'),
          errorTitle: "Couldn't load your brief settings",
          builder: (context, s, reload) {
            _adopt(s);
            final zones = {_tz!, ..._zones}.toList();
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: _tz,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Time zone'),
                  items: [for (final z in zones) DropdownMenuItem(value: z, child: Text(z.replaceAll('_', ' ')))],
                  onChanged: _busy ? null : (v) => setState(() => _tz = v),
                ),
                const SizedBox(height: 16),
                SettingsGroup(
                  children: [
                    _SlotRow(title: 'Morning brief', body: 'Hearings, deadlines and what needs you in the next two days.', slot: _morning!, onChanged: (v) => setState(() => _morning = v)),
                    _SlotRow(title: 'End-of-day brief', body: 'What is on tomorrow and what is still waiting.', slot: _evening!, onChanged: (v) => setState(() => _evening = v)),
                    SwitchRow(
                      title: 'Deadline reminders',
                      subtitle: 'Email 3 days and 1 day before hearings and filing deadlines on your ${terms.matters}.',
                      value: _reminders!,
                      onChanged: (v) => setState(() => _reminders = v),
                    ),
                  ],
                ),
                ActionButton(label: 'Save', busy: _busy, onPressed: _dirty(s) ? () => _save(reload) : null),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _SlotRow extends StatelessWidget {
  const _SlotRow({required this.title, required this.body, required this.slot, required this.onChanged});

  final String title;
  final String body;
  final BriefSlot slot;
  final ValueChanged<BriefSlot> onChanged;

  Future<void> _pickTime(BuildContext context) async {
    final parts = slot.at.split(':');
    final initial = TimeOfDay(hour: int.tryParse(parts.first) ?? 7, minute: parts.length > 1 ? int.tryParse(parts[1]) ?? 30 : 30);
    final t = await showAdaptiveTime(context, initialTime: initial);
    if (t == null) return;
    onChanged(slot.copyWith(at: '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}'));
  }

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SwitchRow(title: title, subtitle: body, value: slot.enabled, onChanged: (v) => onChanged(slot.copyWith(enabled: v))),
        if (slot.enabled)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Align(
                  alignment: Alignment.centerLeft,
                  child: OutlinedButton.icon(
                    onPressed: () => _pickTime(context),
                    icon: const Icon(Icons.schedule_rounded, size: 18),
                    label: Text('At ${slot.at}', semanticsLabel: '$title time, ${slot.at}'),
                  ),
                ),
                const SizedBox(height: Space.x3),
                Semantics(
                  label: '$title days',
                  child: Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final (n, label) in _days)
                        FilterChip(
                          label: Text(label),
                          selected: slot.on(n),
                          showCheckmark: false,
                          materialTapTargetSize: MaterialTapTargetSize.padded,
                          selectedColor: scheme.primary.withValues(alpha: 0.14),
                          side: BorderSide(color: slot.on(n) ? scheme.primary.withValues(alpha: 0.4) : status.border),
                          onSelected: (_) => onChanged(slot.toggled(n)),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 4),
                CheckboxListTile(
                  value: slot.email,
                  onChanged: (v) => onChanged(slot.copyWith(email: v ?? false)),
                  title: const Text('Also email it'),
                  controlAffinity: ListTileControlAffinity.leading,
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  visualDensity: const VisualDensity(vertical: 0),
                  minTileHeight: kMinTouchTarget,
                ),
              ],
            ),
          ),
      ],
    );
  }
}
