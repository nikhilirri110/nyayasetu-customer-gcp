import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/sheet.dart';
import 'intake_fields.dart';

/// One field of the form: its label (with * when required), the control, and
/// under it the error, or Lisa's note on where the value came from, or a hint.
class FieldBlock extends StatelessWidget {
  const FieldBlock({super.key, required this.label, required this.child, this.required = false, this.error, this.hint, this.mark});

  final String label;
  final Widget child;
  final bool required;
  final String? error;
  final String? hint;

  /// Lisa filled this field: the words it came from show under it.
  final AppliedField? mark;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 22),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            label: required ? '$label, required' : label,
            excludeSemantics: true,
            child: Text.rich(
              TextSpan(
                text: label,
                children: [if (required) TextSpan(text: ' *', style: text.meta)],
              ),
              style: text.body.copyWith(fontSize: 14).weight(500),
            ),
          ),
          const SizedBox(height: 8),
          child,
          if (mark != null) FromIntakeNote(mark: mark!),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Semantics(
                liveRegion: true,
                child: Text(error!, style: text.meta.copyWith(color: status.blocked)),
              ),
            )
          else if (hint != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(hint!, style: text.meta.copyWith(fontSize: 12.5)),
            ),
        ],
      ),
    );
  }
}

/// "From intake" with the words a value was taken from and where they were
/// said. A value Lisa was unsure of reads "From intake, check".
class FromIntakeNote extends StatelessWidget {
  const FromIntakeNote({super.key, required this.mark});

  final AppliedField mark;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final low = mark.confidence == Confidence.low;
    final color = low ? status.judgment : scheme.primary;
    final quote = mark.quote.trim();
    final source = mark.source.trim();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Container(
        key: ValueKey('intake-quote-${mark.field.wire}'),
        padding: const EdgeInsets.fromLTRB(10, 7, 10, 8),
        decoration: BoxDecoration(
          color: (low ? status.judgmentSoft : scheme.primary.withValues(alpha: 0.06)),
          borderRadius: BorderRadius.circular(8),
          border: Border(left: BorderSide(color: color.withValues(alpha: 0.6), width: 2)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // With no words to point to, the value is Lisa's reading, not a quote.
            Text(
              quote.isEmpty ? (low ? 'Suggested by Lisa, check' : 'Suggested by Lisa') : (low ? 'From intake, check' : 'From intake'),
              style: text.meta.copyWith(fontSize: 12, color: color).weight(500),
            ),
            if (quote.isNotEmpty) ...[
              const SizedBox(height: 2),
              Text('“$quote”', style: text.meta.copyWith(fontSize: 13, color: Theme.of(context).colorScheme.onSurface)),
            ],
            if (source.isNotEmpty && quote.isNotEmpty) ...[const SizedBox(height: 2), Text(source, style: text.meta.copyWith(fontSize: 12))],
          ],
        ),
      ),
    );
  }
}

InputDecoration fieldDecoration(BuildContext context, {String? hint, bool invalid = false, Widget? suffix}) {
  final status = StatusColors.of(context);
  final scheme = Theme.of(context).colorScheme;
  OutlineInputBorder border(Color c) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(10),
    borderSide: BorderSide(color: c),
  );
  return InputDecoration(
    isDense: true,
    hintText: hint,
    filled: true,
    fillColor: scheme.surfaceContainerLowest,
    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
    border: border(status.border),
    enabledBorder: border(invalid ? status.blocked.withValues(alpha: 0.6) : status.border),
    focusedBorder: border(scheme.primary.withValues(alpha: 0.6)),
    suffixIcon: suffix,
  );
}

/// A text field that follows [value] when it changes from outside (Lisa or
/// voice filled it) without losing what the lawyer is typing.
class SyncedTextField extends StatefulWidget {
  const SyncedTextField({
    super.key,
    required this.value,
    required this.onChanged,
    this.hint,
    this.invalid = false,
    this.mono = false,
    this.large = false,
    this.minLines = 1,
    this.maxLines = 1,
    this.keyboardType,
    this.capitalization = TextCapitalization.sentences,
    this.maxLength,
    this.enabled = true,
    this.semanticLabel,
  });

