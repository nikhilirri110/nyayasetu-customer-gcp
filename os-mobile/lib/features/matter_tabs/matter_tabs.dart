import 'package:flutter/material.dart';

import '../../data/models.dart';
import '../documents/documents_tab.dart';
import '../journey/journey_tab.dart';
import '../notes/notes_tab.dart';
import '../portals/portals_tab.dart';
import 'activity_tab.dart';
import 'browser_tab.dart';
import 'closure_tab.dart';
import 'court_tab.dart';
import 'graph_tab.dart';
import 'issues_tab.dart';
import 'lisa_tab.dart';
import 'overview_tab.dart';
import 'plan_tab.dart';
import 'review_tab.dart';
import 'work_tab.dart';

/// The matter screen's tabs, in the order they are offered: the first four sit
/// in the tab bar, the rest behind "More". The ids are what `?tab=` carries (the
/// web's `TABS`, plus Closure).
const matterTabOrder = ['overview', 'lisa', 'documents', 'issues', 'journey', 'notes', 'plan', 'court', 'portals', 'work', 'review', 'graph', 'browser', 'activity', 'closure'];

/// On the India site the case's life comes first: Journey sits in the bar.
const _indiaTabOrder = ['overview', 'journey', 'court', 'notes', 'lisa', 'documents', 'issues', 'plan', 'portals', 'work', 'review', 'graph', 'browser', 'activity', 'closure'];

/// The tab bar shows this many tabs; the rest are under "More".
const matterTabsVisible = 4;

const matterTabLabels = {
  'overview': 'Overview',
  'lisa': 'Lisa',
  'documents': 'Documents',
  'issues': 'Issues',
  'plan': 'Plan',
  'court': 'Court',
  'work': 'Work',
  'review': 'Review',
  'graph': 'Graph',
  'browser': 'Browser',
  'activity': 'Activity',
  'closure': 'Closure',
  'journey': 'Journey',
  'notes': 'Notes',
  'portals': 'Court portals',
};

/// A tab id from a link; anything that is not a tab opens Overview. The
/// closing push (`?tab=closing`) opens Closure, where the result is recorded.
String normalizeMatterTab(String? raw) => raw == 'closing' ? 'closure' : (matterTabOrder.contains(raw) ? raw! : 'overview');

/// Whether the firm's switches let this tab show, as the web decides it
/// (components/os/matter/cockpit.tsx): the graph is on unless turned off,
/// Court needs one of the lawyer workflows (always there on the India site,
/// where case numbers and cause-list items live), Browser needs its switch,
/// Closure needs the closure workflow.
bool matterTabAvailable(String id, FirmFeatures f, {bool india = false}) => switch (id) {
  'graph' => f.knowledgeGraph,
  'browser' => f.webBrowser,
  'court' => india || f.calendar || f.hearingCapture || f.closureWorkflow || f.emailTriage || f.dailyBrief,
  'closure' => india || f.closureWorkflow,
  // India pilot round 2: the case journey, rich notes and the court portals.
  'journey' || 'notes' || 'portals' => india,
  _ => true,
};

/// The tabs to offer this firm, in order. [features] is null while the firm is still loading.
List<String> availableMatterTabs(FirmFeatures? features, {bool india = false}) => [
  for (final id in india ? _indiaTabOrder : matterTabOrder)
    if (matterTabAvailable(id, features ?? const FirmFeatures(), india: india)) id,
];

/// What a switched-off tab says when a link opens it.
String? matterTabOffMessage(String id) => switch (id) {
  'browser' => "Lisa's browser is turned off for your firm.",
  'graph' => 'The knowledge graph is turned off for your firm.',
  'court' => 'Court and tasks need a workflow turned on for your firm.',
  'closure' => 'The closure workflow is turned off for your firm.',
  'journey' || 'notes' || 'portals' => 'This is on the India site.',
  _ => null,
};

/// The body of one tab. Each is its own widget, so a later build replaces one
/// file without touching the screen around it.
Widget buildMatterTab(String id, {required String matterId, String? issue, String? doc, String? view}) => switch (id) {
  'lisa' => LisaTab(matterId: matterId),
  'documents' => DocumentsTab(matterId: matterId, doc: doc),
  'issues' => IssuesTab(matterId: matterId, issue: issue, view: view),
  'plan' => PlanTab(matterId: matterId),
  'court' => CourtTab(matterId: matterId),
  'work' => WorkTab(matterId: matterId),
  'review' => ReviewTab(matterId: matterId),
  'graph' => GraphTab(matterId: matterId),
  'browser' => BrowserTab(matterId: matterId),
  'activity' => ActivityTab(matterId: matterId),
  'closure' => ClosureTab(matterId: matterId),
  'journey' => JourneyTab(matterId: matterId),
  'notes' => NotesTab(matterId: matterId),
  'portals' => PortalsTab(matterId: matterId),
  _ => OverviewTab(matterId: matterId),
};
