import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/me.dart';
import '../../core/pb/live.dart';

/// What waits in the person's own inbox triage: new leads and urgent mail
/// (the web sidebar's Inbox badge). Zero, and nothing is fetched, while the
/// firm has email sorting off.
final inboxBadgeProvider = Provider<int>((ref) {
  final me = ref.watch(meProvider.select((u) => u?.id));
  final on = ref.watch(firmProvider.select((f) => f?.features.emailTriage ?? false));
  if (me == null || !on) return 0;
  final query = LiveQuery(
    'inbox_items',
    filter: 'user = "$me" && status = "new" && (queue = "leads" || urgency >= 2)',
    fields: 'id',
    perPage: 50,
  );
  return ref.watch(liveListProvider(query).select((v) => v.value?.length ?? 0));
});