  final String value;
  final ValueChanged<String> onChanged;
  final String? hint;
  final bool invalid;
  final bool mono;
  final bool large;
  final int minLines;
  final int maxLines;
  final TextInputType? keyboardType;
  final TextCapitalization capitalization;
  final int? maxLength;
  final bool enabled;
  final String? semanticLabel;

  @override
  State<SyncedTextField> createState() => _SyncedTextFieldState();
}

class _SyncedTextFieldState extends State<SyncedTextField> {
  late final _controller = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(SyncedTextField old) {
    super.didUpdateWidget(old);
    if (widget.value != _controller.text) {
      _controller.value = TextEditingValue(
        text: widget.value,
        selection: TextSelection.collapsed(offset: widget.value.length),
      );
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final base = widget.mono ? text.mono.copyWith(fontSize: 15) : text.body;
    final field = TextField(
      controller: _controller,
      enabled: widget.enabled,
      onChanged: widget.onChanged,
      minLines: widget.minLines,
      maxLines: widget.maxLines,
      keyboardType: widget.keyboardType ?? (widget.maxLines > 1 ? TextInputType.multiline : TextInputType.text),
      textCapitalization: widget.capitalization,
      inputFormatters: [if (widget.maxLength != null) LengthLimitingTextInputFormatter(widget.maxLength)],
      style: widget.large ? base.copyWith(fontSize: 17).weight(500) : base,
      decoration: fieldDecoration(context, hint: widget.hint, invalid: widget.invalid),
    );
    return widget.semanticLabel == null ? field : Semantics(label: widget.semanticLabel, child: field);
  }
}

/// A value picked from a list: shows the current choice and opens a sheet of
/// options (with a search box when there are many).
class ChoiceField<T> extends StatelessWidget {
  const ChoiceField({
    super.key,
    required this.title,
    required this.options,
    required this.labelOf,
    required this.value,
    required this.onChanged,
    this.placeholder = 'Choose',
    this.subtitleOf,
    this.invalid = false,
    this.enabled = true,
    this.loading = false,
  });

  final String title;
  final List<T> options;
  final String Function(T) labelOf;
  final String Function(T)? subtitleOf;
  final T? value;
  final ValueChanged<T> onChanged;
  final String placeholder;
  final bool invalid;
  final bool enabled;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final shown = value == null ? null : labelOf(value as T);
    final empty = shown == null || shown.isEmpty;
    return Semantics(
      button: true,
      label: '$title: ${empty ? (loading ? 'loading' : placeholder) : shown}',
      excludeSemantics: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: !enabled || loading ? null : () => _open(context),
        child: Container(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget + 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: scheme.surfaceContainerLowest,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: invalid ? status.blocked.withValues(alpha: 0.6) : status.border),
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  empty ? (loading ? 'Loading…' : placeholder) : shown,
                  style: empty ? text.body.copyWith(color: status.mutedFg) : text.body,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Icon(Icons.expand_more_rounded, size: 20, color: status.mutedFg),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _open(BuildContext context) async {
    final picked = await AppSheet.show<_Picked<T>>(
      context,
      useRootNavigator: true,
      title: title,
      child: _ChoiceList<T>(options: options, labelOf: labelOf, subtitleOf: subtitleOf, value: value),
    );
    if (picked != null) onChanged(picked.value);
  }
}

class _Picked<T> {
  const _Picked(this.value);
  final T value;
}

class _ChoiceList<T> extends StatefulWidget {
  const _ChoiceList({required this.options, required this.labelOf, required this.value, this.subtitleOf});

  final List<T> options;
  final String Function(T) labelOf;
  final String Function(T)? subtitleOf;
  final T? value;

