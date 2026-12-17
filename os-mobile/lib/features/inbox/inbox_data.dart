import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/api/api_client.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/tone.dart';

// What the Inbox reads and the words it shares, as components/os/inbox/inbox-list.tsx.

/// The four queues Lisa sorts mail into, in the order the web shows them.
enum Queue {
  leads('leads', 'New leads'),
  matters('matters', 'For matters'),
  quarantine('quarantine', 'Quarantine'),
  other('other', 'Other');

  const Queue(this.wire, this._label);

  final String wire;
  final String _label;

  /// What it is called, in this site's words ([terms]).
  String get label => terms.apply(_label);

  /// The queue an email sits in; one with no queue yet counts as Other.
  static Queue of(InboxItem item) => switch (item.queue) {
    InboxQueue.leads => leads,
    InboxQueue.matters => matters,
    InboxQueue.quarantine => quarantine,
    _ => other,
  };

  static Queue? fromWire(String? raw) {
    for (final q in values) {
      if (q.wire == raw) return q;
    }
    return null;
  }
}

/// Finished with: imported, rejected or archived.
bool isDone(InboxItem item) =>
    item.status == InboxStatus.imported || item.status == InboxStatus.rejected || item.status == InboxStatus.archived;

Map<InboxCategory, String> get categoryLabels => <InboxCategory, String>{
  InboxCategory.newLead: 'New lead',
  InboxCategory.existingMatter: '${terms.Matter} mail',
  InboxCategory.courtOrRegistry: 'Court or registry',
  InboxCategory.opposingCounsel: 'Other side',
  InboxCategory.internal: 'Internal',
  InboxCategory.spamOrPhishing: 'Spam or phishing',
  InboxCategory.newsletter: 'Newsletter',
  InboxCategory.other: 'Other',
  InboxCategory.unclassified: 'Not sorted',
};

/// The categories a lawyer can move an email to.
const choosableCategories = [
  InboxCategory.newLead,
  InboxCategory.existingMatter,
  InboxCategory.courtOrRegistry,
  InboxCategory.opposingCounsel,
  InboxCategory.internal,
  InboxCategory.spamOrPhishing,
  InboxCategory.newsletter,
  InboxCategory.other,
];

String categoryLabel(InboxCategory c) => categoryLabels[c] ?? 'Other';

/// How sure Lisa is that an email belongs to a matter.
String scoreWord(double s) => s >= 0.9 ? 'matches' : (s >= 0.6 ? 'likely' : 'possible');

/// "Urgent" or "Today", or null for mail that can wait.
(String, Tone)? urgencyLabel(int u) {
  if (u >= 3) return ('Urgent', Tone.blocked);
  if (u >= 2) return ('Today', Tone.judgment);
  return null;
}

String senderName(InboxItem item) {
  final name = item.fromName.trim();
  if (name.isNotEmpty) return name;
  return item.fromEmail.isNotEmpty ? item.fromEmail : 'Unknown sender';
}

String doneLabel(InboxStatus s) => switch (s) {
  InboxStatus.imported => 'Imported',
  InboxStatus.rejected => 'Rejected',
  _ => 'Archived',
};

String leadStatusLabel(LeadStatus s) => switch (s) {
  LeadStatus.fresh => 'New lead',
  LeadStatus.infoRequested => 'Waiting for information',
  LeadStatus.converted => 'Converted',
  _ => 'Not a fit',
};

DateTime _when(InboxItem i) => i.receivedAt ?? i.created ?? DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);

/// Most urgent first, then newest.
int byUrgency(InboxItem a, InboxItem b) {
  final u = b.urgency.compareTo(a.urgency);
  return u != 0 ? u : _when(b).compareTo(_when(a));
}

/// The open (not done) emails in each queue.
Map<Queue, int> openCounts(List<InboxItem> items) {
  final counts = {for (final q in Queue.values) q: 0};
  for (final i in items) {
    if (!isDone(i)) counts[Queue.of(i)] = counts[Queue.of(i)]! + 1;
  }
  return counts;
}

