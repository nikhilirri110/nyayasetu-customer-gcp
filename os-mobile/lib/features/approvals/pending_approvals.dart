import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/pb/live.dart';
import '../../data/models.dart';

/// Pending approvals on matters that are not archived, as light records (what
/// the shell reads: the Approvals tab badge and the Ask sheet's search). The
/// archived-matter test is made by the server, so a long list is never cut
/// short before the archived ones are taken out. Like the web shell, every
/// pending approval counts, whoever may decide it.
const pendingApprovalsQuery = LiveQuery(
  'approvals',
  filter: 'status = "pending" && matter.status != "archived"',
  fields: 'id,title,matter,status,required_role',
  // Every page, so the badge never stops at the first 200 (the web counts them all).
  all: true,
);

/// Pending proposals (changes Lisa suggests for a lawyer to accept), counted
/// beside approvals on the web's Approvals badge. The web asks for 50.
const pendingProposalsQuery = LiveQuery('proposals', filter: 'status = "pending"', fields: 'id', perPage: 50);

/// The pending approvals, newest first.
final pendingApprovalsProvider = Provider<List<Approval>>((ref) {
  final records = ref.watch(liveListProvider(pendingApprovalsQuery)).value;
  return [for (final r in records ?? const []) Approval.fromRecord(r)];
});

/// The Approvals tab badge: approvals plus proposals waiting. It follows only
/// the two counts, so nothing else changing (a matter, an approval's title)
/// rebuilds it.
final pendingApprovalCountProvider = Provider<int>((ref) {
  final approvals = ref.watch(liveListProvider(pendingApprovalsQuery).select((v) => v.value?.length ?? 0));
  final proposals = ref.watch(liveListProvider(pendingProposalsQuery).select((v) => v.value?.length ?? 0));
  return approvals + proposals;
});