  @override
  State<_ChoiceList<T>> createState() => _ChoiceListState<T>();
}

class _ChoiceListState<T> extends State<_ChoiceList<T>> {
  var _query = '';

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final q = _query.trim().toLowerCase();
    final shown = q.isEmpty ? widget.options : widget.options.where((o) => widget.labelOf(o).toLowerCase().contains(q)).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.options.length > 8)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: TextField(
              autofocus: false,
              onChanged: (v) => setState(() => _query = v),
              decoration: fieldDecoration(context, hint: 'Search').copyWith(prefixIcon: const Icon(Icons.search_rounded, size: 20)),
            ),
          ),
        if (shown.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 16),
            child: Text('Nothing matches.', style: text.meta),
          ),
        for (final o in shown)
          InkWell(
            onTap: () => Navigator.of(context).pop(_Picked<T>(o)),
            child: Container(
              constraints: const BoxConstraints(minHeight: kMinTouchTarget),
              padding: const EdgeInsets.symmetric(vertical: 10),
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: status.border)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(widget.labelOf(o), style: text.body.weight(o == widget.value ? 500 : 400)),
                        if (widget.subtitleOf != null && widget.subtitleOf!(o).isNotEmpty) Text(widget.subtitleOf!(o), style: text.meta),
                      ],
                    ),
                  ),
                  if (o == widget.value) Icon(Icons.check_rounded, size: 18, color: scheme.primary),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// Two to four mutually exclusive choices side by side, in the web's segmented style.
class ChoiceSegments<T> extends StatelessWidget {
  const ChoiceSegments({
    super.key,
    required this.options,
    required this.value,
    required this.onChanged,
    required this.labelOf,
    this.enabled = true,
    this.isAllowed,
  });

  final List<T> options;
  final T value;
  final ValueChanged<T> onChanged;
  final String Function(T) labelOf;
  final bool enabled;

  /// Options it is not allowed to take are shown greyed out.
  final bool Function(T)? isAllowed;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(color: scheme.onSurface.withValues(alpha: 0.05), borderRadius: BorderRadius.circular(10)),
      child: Row(
        children: [
          for (final o in options)
            Expanded(
              child: Builder(
                builder: (context) {
                  final selected = o == value;
                  final allowed = enabled && (isAllowed?.call(o) ?? true);
                  return Semantics(
                    inMutuallyExclusiveGroup: true,
                    checked: selected,
                    enabled: allowed,
                    button: true,
                    label: labelOf(o),
                    excludeSemantics: true,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: allowed && !selected ? () => onChanged(o) : null,
                      child: Container(
                        constraints: const BoxConstraints(minHeight: kMinTouchTarget - 4),
                        alignment: Alignment.center,
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                        margin: const EdgeInsets.all(1),
                        decoration: BoxDecoration(
                          color: selected ? scheme.surfaceContainerLowest : Colors.transparent,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: selected ? status.border : Colors.transparent),
                        ),
                        child: Text(
                          labelOf(o),
                          textAlign: TextAlign.center,
                          style: text.meta
                              .copyWith(fontSize: 13, color: !allowed ? status.mutedFg.withValues(alpha: 0.5) : (selected ? scheme.onSurface : status.mutedFg))
                              .weight(selected ? 500 : 400),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

/// A short muted note with an icon (the web's `Note`).
class FormNote extends StatelessWidget {
  const FormNote({super.key, required this.icon, required this.text, this.tone});

  final IconData icon;
  final String text;

  /// Null for the quiet default; a colour for a warning.
  final Color? tone;

  @override
  Widget build(BuildContext context) {
    final t = AppText.of(context);
    final status = StatusColors.of(context);
    final color = tone ?? status.mutedFg;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tone == null ? status.muted.withValues(alpha: 0.5) : tone!.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(icon, size: 16, color: color),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(text, style: t.meta.copyWith(fontSize: 13, color: tone ?? status.mutedFg)),
          ),
        ],
      ),
    );
  }
}

/// The page's own heading: the serif title and a line under it.
class StepHeading extends StatelessWidget {
  const StepHeading({super.key, required this.title, required this.lede});

  final String title;
  final String lede;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 22),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Semantics(header: true, child: Text(title, style: text.title.copyWith(fontSize: 24))),
          const SizedBox(height: 6),
          Text(lede, style: text.meta.copyWith(fontSize: 14)),
        ],
      ),
    );
  }
}
