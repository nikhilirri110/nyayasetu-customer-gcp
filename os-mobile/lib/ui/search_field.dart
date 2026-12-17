import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';

/// The system search field look: a filled rounded field with the magnifying
/// glass, a clear button while there is text, and no outline.
class AppSearchField extends StatelessWidget {
  const AppSearchField({super.key, required this.controller, required this.hint, this.onChanged, this.focusNode});

  final TextEditingController controller;
  final String hint;
  final ValueChanged<String>? onChanged;
  final FocusNode? focusNode;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final text = AppText.of(context);
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    return ValueListenableBuilder<TextEditingValue>(
      valueListenable: controller,
      builder: (context, value, _) => TextField(
        controller: controller,
        focusNode: focusNode,
        onChanged: onChanged,
        textInputAction: TextInputAction.search,
        style: text.body,
        decoration: InputDecoration(
          hintText: hint,
          isDense: true,
          filled: true,
          fillColor: scheme.brightness == Brightness.dark ? scheme.surfaceContainerHighest : status.muted,
          contentPadding: const EdgeInsets.symmetric(vertical: 12),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(ios ? 12 : 28), borderSide: BorderSide.none),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(ios ? 12 : 28), borderSide: BorderSide.none),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(ios ? 12 : 28), borderSide: BorderSide.none),
          prefixIcon: Icon(Icons.search_rounded, size: 20, color: status.mutedFg),
          prefixIconConstraints: const BoxConstraints(minWidth: 40, minHeight: 40),
          suffixIcon: value.text.isEmpty
              ? null
              : IconButton(
                  tooltip: 'Clear search',
                  icon: Icon(Icons.cancel_rounded, size: 18, color: status.mutedFg),
                  onPressed: () {
                    controller.clear();
                    onChanged?.call('');
                  },
                ),
        ),
      ),
    );
  }
}
