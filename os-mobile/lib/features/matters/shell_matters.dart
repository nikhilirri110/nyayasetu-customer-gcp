import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/pb/live.dart';
import '../../data/models.dart';

/// The matters the shell itself needs: the Lisa orb's "working" state, the
/// Approvals badge (which skips archived matters) and the Ask sheet's search.
/// Open matters, archived ones included so archiving and restoring arrive
/// live (the web shell loads the same set). Light: only the fields the shell and
/// Today read (Today shows Lisa's note and objective for a matter she is on).
const shellMattersQuery = LiveQuery(
  'matters',
  filter: 'status != "closed"',
  sort: '-last_activity',
  fields: 'id,name,number,status,lisa_state,lisa_note,objective,last_activity',
);

class ShellMatters {
  const ShellMatters({this.live = const [], this.archivedIds = const {}, this.all = const {}, this.loaded = false, this.error});

  /// Open matters, newest activity first.
  final List<Matter> live;
  final Set<String> archivedIds;

  /// Every matter loaded, archived ones too, by id (to name a record that points at one).
  final Map<String, Matter> all;

  /// The first load (or a cached copy) has arrived.
  final bool loaded;

  /// Why there is nothing to show: the load failed and nothing was saved. Null
  /// while loading, and once there is data.
  final Object? error;

  /// Still waiting for the first answer.
  bool get loading => !loaded && error == null;

  /// Lisa is planning or running on at least one matter.
  bool get lisaWorking => live.any((m) => m.lisaState == LisaState.running || m.lisaState == LisaState.planning);
}

final shellMattersProvider = Provider<ShellMatters>((ref) {
  final matters = ref.watch(liveListProvider(shellMattersQuery));
  final records = matters.value;
  if (records == null) return ShellMatters(error: matters.hasError ? matters.error : null);
  final all = [for (final r in records) Matter.fromRecord(r)];
  return ShellMatters(
    live: [for (final m in all) if (m.status != MatterStatus.archived) m],
    archivedIds: {for (final m in all) if (m.status == MatterStatus.archived) m.id},
    all: {for (final m in all) m.id: m},
    loaded: true,
  );
});
