import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/tone.dart';
import '../matters/shell_matters.dart';
import '../settings/settings_common.dart' show pushPage;
import '../today/today_common.dart';
import '../identity/identity_page.dart' show IdentityPage;
import 'causelist_data.dart';

/// Today's first card on the India site (spec 2.5): where the advocate has
/// to be. Court hall, item number, bench, matter and parties for each listed
/// matter, in court order; tomorrow's once that list is out and nothing is
/// listed today. A name-only match is offered as a new matter.
class CourtTodaySection extends ConsumerWidget {
  const CourtTodaySection({super.key, required this.onRetry});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final part = ref.watch(courtDayProvider);
    final shell = ref.watch(shellMattersProvider);
    final names = ref.watch(meProvider.select((u) => u?.causelistNames.isNotEmpty ?? false));
    final status = StatusColors.of(context);
    final court = part.data;
    if (!part.loading && !part.failed && court.items.isEmpty && names) return const SizedBox.shrink(key: Key('court-today'));
    return TodaySection(
      key: const Key('court-today'),
      title: court.title,
      count: court.items.length,
      topGap: 20,
      icon: Icon(Icons.gavel_outlined, size: 15, color: status.mutedFg),
      action: court.items.isEmpty ? null : Text(shortDay(court.day), style: AppText.of(context).meta.copyWith(fontSize: 13)),
      child: PartBody<CourtDay>(
        part: part,
        onRetry: onRetry,
        builder: (c) {
          if (c.items.isEmpty) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                QuietLine('None of your ${terms.matters} is listed today.'),
                if (!names)
                  TextButton(
                    key: const Key('court-add-name'),
                    style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
                    onPressed: () => pushPage<void>(context, const IdentityPage()),
                    child: const Text('Add your name as printed on cause lists'),
                  ),
              ],
            );
          }
          return TodayCard(children: [for (final i in c.items) CourtItemRow(item: i, matter: shell.all[i.matter])]);
        },
      ),
    );
  }
}

/// One listed item: where (court hall, item number), before whom, which matter.
class CourtItemRow extends StatelessWidget {
  const CourtItemRow({super.key, required this.item, this.matter});

  final CauselistItem item;
  final Matter? matter;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final i = item;
    final where = hallAndItem(i);
    final bench = i.bench.join(', ');
    final known = matter != null;
    final parties = i.parties;
    return TodayRowTap(
      label: [where, if (i.removed) 'Not in the latest list', if (known) matter!.name, if (parties.isNotEmpty) parties, if (bench.isNotEmpty) 'Before $bench', i.court.label].where((s) => s.isNotEmpty).join('. '),
      onTap: known ? () => openFromToday(context, AppRoutes.matter(i.matter, tab: 'court')) : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: Text(where.isEmpty ? 'Listed' : where, style: text.body.copyWith(fontSize: 17).weight(600))),
              if (i.court != CourtCode.none) ...[const SizedBox(width: 8), Pill(label: i.court.short, tone: Tone.primary, mono: true)],
            ],
          ),
          const SizedBox(height: 4),
          if (known)
            Text(matter!.name, style: text.title.copyWith(fontSize: 16.5), maxLines: 2, overflow: TextOverflow.ellipsis)
          else
            Text('Listed for you, not in CouncilGPT yet', style: text.body.copyWith(fontSize: 14.5, color: status.judgment).weight(500)),
          if (parties.isNotEmpty || i.caseNumber.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text([if (i.caseNumber.isNotEmpty) i.caseNumber, if (parties.isNotEmpty) parties].join(' · '), style: text.meta.copyWith(fontSize: 13.5), maxLines: 3, overflow: TextOverflow.ellipsis),
            ),
          if (bench.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text('Before $bench', style: text.meta.copyWith(fontSize: 13.5)),
            ),
          if (i.removed)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text("Not in the latest list. Check the court's list.", style: text.body.copyWith(fontSize: 13.5, color: status.judgment).weight(500)),
            ),
          if (i.hearing.isNotEmpty && !i.hearing.startsWith(removedPrefix))
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(i.hearing, style: text.meta.copyWith(fontSize: 12.5), maxLines: 2, overflow: TextOverflow.ellipsis),
            ),
          if (!known)
            TextButton(
              key: Key('court-add-matter-${i.id}'),
              style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
              onPressed: () => GoRouter.of(context).push(AppRoutes.newMatter),
              child: Text('Add as ${terms.matter}'),
            ),
        ],
      ),
    );
  }
}
