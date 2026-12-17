import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart' show RecordModel;

import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../../ui/tone.dart';
import '../matters/matter_controller.dart' show matterFilter;
import '../today/today_data.dart' show Part;

// What the Documents tab and a document's page read: the same records and rules
// as the web's Documents tab (components/os/matter/documents-tab.tsx).

/// Every document of the matter with all its fields, newest first. All pages are read, so a matter with many documents never has a version chain cut in half. (The matter
/// screen's own `matterSourcesQuery` asks only for the few fields it counts by.)
LiveQuery matterDocumentsQuery(String id) => LiveQuery('sources', filter: matterFilter(id), sort: '-created', perPage: 200, all: true);

/// The matter's documents, earlier versions included. Use [latestDocuments] for the list the person sees.
final matterDocumentsProvider = Provider.autoDispose.family<Part<List<Source>>, String>((ref, id) {
  final v = ref.watch(liveListProvider(matterDocumentsQuery(id)));
  final records = v.value;
  if (records != null) return Part<List<Source>>([for (final r in records) Source.fromRecord(r)]);
  if (v.hasError) return Part<List<Source>>(const <Source>[], error: v.error);
  return const Part<List<Source>>(<Source>[], loading: true);
});

/// The person's connected accounts, for knowing whether Google Drive is on offer.
final myConnectorsProvider = Provider.autoDispose.family<List<Connector>, String>((ref, userId) {
  final records = ref.watch(liveListProvider(LiveQuery('connectors', filter: 'user = "${userId.replaceAll('"', '')}"'))).value;
  return [for (final r in records ?? const <RecordModel>[]) Connector.fromRecord(r)];
});

/// Whether "Google Drive" is offered: an active Google connection with Drive.
bool driveAvailable(List<Connector> connectors) =>
    connectors.any((c) => c.status == ConnectorStatus.active && c.has(ConnectorFeature.drive));

/// Documents hidden at once because the person deleted them, until the live
/// list catches up (or the delete fails and they come back).
class RemovedDocuments extends Notifier<Set<String>> {
  @override
  Set<String> build() => const {};

  void hide(Iterable<String> ids) => state = {...state, ...ids};

  void restore(Iterable<String> ids) => state = {...state}..removeAll(ids);
}

final removedDocumentsProvider = NotifierProvider<RemovedDocuments, Set<String>>(RemovedDocuments.new);

/// Earlier versions stay in the record (the document's page links to them) but only the latest is listed.
List<Source> latestDocuments(List<Source> all) {
  final old = {
    for (final s in all)
      if (s.supersedes.isNotEmpty) s.supersedes,
  };
  return [
    for (final s in all)
      if (!old.contains(s.id)) s,
  ];
}

/// [id] and each earlier version it supersedes, newest first (cycle safe).
List<String> versionChainIds(List<Source> all, String id) {
  final byId = {for (final s in all) s.id: s};
  final out = <String>[];
  for (var s = byId[id]; s != null && !out.contains(s.id) && out.length < 50; s = s.supersedes.isEmpty ? null : byId[s.supersedes]) {
    out.add(s.id);
  }
  return out;
}

/// The versions behind [source], newest first, [source] not included.
List<Source> earlierVersions(List<Source> all, Source source) {
  final byId = {for (final s in all) s.id: s};
  final out = <Source>[];
  for (
    var s = source.supersedes.isEmpty ? null : byId[source.supersedes];
    s != null && out.length < 20;
    s = s.supersedes.isEmpty ? null : byId[s.supersedes]
  ) {
    out.add(s);
  }
  return out;
}

/// The newer version that supersedes [source], if there is one.
Source? newerVersion(List<Source> all, Source source) {
  for (final s in all) {
    if (s.supersedes == source.id) return s;
  }
  return null;
}

/// Same rule as the server: partners and admins, or whoever added the document.
bool canDeleteDocument(OsUser? me, Source s) =>
    me != null && (me.role == Role.partner || me.role == Role.admin || (s.uploadedBy.isNotEmpty && s.uploadedBy == me.id));

/// "Share Purchase Agreement.docx" is a Word document the person can send back as a new version.
bool isWordFile(Source s) => (s.filename.isNotEmpty ? s.filename : s.file).toLowerCase().endsWith('.docx');

/// `due-diligence` becomes "Due Diligence" (the web's rule); no folder is "Uploads".
String folderLabel(String folder) {
  final base = (folder.isEmpty ? 'uploads' : folder).replaceFirst(RegExp(r'^\d+[-_]'), '').replaceAll(RegExp(r'[-_]'), ' ');
  final label = base.replaceAllMapped(RegExp(r'\b\w'), (m) => m[0]!.toUpperCase());
  return label == 'Ip' ? 'IP' : label;
}

/// The version to show: `version_no`, else the leading number of `version`, else 1.
int versionNumber(Source s) =>
    s.versionNo > 0 ? s.versionNo : (int.tryParse(RegExp(r'^\d+').stringMatch(s.version) ?? '') ?? 1).clamp(1, 1 << 30);

/// How a document came in, for the origins worth saying.
String? originLabel(SourceOrigin o) => switch (o) {
  SourceOrigin.email => 'Email',
  SourceOrigin.edited => 'Edited in CouncilGPT',
  SourceOrigin.chat => 'Lisa chat',
  SourceOrigin.intake => 'Intake',
  _ => null,
};

/// What reading a document is up to, in the words the web uses.
({String label, Tone tone, bool pulse}) statusOf(SourceStatus s) => switch (s) {
  SourceStatus.queued => (label: 'Waiting to be read', tone: Tone.muted, pulse: false),
  SourceStatus.extracting => (label: 'Reading', tone: Tone.run, pulse: true),
  SourceStatus.indexed => (label: 'Ready', tone: Tone.ok, pulse: false),
  SourceStatus.reviewing => (label: 'Lisa is reviewing', tone: Tone.run, pulse: true),
  SourceStatus.reviewed => (label: 'Reviewed', tone: Tone.ok, pulse: false),
  SourceStatus.failed => (label: 'Could not be read', tone: Tone.blocked, pulse: false),
  SourceStatus.unknown => (label: '', tone: Tone.muted, pulse: false),
};

/// Being read now, or waiting to be.
bool isInProgress(SourceStatus s) => s == SourceStatus.queued || s == SourceStatus.extracting || s == SourceStatus.reviewing;

/// How many issues each document has, and how many of those are high.
Map<String, ({int count, int high})> issueCountsBySource(List<Issue> issues) {
  final out = <String, ({int count, int high})>{};
  for (final i in issues) {
    if (i.source.isEmpty) continue;
    final c = out[i.source] ?? (count: 0, high: 0);
    out[i.source] = (count: c.count + 1, high: c.high + (i.severity == Severity.high ? 1 : 0));
  }
  return out;
}

/// Documents matching [query] (title, file name, type or counterparty) in [folder] (null: all).
List<Source> filterDocuments(List<Source> docs, {String? folder, String query = ''}) {
  final q = query.trim().toLowerCase();
  return [
    for (final s in docs)
      if ((folder == null || (s.folder.isEmpty ? 'uploads' : s.folder) == folder) &&
          (q.isEmpty ||
              s.displayName.toLowerCase().contains(q) ||
              s.filename.toLowerCase().contains(q) ||
              s.docType.toLowerCase().contains(q) ||
              s.counterparty.toLowerCase().contains(q)))
        s,
  ];
}