/// The queue to open with: the one asked for, else the first with something
/// waiting (leads first), else New leads.
Queue defaultQueue(Map<Queue, int> counts, Queue? asked) {
  if (asked != null) return asked;
  for (final q in Queue.values) {
    if ((counts[q] ?? 0) > 0) return q;
  }
  return Queue.leads;
}

/// The emails of [queue], open ones or (with [done]) finished ones, most urgent first.
List<InboxItem> queueItems(List<InboxItem> items, Queue queue, {required bool done}) =>
    [for (final i in items) if (Queue.of(i) == queue && isDone(i) == done) i]..sort(byUrgency);

/// One `lisa_jobs` row of kind `email_read`: Lisa reading an email.
class EmailReadJob {
  const EmailReadJob({required this.ref, required this.status, this.error = ''});

  factory EmailReadJob.fromRecord(RecordModel r) =>
      EmailReadJob(ref: r.getStringValue('ref'), status: r.getStringValue('status'), error: r.getStringValue('error'));

  final String ref;
  final String status;
  final String error;

  bool get running => status == 'queued' || status == 'running';
  bool get failed => status == 'failed';
}

/// Everything the Inbox list needs, as the web page loads it.
class InboxData {
  const InboxData({
    this.items = const [],
    this.mail,
    this.loaded = false,
    this.connectorsLoaded = false,
    this.error,
  });

  final List<InboxItem> items;

  /// The mailbox connection, when one is set up.
  final Connector? mail;
  final bool loaded;
  final bool connectorsLoaded;
  final Object? error;

  bool get loading => !loaded && error == null;

  /// The connection works and mail is coming in.
  bool get live => mail?.status == ConnectorStatus.active;

  /// "Outlook" or "Gmail", for "Open in" and "Save as draft in".
  String get vendorLabel => mail?.vendor == ConnectorVendor.microsoft ? 'Outlook' : 'Gmail';
}

LiveQuery inboxItemsQuery(String me) => LiveQuery('inbox_items', filter: 'user = "$me"', sort: '-received_at', perPage: 500);
const connectorsQuery = LiveQuery('connectors', sort: 'created');

/// The person's mailbox connection among [records] (their `connectors`), if any.
Connector? mailConnectorOf(List<RecordModel>? records) {
  for (final r in records ?? const <RecordModel>[]) {
    final c = Connector.fromRecord(r);
    if (c.has(ConnectorFeature.mail)) return c;
  }
  return null;
}

final inboxDataProvider = Provider.autoDispose<InboxData>((ref) {
  final me = ref.watch(meProvider.select((u) => u?.id));
  if (me == null) return const InboxData();
  final items = ref.watch(liveListProvider(inboxItemsQuery(me)));
  final conns = ref.watch(liveListProvider(connectorsQuery));
  final mail = mailConnectorOf(conns.value);
  final records = items.value;
  return InboxData(
    items: [for (final r in records ?? const <RecordModel>[]) InboxItem.fromRecord(r)],
    mail: mail,
    loaded: records != null,
    connectorsLoaded: conns.hasValue || conns.hasError,
    error: records == null && items.hasError ? items.error : null,
  );
});

/// The writes the Inbox makes, through `/api/os/*`.
final inboxActionsProvider = Provider<InboxActions>((ref) => InboxActions(ref.read(osApiProvider)));

class InboxActions {
  InboxActions(this._api);

  final OsApi _api;

  /// `POST /api/os/inbox/:id`: one action on one email (the route lists the bodies).
  Future<Map<String, dynamic>> email(String id, Map<String, Object?> body) async {
    final r = await _api.post<Object?>('/inbox/${Uri.encodeComponent(id)}', body);
    return r is Map<String, dynamic> ? r : const {};
  }

  /// `POST /api/os/leads/:id`: reject, info_requested, converted or reopen.
  Future<void> lead(String id, String action) => _api.post<Object?>('/leads/${Uri.encodeComponent(id)}', {'action': action});
}
