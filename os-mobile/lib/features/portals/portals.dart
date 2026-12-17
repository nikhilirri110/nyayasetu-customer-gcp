// The court portals Lisa can open in a matter's cloud browser (spec section
// 10). The server's registry (`lib/os/portals.ts`) is the source: the tab
// reads `GET /api/os/matters/:id/portal` (the matter's portals, the
// advocate's primary court first) and only falls back to [courtPortals], a
// mirror of the registry's ids, courts and actions, before that answers.
// `test/round2_wire_test.dart` holds the ids to the server's list.

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../data/models.dart';

/// What a portal stops for the advocate at (`Portal.needs` on the server).
enum PortalNeed {
  captcha('captcha', 'CAPTCHA'),
  otp('otp', 'Login code'),
  esign('esign', 'Aadhaar eSign code'),
  dsc('dsc', 'Signature token'),
  payment('payment', 'Payment'),
  oathVideo('oath_video', 'Oath video');

  const PortalNeed(this.wire, this.label);

  final String wire;
  final String label;

  static PortalNeed? fromWire(Object? raw) => values.where((n) => n.wire == raw).firstOrNull;
}

@immutable
class Portal {
  const Portal({required this.id, required this.name, required this.forWhat, required this.courts, this.status = false, this.file = false, this.needs = const []});

  /// One of the server's (`GET /portal`) portals.
  factory Portal.fromJson(Map<String, dynamic> j) {
    final urls = j['urls'] is Map ? j['urls'] as Map : const {};
    bool has(String k) => '${urls[k] ?? ''}'.isNotEmpty;
    return Portal(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? j['short'] ?? ''}',
      forWhat: '${j['for'] ?? ''}',
      courts: {for (final c in (j['courts'] as List?) ?? const []) '$c'},
      status: has('status'),
      file: has('efiling'),
      needs: [for (final n in (j['needs'] as List?) ?? const []) ?PortalNeed.fromWire(n)],
    );
  }

  /// The server registry's id (what `POST /portal` takes).
  final String id;
  final String name;
  final String forWhat;

  /// The courts it serves: `TSHC`, `APHC`, `district_TS`, `district_AP`.
  final Set<String> courts;

  /// It has a case status lookup Lisa can run.
  final bool status;

  /// It takes filings.
  final bool file;
  final List<PortalNeed> needs;
}

/// The server registry, mirrored (ids, courts, what Lisa can run there).
const courtPortals = <Portal>[
  Portal(
    id: 'efiling3',
    name: 'eCourts eFiling 3.0',
    forWhat: 'Online filing for both High Courts and the district courts of both states',
    courts: {'TSHC', 'APHC', 'district_TS', 'district_AP'},
    file: true,
    needs: [PortalNeed.captcha, PortalNeed.otp, PortalNeed.esign, PortalNeed.dsc, PortalNeed.payment, PortalNeed.oathVideo],
  ),
  Portal(id: 'tshc_csis', name: 'Telangana High Court case status (CSIS)', forWhat: 'Case status by case number, filing number, advocate code or party', courts: {'TSHC'}, status: true, needs: [PortalNeed.captcha]),
  Portal(id: 'tshc_causelist', name: 'Telangana High Court cause lists', forWhat: 'Daily, advance and supplementary cause lists', courts: {'TSHC'}),
  Portal(id: 'aphc_status', name: 'Andhra Pradesh High Court case status', forWhat: 'Case status by case number', courts: {'APHC'}, status: true, needs: [PortalNeed.captcha]),
  Portal(id: 'aphc_causelist', name: 'Andhra Pradesh High Court cause lists', forWhat: 'Daily, weekly and supplementary lists, with an advocate code wise list', courts: {'APHC'}),
  Portal(id: 'hcservices', name: 'eCourts High Court services', forWhat: 'Case status for both High Courts', courts: {'TSHC', 'APHC'}, status: true, needs: [PortalNeed.captcha]),
  Portal(id: 'ecourts_services', name: 'eCourts district court services', forWhat: 'District court case status: business on each date, next date', courts: {'district_TS', 'district_AP'}, status: true, needs: [PortalNeed.captcha]),
  Portal(id: 'ecourts_pay', name: 'eCourts ePay (court fee)', forWhat: 'Court fee for Telangana courts', courts: {'district_TS'}, needs: [PortalNeed.otp, PortalNeed.payment]),
  Portal(id: 'aphc_epay', name: 'Andhra Pradesh High Court e-Court Fee (SBI)', forWhat: 'Court fee for the Andhra Pradesh High Court', courts: {'APHC'}, needs: [PortalNeed.captcha, PortalNeed.payment]),
];

/// The courts a matter is in, as the registry names them (`matterCourts` on the server).
Set<String> matterPortalCourts(CourtCode c) => switch (c) {
  CourtCode.tshc => {'TSHC'},
  CourtCode.aphc => {'APHC'},
  _ => {'district_TS', 'district_AP'},
};

Set<String> _profileCourts(PracticeCourtCode c) => switch (c) {
  PracticeCourtCode.tshc => {'TSHC'},
  PracticeCourtCode.aphc => {'APHC'},
  PracticeCourtCode.district => {'district_TS', 'district_AP'},
  PracticeCourtCode.unknown => const {},
};

/// The portals for a matter's court, as the server orders them: portals of
/// the advocate's primary court, then their other courts, then the rest;
/// within each, case status, then filing, then cause lists and payment.
List<Portal> portalsFor({CourtCode court = CourtCode.none, List<PracticeCourt> mine = const []}) {
  final here = matterPortalCourts(court);
  final primary = {for (final c in mine) if (c.primary) ..._profileCourts(c.code)};
  final any = {for (final c in mine) ..._profileCourts(c.code)};
  int rank(Portal p) {
    final at = p.courts.intersection(here);
    final who = at.any(primary.contains) ? 0 : (at.any(any.contains) ? 1 : 2);
    final what = p.status ? 0 : (p.file ? 1 : (p.id.contains('causelist') ? 2 : 3));
    return who * 10 + what;
  }
  final list = [for (final p in courtPortals) if (p.courts.intersection(here).isNotEmpty) p]
    ..sort((a, b) {
      final r = rank(a).compareTo(rank(b));
      return r != 0 ? r : a.id.compareTo(b.id);
    });
  return list;
}

/// `GET /api/os/matters/:id/portal`: the server's list for the matter. Null
/// on a site without it yet (the tab then uses [portalsFor]).
final matterPortalsProvider = FutureProvider.autoDispose.family<List<Portal>?, String>((ref, matterId) async {
  try {
    final r = await ref.read(osApiProvider).get<Map<String, dynamic>?>('/matters/${Uri.encodeComponent(matterId)}/portal');
    final list = r?['portals'];
    if (list is! List) return null;
    return [for (final p in list) if (p is Map) Portal.fromJson(Map<String, dynamic>.from(p))];
  } on ApiError {
    return null;
  }
});
