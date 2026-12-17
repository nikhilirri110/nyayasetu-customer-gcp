import 'package:flutter/material.dart';

import '../../../app/theme/tokens.dart';
import '../../../ui/sheet.dart';
import 'native_ui.dart';

export 'native_ui.dart' show NativeUi;

// ---------------------------------------------------------------------------
// One call per pattern. On iOS each is presented by UIKit (NativeUi.swift),
// so it looks and behaves like the system's own (Liquid Glass on iOS 26 and
// later, VoiceOver, Dynamic Type, Reduce Transparency for free). On Android,
// in tests, and if the channel fails, each falls back to exactly the Flutter
// widget the app showed before. Copy always comes from Dart.
// ---------------------------------------------------------------------------

List<Map<String, Object?>> _items(List<SheetAction> actions) => [
  for (final a in actions)
    {
      'id': a.id,
      'title': a.label,
      'symbol': a.symbol,
      'subtitle': a.subtitle,
      'destructive': a.destructive,
      'checked': a.checked,
    },
];

/// A pull-down menu of [actions] from the element [anchor] belongs to (or
/// from [at], a rect in global coordinates, for a long-press point).
/// Completes with the picked [SheetAction.id], or null if dismissed.
///
/// iOS: a native UIMenu that grows out of the tapped element. Elsewhere:
/// [fallback] when given (the call site's own sheet, unchanged), else
/// [AppSheet.actions], as before.
Future<String?> showAdaptiveMenu(
  BuildContext anchor, {
  required List<SheetAction> actions,
  String? title,
  Rect? at,
  bool useRootNavigator = true,
  Future<String?> Function()? fallback,
}) async {
  if (NativeUi.useNative(anchor)) {
    final (ok, value) = await NativeUi.invoke('menu', {
      'rect': NativeUi.rectArgs(NativeUi.anchorRect(anchor, at)),
      'title': title,
      'items': _items(actions),
      'tint': NativeUi.tint,
    });
    if (ok) return value as String?;
    if (!anchor.mounted) return null;
  }
  if (fallback != null) return fallback();
  return AppSheet.actions(anchor, actions: actions, title: title, useRootNavigator: useRootNavigator);
}

/// A decision between a few [actions] (with Cancel), from the element
/// [anchor] belongs to. Completes with the picked id, or null on Cancel.
///
/// iOS: a native action sheet anchored to the element (on iOS 26 it grows out
/// of it; on iPad it is a popover there). Elsewhere: [AppSheet.actions].
Future<String?> showAdaptiveActionSheet(
  BuildContext anchor, {
  required List<SheetAction> actions,
  String? title,
  String? message,
  String cancelLabel = 'Cancel',
  Rect? at,
  bool useRootNavigator = true,
}) async {
  if (NativeUi.useNative(anchor)) {
    final (ok, value) = await NativeUi.invoke('actionSheet', {
      'rect': NativeUi.rectArgs(NativeUi.anchorRect(anchor, at)),
      'title': title,
      'message': message,
      'items': _items(actions),
      'cancelLabel': cancelLabel,
      'tint': NativeUi.tint,
    });
    if (ok) return value as String?;
    if (!anchor.mounted) return null;
  }
  return AppSheet.actions(anchor, actions: actions, title: title, useRootNavigator: useRootNavigator);
}

