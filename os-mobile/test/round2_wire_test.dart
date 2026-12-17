import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/journey/journey_logic.dart' show HearingOutcome;
import 'package:councilgpt_os/features/portals/portals.dart';
import 'package:flutter_test/flutter_test.dart';

/// The round 2 wire values the server defines once (`lib/os/round2-wire.ts`)
/// and the phone mirrors as constants. The fixture is generated from the
/// server's list (`UPDATE_WIRE=1 npx vitest run __tests__/round2-wire.test.ts`
/// in the main app, whose own test fails when it drifts), so a change on the
/// server fails here until the phone follows.
void main() {
  final wire = jsonDecode(File('test/fixtures/round2_wire.json').readAsStringSync()) as Map<String, dynamic>;
  List<String> list(String k) => [for (final x in wire[k] as List) '$x'];
  List<String> wires<T extends WireEnum>(List<T> values) => [for (final v in values) if (v.wire.isNotEmpty) v.wire];

  test('hearing outcomes, in the order offered', () {
    expect([for (final o in HearingOutcome.values) o.wire], list('hearing_outcomes'));
  });

  test('closing: disposals, results, our side, client decisions, follow-ups', () {
    expect(wires(Disposal.values), list('disposals'));
    expect(wires(CaseResult.values), list('results'));
    expect(wires(OurSide.values), list('our_sides'));
    expect(wires(ClientDecision.values), list('client_decisions'));
    expect(wires(FollowupKind.values), unorderedEquals(list('followup_kinds')));
    expect(wires(FollowupStatus.values), list('followup_statuses'));
  });

  test('journey: kinds, what can be added by hand, sources, statuses', () {
    expect(wires(MatterEventKind.values), list('journey_kinds'));
    expect([for (final k in MatterEventKind.addable) k.wire], everyElement(isIn(list('journey_manual_kinds'))));
    expect(wires(MatterEventSource.values), list('journey_sources'));
    expect(wires(MatterEventStatus.values), list('journey_statuses'));
  });

  test('notes, identity, acknowledgements, deadline origins', () {
    expect(wires(MatterNoteKind.values), list('note_kinds'));
    expect(wires(AdvocateIdKind.values), list('advocate_id_kinds'));
    expect(wires(PracticeCourtCode.values), list('practice_court_codes'));
    expect(wires(AckKind.values), list('ack_kinds'));
    expect(wires(AckStatus.values), list('ack_statuses'));
    expect(wires(DeadlineOrigin.values), containsAll(list('deadline_origins')));
  });

  test("court portals: the server registry's ids", () {
    expect([for (final p in courtPortals) p.id], list('portal_ids'));
  });
}
