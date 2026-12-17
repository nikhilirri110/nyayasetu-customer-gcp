import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/empty_state.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../journey/journey_logic.dart' show dayMonthYear;
import '../matter_tabs/tab_kit.dart' show TabPanel, compactButton, failureText;
import '../matters/matter_picker.dart';
import '../matters/shell_matters.dart';
import '../today/today_common.dart';
import 'causelist_data.dart' show hallAndItem;

/// Cause-list items where the advocate's name may be printed (a fuzzy match),
/// newest list first. PocketBase filters the JSON text; the exact check is ours.
LiveQuery causelistSuggestionsQuery(String userId) => LiveQuery(
  'causelist_items',
  filter: 'suggest ~ "${userId.replaceAll(RegExp(r'[^A-Za-z0-9]'), '')}"',
  sort: '-date',
  perPage: 100,
);

/// The items still waiting for "Is this you?" from the signed-in advocate:
/// each once (the answer is kept on the item), never a printed name they
/// already said is not them.
final causelistSuggestionsProvider = Provider<List<(CauselistItem, CauselistSuggestion)>>((ref) {
  final fresh = ref.watch(freshMeProvider);
  final me = fresh?.id ?? '';
  if (me.isEmpty || !ref.watch(indiaSiteProvider)) return const [];
  final v = ref.watch(liveListProvider(causelistSuggestionsQuery(me)));
  final rejected = {for (final r in fresh?.causelistRejected ?? const <String>[]) r.trim().toLowerCase()};
  return [
    for (final r in v.value ?? const [])
      if (CauselistItem.fromRecord(r) case final item)
        if (item.pendingFor(me) case final s?)
          if (!rejected.contains(s.printed.trim().toLowerCase())) (item, s),
  ];
});

/// `POST /api/os/causelist/confirm`.
Future<Map<String, dynamic>> confirmCauselist(OsApi api, {required String item, required String answer, String? matter}) async {
  final r = await api.post<Map<String, dynamic>?>('/causelist/confirm', {'item': item, 'answer': answer, 'matter': ?matter});
  return r ?? const {};
}

/// `/matters/new` prefilled for "This is my case" from the server's `prefill`
/// (`{name, court_code, case_numbers, ...}`), else the entry's own fields.
String newMatterFromCauselist(Object? prefill, CauselistItem item) {
  final p = prefill is Map ? prefill : const {};
  final numbers = p['case_numbers'];
  final number = numbers is List && numbers.isNotEmpty ? '${numbers.first}' : item.caseNumber;
  final court = '${p['court_code'] ?? ''}'.isNotEmpty ? '${p['court_code']}' : item.court.wire;
  final name = '${p['name'] ?? ''}'.isNotEmpty ? '${p['name']}' : item.parties;
  return Uri(path: AppRoutes.newMatter, queryParameters: {
    if (number.isNotEmpty) 'case_numbers': number,
    if (court.isNotEmpty) 'court': court,
    if (name.isNotEmpty) 'name': name.length > 160 ? name.substring(0, 160) : name,
  }).toString();
}