/// Asks a yes/no question. True only on [confirmLabel].
///
/// iOS: a native alert; [destructive] shows the confirm button in red,
/// otherwise it is the bold default. Elsewhere: [fallback] when given (the
/// call site's own dialog, unchanged), else a Material [AlertDialog] with
/// Cancel and a filled confirm button.
Future<bool> showAdaptiveConfirm(
  BuildContext context, {
  required String title,
  String? body,
  required String confirmLabel,
  String cancelLabel = 'Cancel',
  bool destructive = false,
  Future<bool?> Function()? fallback,
}) async {
  if (NativeUi.useNative(context)) {
    final (ok, value) = await NativeUi.invoke('alert', {
      'title': title,
      'message': body,
      'confirmLabel': confirmLabel,
      'cancelLabel': cancelLabel,
      'destructive': destructive,
      'tint': NativeUi.tint,
    });
    if (ok) return value == true;
    if (!context.mounted) return false;
  }
  if (fallback != null) return await fallback() ?? false;
  final status = StatusColors.of(context);
  final yes = await showDialog<bool>(
    context: context,
    builder: (dialog) => AlertDialog(
      title: Text(title),
      content: body == null ? null : Text(body),
      actions: [
        TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: Text(cancelLabel)),
        FilledButton(
          style: destructive ? FilledButton.styleFrom(backgroundColor: status.blocked) : null,
          onPressed: () => Navigator.of(dialog).pop(true),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return yes == true;
}

Map<String, int> _day(DateTime d) => {'year': d.year, 'month': d.month, 'day': d.day, 'hour': d.hour, 'minute': d.minute};

DateTime? _fromNative(Object? value, {required bool withTime}) {
  if (value is! Map) return null;
  int n(String k) => (value[k] as num?)?.toInt() ?? 0;
  return withTime ? DateTime(n('year'), n('month'), n('day'), n('hour'), n('minute')) : DateTime(n('year'), n('month'), n('day'));
}

/// Picks a day between [firstDate] and [lastDate]. Completes with the day at
/// local midnight (as Material's picker does), or null if dismissed. Build a
/// `CalendarDay` from its year, month and day for date-only values.
///
/// iOS: a native inline calendar in a sheet sized to it (a popover on iPad,
/// from [anchor]'s rect). Elsewhere: [showDatePicker], as before.
///
/// [helpText] is the title of either picker; [useRootNavigator] is Material's.
Future<DateTime?> showAdaptiveDate(
  BuildContext anchor, {
  required DateTime initialDate,
  required DateTime firstDate,
  required DateTime lastDate,
  String? helpText,
  bool useRootNavigator = true,
  Rect? at,
}) async {
  if (NativeUi.useNative(anchor)) {
    final (ok, value) = await NativeUi.invoke('datePicker', {
      'mode': 'date',
      'rect': NativeUi.rectArgs(NativeUi.anchorRect(anchor, at)),
      'initial': _day(initialDate),
      'min': _day(DateTime(firstDate.year, firstDate.month, firstDate.day)),
      'max': _day(DateTime(lastDate.year, lastDate.month, lastDate.day, 23, 59)),
      'title': helpText,
      'doneLabel': 'Done',
      'cancelLabel': 'Cancel',
      'tint': NativeUi.tint,
    });
    if (ok) return _fromNative(value, withTime: false);
    if (!anchor.mounted) return null;
  }
  return showDatePicker(context: anchor, initialDate: initialDate, firstDate: firstDate, lastDate: lastDate, helpText: helpText, useRootNavigator: useRootNavigator);
}

/// Picks a time of day. Completes with null if dismissed.
///
/// iOS: native time wheels in a small sheet. Elsewhere: [showTimePicker].
Future<TimeOfDay?> showAdaptiveTime(
  BuildContext anchor, {
  required TimeOfDay initialTime,
  String? helpText,
  Rect? at,
}) async {
  if (NativeUi.useNative(anchor)) {
    final now = DateTime.now();
    final (ok, value) = await NativeUi.invoke('datePicker', {
      'mode': 'time',
      'rect': NativeUi.rectArgs(NativeUi.anchorRect(anchor, at)),
      'initial': _day(DateTime(now.year, now.month, now.day, initialTime.hour, initialTime.minute)),
      'title': helpText,
      'doneLabel': 'Done',
      'cancelLabel': 'Cancel',
      'tint': NativeUi.tint,
    });
    if (ok) {
      final d = _fromNative(value, withTime: true);
      return d == null ? null : TimeOfDay(hour: d.hour, minute: d.minute);
    }
    if (!anchor.mounted) return null;
  }
  return showTimePicker(context: anchor, initialTime: initialTime, helpText: helpText);
}

/// Picks a day and a time in one go. Completes with null if dismissed.
///
/// iOS: one native calendar with a time row. Elsewhere: [fallback], the call
/// site's own date-then-time flow, unchanged.
Future<DateTime?> showAdaptiveDateTime(
  BuildContext anchor, {
  required DateTime initial,
  required DateTime firstDate,
  required DateTime lastDate,
  required Future<DateTime?> Function() fallback,
  String? title,
  Rect? at,
}) async {
  if (NativeUi.useNative(anchor)) {
    final (ok, value) = await NativeUi.invoke('datePicker', {
      'mode': 'dateAndTime',
      'rect': NativeUi.rectArgs(NativeUi.anchorRect(anchor, at)),
      'initial': _day(initial),
      'min': _day(DateTime(firstDate.year, firstDate.month, firstDate.day)),
      'max': _day(DateTime(lastDate.year, lastDate.month, lastDate.day, 23, 59)),
      'title': title,
      'doneLabel': 'Done',
      'cancelLabel': 'Cancel',
      'tint': NativeUi.tint,
    });
    if (ok) return _fromNative(value, withTime: true);
    if (!anchor.mounted) return null;
  }
  return fallback();
}
