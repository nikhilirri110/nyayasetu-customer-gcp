import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import '../matters/matter_picker.dart';
import 'calendar_data.dart';

/// "Add a hearing or date": on one of the lawyer's matters, confirmed from the
/// start because a lawyer entered it. It goes on the matter, the calendar and
/// the reminders.
abstract final class AddDateSheet {
  static Future<bool?> show(BuildContext context, {required List<Matter> matters, String matter = '', required CalendarDay day}) {
    return AppSheet.show<bool>(
      context,
      useRootNavigator: true,
      title: 'Add a hearing or date',
      child: AddDateForm(matters: matters, matter: matter, day: day),
    );
  }
}

enum DateKind {
  hearing('hearing', 'Hearing'),
  filing('filing', 'Filing deadline'),
  other('other', 'Other date');

  const DateKind(this.wire, this.label);

  final String wire;
  final String label;
}

class AddDateForm extends ConsumerStatefulWidget {
  const AddDateForm({super.key, required this.matters, required this.matter, required this.day});

  final List<Matter> matters;
  final String matter;
  final CalendarDay day;

  @override
  ConsumerState<AddDateForm> createState() => _AddDateFormState();
}

class _AddDateFormState extends ConsumerState<AddDateForm> {
  late String _matter = widget.matter;
  var _kind = DateKind.hearing;
  late CalendarDay _day = widget.day;
  var _time = const TimeOfDay(hour: 10, minute: 30);
  final _court = TextEditingController();
  final _title = TextEditingController();
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _court.dispose();
    _title.dispose();
    super.dispose();
  }

  bool get _tooShort => _title.text.trim().length == 1;

  Future<void> _pickDay() async {
    final picked = await showAdaptiveDate(
      context,
      initialDate: _day.toLocal(),
      firstDate: DateTime(_day.year - 2),
      lastDate: DateTime(_day.year + 5),
    );
    if (picked != null) setState(() => _day = CalendarDay(picked.year, picked.month, picked.day));
  }

  Future<void> _pickTime() async {
    final picked = await showAdaptiveTime(context, initialTime: _time);
    if (picked != null) setState(() => _time = picked);
  }

  Future<void> _submit() async {
    if (_busy || _matter.isEmpty || _tooShort) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final hearing = _kind == DateKind.hearing;
    final title = _title.text.trim();
    try {
      await ref.read(calendarActionsProvider).addDate(
        matter: _matter,
        kind: _kind.wire,
        title: title.isNotEmpty ? title : (hearing ? 'Hearing' : 'Deadline'),
        due: deadlineDue(_day, time: hearing ? _time : null),
        allDay: !hearing,
        court: hearing ? _court.text.trim() : '',
      );
      if (!mounted) return;
      HapticFeedback.lightImpact();
      AppToast.show(context, hearing ? 'Hearing added' : 'Date added', tone: ToastTone.success);
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e is ApiError ? e.message : 'Not added. Try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final hearing = _kind == DateKind.hearing;
    Widget pickerTile({required String label, required String value, required VoidCallback onTap, required IconData icon}) => Semantics(
      button: true,
      label: '$label, $value',
      excludeSemantics: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: _busy ? null : onTap,
        child: InputDecorator(
          decoration: InputDecoration(labelText: label, suffixIcon: Icon(icon, size: 20)),
          child: Text(value, style: text.body),
        ),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('It goes on the ${terms.matter}, the calendar and the reminders.', style: text.meta.copyWith(fontSize: 14)),
        const SizedBox(height: 14),
        MatterField(matters: widget.matters, value: _matter, enabled: !_busy, onChanged: (v) => setState(() => _matter = v)),
        const SizedBox(height: Space.stack),
        Wrap(
          spacing: 8,
          runSpacing: 4,
          children: [
            for (final k in DateKind.values)
              ChoiceChip(
                label: Text(k.label),
                selected: _kind == k,
                onSelected: _busy ? null : (_) => setState(() => _kind = k),
              ),
          ],
        ),
        const SizedBox(height: Space.stack),
        pickerTile(label: 'Date', value: calendarDayLabel(_day), onTap: _pickDay, icon: Icons.event_outlined),
        if (hearing) ...[
          const SizedBox(height: Space.stack),
          pickerTile(label: 'Time', value: _time.format(context), onTap: _pickTime, icon: Icons.schedule_rounded),
          const SizedBox(height: Space.stack),
          TextField(
            controller: _court,
            enabled: !_busy,
            textCapitalization: TextCapitalization.words,
            decoration: const InputDecoration(labelText: 'Court', hintText: 'Court, hall or bench'),
          ),
        ],
        const SizedBox(height: Space.stack),
        TextField(
          controller: _title,
          enabled: !_busy,
          textCapitalization: TextCapitalization.sentences,
          inputFormatters: [LengthLimitingTextInputFormatter(500)],
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            labelText: 'What',
            hintText: hearing ? 'For example, final arguments' : 'For example, file the rejoinder',
            // One character is too short to name a date; say so rather than replace it quietly.
            errorText: _tooShort ? 'Use at least 2 characters, or leave it empty for "${hearing ? 'Hearing' : 'Deadline'}".' : null,
            errorMaxLines: 2,
          ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Semantics(liveRegion: true, child: Text(_error!, style: text.meta.copyWith(color: status.blocked, fontSize: 14))),
          ),
        const SizedBox(height: 14),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            onPressed: _busy || _matter.isEmpty || _tooShort ? null : _submit,
            child: _busy ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary)) : const Text('Add'),
          ),
        ),
      ],
    );
  }
}
