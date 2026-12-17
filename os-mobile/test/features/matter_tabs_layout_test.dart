import 'package:councilgpt_os/features/matter_tabs/activity_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/closure_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/court_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/graph_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/issue_detail.dart';
import 'package:councilgpt_os/features/matter_tabs/issues_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/plan_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/review_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/work_tab.dart';
import 'package:councilgpt_os/features/work/work_product_screen.dart';
import 'package:councilgpt_os/features/work/work_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app/app_rig.dart' show firmJson;
import '../app_fonts.dart';
import 'matter_tabs_rig.dart';

/// A matter with something in every tab, for checking the layouts hold.
TabRig _busyMatter() {
  final firm = firmJson(calendar: true);
  ((firm['settings'] as Map)['model_policy'] as Map)
    ..['hearing_capture'] = true
    ..['closure_workflow'] = true;
  const long = 'Termination on change of control under the master supply agreement with the principal counterparty';
  return TabRig(
    firm: firm,
    lists: {
      'plans': [
        {'id': 'p1', 'collectionName': 'plans', 'matter': 'm1', 'status': 'proposed', 'objective': long, 'summary': long, 'assumptions': [long], 'questions': [long]},
      ],
      'plan_steps': [
        for (var i = 0; i < 3; i++)
          {
            'id': 's$i',
            'collectionName': 'plan_steps',
            'matter': 'm1',
            'plan': 'p1',
            'key': 'k$i',
            'seq': i,
            'title': long,
            'capability': 'review_pack.prepare',
            'status': 'queued',
            'risk_class': 3,
            'policy_decision': {'rule': 'approval', 'reason': 'External delivery (execution_policy.class_3)'},
          },
      ],
      'issues': [
        for (final (i, sev) in [(1, 'high'), (2, 'medium'), (3, 'low')])
          {
            'id': 'i$i',
            'collectionName': 'issues',
            'matter': 'm1',
            'source': 'src',
            'title': long,
            'severity': sev,
            'status': i == 1 ? 'needs_judgment' : 'open',
            'change': 'changed',
            'section': '§11.2(a)(iii)',
            'consent_required': 'ambiguous',
            'topic': 'employment',
            'counterparty': 'Nordvik Holdings International AB',
            'description': long,
            'readings': [
              {'label': 'A - $long', 'reading': long, 'consequence': long},
            ],
            'council': {'verdict': 'disputed', 'agree': false, 'panel': [
              {'verdict': 'confirmed', 'note': long, 'consent_required': 'yes'},
              {'verdict': 'revised', 'note': long, 'consent_required': 'n_a'},
            ]},
            'checks': {'jev': {'supports': {'choice': 'yes'}, 'escalate': true, 'reason': long}},
          },
      ],
      'sources': [
        {'id': 'src', 'collectionName': 'sources', 'matter': 'm1', 'title': 'Master Supply Agreement with Nordvik Holdings International AB', 'status': 'reviewed'},
      ],
      'deadlines': [
        {'id': 'd1', 'collectionName': 'deadlines', 'matter': 'm1', 'title': long, 'kind': 'hearing', 'status': 'open', 'due': '2026-10-21 10:30:00.000Z', 'origin': 'email', 'court': 'High Court, Commercial List, Court 14'},
      ],
      'work_products': [
        {
          'id': 'w1',
          'collectionName': 'work_products',
          'matter': 'm1',
          'kind': 'tabular_review',
          'title': long,
          'status': 'in_review',
          'version': 12,
          'citations_total': 140,
          'citations_verified': 139,
          'content': '# Title\n\n$long',
          'data': {
            'columns': [
              {'key': 'a', 'question': long, 'type': 'text'},
            ],
            'rows': [
              {'source': 'src', 'document': long, 'cells': {'a': {'answer': long, 'evidence': 'e1', 'verified': true, 'locator': '§11.2(a)(iii)'}}},
            ],
          },
          'updated': '2026-10-17 10:00:00.000Z',
        },
      ],
      'matter_graphs': [
        {
          'id': 'g1',
          'collectionName': 'matter_graphs',
          'matter': 'm1',
          'status': 'ready',
          'graph': {
            'headline': long,
            'nodes': [
              {'id': 'n1', 'type': 'issue', 'label': long, 'summary': long, 'tag': 'high', 'date': '2026-01-04'},
            ],
            'edges': [],
            'insights': [
              {'id': 'x', 'kind': 'perspective', 'title': long, 'detail': long, 'nodes': ['n1']},
            ],
          },
        },
      ],
      'events': [
        {'id': 'e1', 'collectionName': 'events', 'matter': 'm1', 'type': 'approval.decided', 'summary': long, 'actor_type': 'user', 'actor_label': 'Jordan Smith', 'hash': 'abcdef0123456789', 'cost_usd': 1.25, 'created': '2026-10-18 08:00:00.000Z'},
      ],
      'matters': [matterRecord()],
    },
    api: (req) async => req.url.path.endsWith('/closure')
        ? jsonResponse({
            'state': {'status': 'checklist'},
            'checks': [
              {'key': 'deadlines', 'label': long, 'auto': true, 'ok': false, 'detail': long},
              {'key': 'billing', 'label': long, 'auto': false, 'ok': true},
            ],
            'ready': false,
            'can_close': true,
          })
        : jsonResponse({'ok': true, 'events': 12000, 'tampered': 0, 'orphaned': 0}),
  );
}

void main() {
  setUpAll(loadAppFonts);

  final screens = <String, Widget>{
    'plan': const PlanTab(matterId: 'm1'),
    'issues': const IssuesTab(matterId: 'm1'),
    'issue': const IssueDetail(matterId: 'm1', issueId: 'i1'),
    'court': const CourtTab(matterId: 'm1'),
    'work': const WorkTab(matterId: 'm1'),
    'work product': const WorkProductScreen(id: 'w1'),
    'work list': const WorkScreen(),
    'review': const ReviewTab(matterId: 'm1'),
    'graph': const GraphTab(matterId: 'm1'),
    'activity': const ActivityTab(matterId: 'm1'),
    'closure': const ClosureTab(matterId: 'm1'),
  };

  for (final MapEntry(key: name, value: screen) in screens.entries) {
    testWidgets('$name holds its layout in light and dark, and at twice the text size on a small phone', (tester) async {
      await pumpTab(tester, _busyMatter(), screen);
      expect(tester.takeException(), isNull);
      await pumpTab(tester, _busyMatter(), screen, dark: true);
      expect(tester.takeException(), isNull);
      await pumpTab(tester, _busyMatter(), screen, textScale: 2, size: const Size(375, 667));
      // Scroll through to the end so everything below the fold is laid out too.
      final scrollable = find.byType(Scrollable);
      if (scrollable.evaluate().isNotEmpty) {
        for (var i = 0; i < 12; i++) {
          await tester.drag(scrollable.first, const Offset(0, -500), warnIfMissed: false);
          await tester.pumpAndSettle();
        }
      }
      expect(tester.takeException(), isNull);
    });
  }
}
