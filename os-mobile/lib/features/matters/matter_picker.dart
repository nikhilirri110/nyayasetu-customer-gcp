import 'package:flutter/material.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import 'matter_ui.dart' show matterRef;

/// "Choose a matter": a searchable list of [matters] in a sheet over the
/// current one. Completes with the id picked, or null when dismissed. With
/// [allLabel], a first row of that name stands for every matter and completes
/// with an empty id.
Future<String?> pickMatter(BuildContext context, {required List<Matter> matters, String? selected, String? title, String? allLabel}) {
  return showModalBottomSheet<String>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) => _MatterList(matters: matters, selected: selected, title: title ?? 'Choose a ${terms.matter}', allLabel: allLabel),
  );
}

/// A field that shows the chosen matter and opens [pickMatter] when tapped.
class MatterField extends StatelessWidget {
  // `label` stays the public name; the field is private so [label] can fall back to the site's word.
  // ignore: prefer_initializing_formals
  const MatterField({super.key, required this.matters, required this.value, required this.onChanged, String? label, this.enabled = true}) : _label = label;

  final List<Matter> matters;

  /// The chosen matter's id; empty for none.
  final String value;
  final ValueChanged<String> onChanged;
  final String? _label;

  /// Above the field: "Matter" (or "Case") unless the caller names it.
  String get label => _label ?? terms.Matter;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    Matter? chosen;
    for (final m in matters) {
      if (m.id == value) chosen = m;
    }
    return Semantics(
      button: true,
      label: chosen == null ? '$label, none chosen' : '$label, ${chosen.name}',
      excludeSemantics: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: !enabled
            ? null
            : () async {
                final picked = await pickMatter(context, matters: matters, selected: value);
                if (picked != null) onChanged(picked);
              },
        child: InputDecorator(
          // The label always sits above, so it never runs into "Choose a matter".
          isEmpty: false,
          decoration: InputDecoration(labelText: label, enabled: enabled, suffixIcon: const Icon(Icons.expand_more_rounded)),
          child: chosen == null
              ? Text('Choose a ${terms.matter}', style: text.body.copyWith(color: status.mutedFg))
              : Text(
                  chosen.number.isEmpty ? chosen.name : '${chosen.name} (${chosen.number})',
                  style: text.body,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
        ),
      ),
    );
  }
}

class _MatterList extends StatefulWidget {
  const _MatterList({required this.matters, required this.selected, required this.title, this.allLabel});

  final List<Matter> matters;
  final String? selected;
  final String title;
  final String? allLabel;

  @override
  State<_MatterList> createState() => _MatterListState();
}

class _MatterListState extends State<_MatterList> {
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final media = MediaQuery.of(context);
    final q = _search.text.trim().toLowerCase();
    final shown = <Matter?>[
      if (widget.allLabel != null && q.isEmpty) null,
      for (final m in widget.matters)
        if (q.isEmpty || '${m.name} ${m.number}'.toLowerCase().contains(q)) m,
    ];
    return SizedBox(
      height: media.size.height * 0.75,
      child: Padding(
        padding: EdgeInsets.only(bottom: media.viewInsets.bottom),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Semantics(header: true, child: Text(widget.title, style: text.title)),
            ),
            if (widget.matters.length > 6)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: TextField(
                  controller: _search,
                  onChanged: (_) => setState(() {}),
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(hintText: 'Search ${terms.matters}', prefixIcon: const Icon(Icons.search_rounded, size: 20)),
                ),
              ),
            Expanded(
              child: shown.isEmpty
                  ? Center(child: Text(widget.matters.isEmpty ? 'No open ${terms.matters}' : 'No ${terms.matters} match', style: text.meta))
                  : ListView.builder(
                      itemCount: shown.length,
                      itemBuilder: (_, i) {
                        final m = shown[i];
                        final on = m == null ? (widget.selected ?? '').isEmpty : m.id == widget.selected;
                        return Semantics(
                          button: true,
                          selected: on,
                          child: InkWell(
                            onTap: () => Navigator.of(context).pop(m?.id ?? ''),
                            child: Container(
                              constraints: const BoxConstraints(minHeight: kMinTouchTarget + 8),
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
                              child: Row(
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Text(m?.name ?? widget.allLabel!, style: text.title.copyWith(fontSize: 16), maxLines: 2, overflow: TextOverflow.ellipsis),
                                        if (m != null && m.number.isNotEmpty) Text(matterRef(m.number), style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
                                      ],
                                    ),
                                  ),
                                  if (on) Icon(Icons.check_rounded, size: 18, color: Theme.of(context).colorScheme.primary),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
