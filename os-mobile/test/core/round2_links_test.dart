import 'dart:convert';

import 'package:councilgpt_os/app/routes.dart';
import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/links/deep_links.dart';
import 'package:councilgpt_os/features/matter_tabs/matter_tabs.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('round 2 push links open the exact screen', () {
    String? at(String raw) => DeepLinks.resolve(raw)?.toString();
    expect(at('/m/matters/m1/hearing-update?h=d1'), '/matters/m1/hearing-update?h=d1');
    expect(at('/m/today?hearings=1'), '/today?hearings=1', reason: 'the router sends it on to /hearings');
    expect(at('/m/causelist/confirm'), '/causelist/confirm');
    expect(at('/m/acks/a1'), '/acks/a1');
    expect(at('/m/matters/m1?tab=closing'), '/matters/m1?tab=closing');
    expect(at('https://app.in.councilgpt.com/m/acks/a1'), '/acks/a1');
    expect(at('/m/acks'), isNull);
    expect(at('/m/matters/m1/hearing-update/x'), isNull);
  });

  test('round 2 push kinds without a usable link fall back by kind', () {
    expect(DeepLinks.forNotice({'kind': 'hearing_update', 'matter': 'm1', 'record': 'd1'}), '/matters/m1/hearing-update?h=d1');
    expect(DeepLinks.forNotice({'kind': 'hearing_update'}), AppRoutes.hearings);
    expect(DeepLinks.forNotice({'kind': 'causelist_confirm'}), '/causelist/confirm');
    expect(DeepLinks.forNotice({'kind': 'ack_needed', 'record': 'a1'}), '/acks/a1');
    expect(DeepLinks.forNotice({'kind': 'ack_needed', 'record': '../x'}), '/today');
    expect(DeepLinks.forNotice({'kind': 'closing_followup', 'matter': 'm1'}), '/matters/m1?tab=closing');
    expect(DeepLinks.forNotice({'kind': 'browser_needs_you', 'record': 't1'}), '/browser/t1');
    // A link always wins.
    expect(DeepLinks.forNotice({'kind': 'hearing_update', 'link': '/m/today?hearings=1'}), '/today?hearings=1');
  });

  test('the closing link opens the Closure tab; India tabs', () {
    expect(normalizeMatterTab('closing'), 'closure');
    expect(normalizeMatterTab('journey'), 'journey');
    final india = availableMatterTabs(null, india: true);
    expect(india.take(4), ['overview', 'journey', 'court', 'notes']);
    expect(india, containsAll(['portals', 'closure']));
    expect(availableMatterTabs(null), isNot(contains('journey')));
  });

  test('upload sends repeated fields as plain parts', () async {
    late http.Request seen;
    final api = OsApi(
      baseUrl: 'https://site.test',
      client: MockClient((req) async {
        seen = req;
        return http.Response(jsonEncode({'ok': true}), 200);
      }),
      token: () => 't',
      refresh: () async => true,
      onSignedOut: () {},
    );
    await api.upload<Object?>('/x', files: const [], fields: {'held_on': '2026-10-20'}, lists: {'outcomes': ['adjourned', 'notice_issued']});
    final body = seen.body;
    expect(RegExp('name="outcomes"').allMatches(body).length, 2);
    expect(body, contains('adjourned'));
    expect(body, contains('notice_issued'));
    expect(body.contains('filename='), isFalse, reason: 'a part with no file name is a field');
  });
}