/// Today's card: "3 cause-list entries may be yours".
class CauselistConfirmCard extends ConsumerWidget {
  const CauselistConfirmCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final n = ref.watch(causelistSuggestionsProvider).length;
    if (n == 0) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: TodayCard(
        children: [
          TodayRowTap(
            key: const Key('causelist-confirm-card'),
            onTap: () => context.push(AppRoutes.causelistConfirm),
            child: Row(
              children: [
                Icon(Icons.person_search_outlined, color: status.judgment),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(n == 1 ? '1 cause-list entry may be yours' : '$n cause-list entries may be yours', style: text.body.weight(600)),
                      Text('Tell Lisa which are you. She remembers.', style: text.meta),
                    ],
                  ),
                ),
                const SizedBox(width: Space.x3),
                const Disclosure(),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// "Is this you?" for every cause-list entry Lisa matched by a guess at the
/// advocate's name (spec section 4). Yes saves that exact printed name, so
/// later lists match it for certain; No saves it as "not me" and it is never
/// asked again. A match to a case number on no matter offers "This is my case"
/// or "Add to a matter".
class CauselistConfirmScreen extends ConsumerStatefulWidget {
  const CauselistConfirmScreen({super.key});

  @override
  ConsumerState<CauselistConfirmScreen> createState() => _CauselistConfirmScreenState();
}

class _CauselistConfirmScreenState extends ConsumerState<CauselistConfirmScreen> {
  final _busy = <String>{};

  /// Items answered here: they leave the list at once, before the server's copy catches up.
  final _answered = <String, String>{};

  Future<void> _answer(CauselistItem item, String answer, {String? matter}) async {
    if (_busy.contains(item.id)) return;
    setState(() => _busy.add(item.id));
    try {
      final r = await confirmCauselist(ref.read(osApiProvider), item: item.id, answer: answer, matter: matter);
      if (!mounted) return;
      setState(() => _answered[item.id] = answer);
      final linked = '${r['matter'] ?? ''}';
      switch (answer) {
        case 'me':
          AppToast.show(context, item.matter.isNotEmpty ? 'Saved. Linked to the ${terms.matter}.' : 'Saved. Lisa will match this name for certain.', tone: ToastTone.success);
        case 'not_me':
          AppToast.show(context, 'Noted. Lisa will not ask about this name again.', tone: ToastTone.success);
        case 'my_case':
          if (linked.isNotEmpty) {
            context.push(AppRoutes.matter(linked, tab: 'court'));
          } else {
            // The server's prefill: the new matter starts with the case number, court and parties.
            context.push(newMatterFromCauselist(r['prefill'], item));
          }
        case 'add_to':
          AppToast.show(context, 'Case number added to the ${terms.matter}.', tone: ToastTone.success);
      }
    } on ApiError catch (e) {
      if (mounted) AppToast.show(context, e.isNotFound ? 'This is not on your site yet. Try again later.' : failureText(e), tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy.remove(item.id));
    }
  }

  Future<void> _addTo(CauselistItem item) async {
    final matters = ref.read(shellMattersProvider).live;
    final id = await pickMatter(context, matters: matters, title: 'Add to which ${terms.matter}?');
    if (id == null || id.isEmpty || !mounted) return;
    await _answer(item, 'add_to', matter: id);
  }

  @override
  Widget build(BuildContext context) {
    final all = ref.watch(causelistSuggestionsProvider);
    final shown = [for (final p in all) if (!_answered.containsKey(p.$1.id)) p];
    // Answered "me" for a case on no matter: the next question stays.
    final open = [
      for (final p in all)
        if (_answered[p.$1.id] == 'me' && p.$1.matter.isEmpty && p.$1.caseNumber.isNotEmpty) p,
    ];
    final bottom = MediaQuery.paddingOf(context).bottom;
    return DetailScreen(
      title: 'Is this you?',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: shown.isEmpty && open.isEmpty
                ? const EmptyState(icon: Icons.task_alt_rounded, title: 'Nothing to confirm', body: 'Lisa asks here when a name on a cause list may be yours.')
                : ListView(
                    padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
                    children: [
                      for (final (item, s) in shown) ...[
                        _SuggestionCard(
                          item: item,
                          suggestion: s,
                          busy: _busy.contains(item.id),
                          onYes: () => _answer(item, 'me'),
                          onNo: () => _answer(item, 'not_me'),
                        ),
                        const SizedBox(height: Space.stack),
                      ],
                      for (final (item, _) in open) ...[
                        _CaseCard(item: item, busy: _busy.contains(item.id), onMine: () => _answer(item, 'my_case'), onAddTo: () => _addTo(item)),
                        const SizedBox(height: Space.stack),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _SuggestionCard extends StatelessWidget {
  const _SuggestionCard({required this.item, required this.suggestion, required this.busy, required this.onYes, required this.onNo});

  final CauselistItem item;
  final CauselistSuggestion suggestion;
  final bool busy;
  final VoidCallback onYes;
  final VoidCallback onNo;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final where = hallAndItem(item);
    return TabPanel(
      key: Key('suggestion-${item.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Printed on the list', style: text.meta.copyWith(fontSize: 12.5)),
          const SizedBox(height: 4),
          SelectableText(suggestion.printed, style: text.mono.copyWith(fontSize: 16).weight(600)),
          const SizedBox(height: Space.x3),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              if (item.court != CourtCode.none) Pill(label: item.court.label, tone: Tone.primary),
              if (item.day != null) Pill(label: dayMonthYear(item.day!)),
              if (suggestion.score > 0) Pill(label: 'Match ${(suggestion.score * 100).round()}%', tone: Tone.judgment),
            ],
          ),
          if (where.isNotEmpty) ...[const SizedBox(height: 8), Text(where, style: text.body.weight(500))],
          if (item.caseNumber.isNotEmpty) Text(item.caseNumber, style: text.body),
          if (item.parties.isNotEmpty) Text(item.parties, style: text.meta),
          if (item.bench.isNotEmpty) Text('Before ${item.bench.join(', ')}', style: text.meta),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: kDecisionButtonHeight,
                  child: FilledButton(key: Key('suggestion-yes-${item.id}'), onPressed: busy ? null : onYes, child: const Text('Yes, this is me')),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: SizedBox(
                  height: kDecisionButtonHeight,
                  child: OutlinedButton(key: Key('suggestion-no-${item.id}'), onPressed: busy ? null : onNo, child: const Text('Not me')),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _CaseCard extends StatelessWidget {
  const _CaseCard({required this.item, required this.busy, required this.onMine, required this.onAddTo});

  final CauselistItem item;
  final bool busy;
  final VoidCallback onMine;
  final VoidCallback onAddTo;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return TabPanel(
      key: Key('case-${item.id}'),
      tone: Tone.judgment,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('${item.caseNumber} is not on any ${terms.matter}', style: text.body.weight(600)),
          if (item.parties.isNotEmpty) Text(item.parties, style: text.meta),
          const SizedBox(height: Space.stack),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              FilledButton(key: Key('case-mine-${item.id}'), style: FilledButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)), onPressed: busy ? null : onMine, child: const Text('This is my case')),
              OutlinedButton(key: Key('case-add-${item.id}'), style: compactButton(), onPressed: busy ? null : onAddTo, child: const Text('Add to a matter')),
            ],
          ),
        ],
      ),
    );
  }
}
