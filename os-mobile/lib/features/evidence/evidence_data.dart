import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/api/api_error.dart';
import '../../core/pb/live.dart';
import '../../core/pb/pb_client.dart';
import '../../core/session.dart';
import '../../core/site.dart';
import '../../data/models.dart';
import '../../ui/tone.dart';

// ---------------------------------------------------------------------------
// What the evidence sheet and the source viewer read: the same records as the
// web's evidence drawer (components/os/evidence-drawer.tsx), through PocketBase
// as the signed-in person.
// ---------------------------------------------------------------------------

String _quoted(String id) => '"${id.replaceAll(r'\', r'\\').replaceAll('"', r'\"')}"';

/// One evidence record, live (the review mark changes under it).
final evidenceProvider = Provider.autoDispose.family<AsyncValue<Evidence>, String>(
  (ref, id) => ref.watch(liveRecordProvider(LiveRecordQuery('evidence', id))).whenData(Evidence.fromRecord),
);

final evidenceIssueProvider = Provider.autoDispose.family<AsyncValue<Issue>, String>(
  (ref, id) => ref.watch(liveRecordProvider(LiveRecordQuery('issues', id))).whenData(Issue.fromRecord),
);

/// Everything that supports one issue, oldest first.
final issueEvidenceProvider = Provider.autoDispose.family<AsyncValue<List<Evidence>>, String>((ref, issueId) {
  final q = LiveQuery('evidence', filter: 'issue = ${_quoted(issueId)}', sort: 'created', perPage: 100);
  return ref.watch(liveListProvider(q)).whenData((rows) => [for (final r in rows) Evidence.fromRecord(r)]);
});

final sourceRecordProvider = Provider.autoDispose.family<AsyncValue<Source>, String>(
  (ref, id) => ref.watch(liveRecordProvider(LiveRecordQuery('sources', id))).whenData(Source.fromRecord),
);

/// A person's name, for "Reviewed by". Empty until it loads, or when it cannot.
final personNameProvider = Provider.autoDispose.family<String, String>((ref, userId) {
  if (userId.isEmpty) return '';
  final record = ref.watch(liveRecordProvider(LiveRecordQuery('users', userId, fields: 'id,name'))).value;
  return record == null ? '' : record.getStringValue('name');
});

/// A document's extracted text, read once. It is not a live query: the text can
/// run to hundreds of thousands of characters, so it is neither kept on the phone
/// nor fetched again for every change to the document. Null when the document
/// has no text yet (it is still being read, or it failed).
final sourceTextProvider = FutureProvider.autoDispose.family<SourceText?, String>((ref, sourceId) async {
  final pb = ref.watch(pbProvider);
  final session = ref.watch(sessionProvider);
  if (!await session.ensureReady()) {
    throw const ApiError(ApiErrorKind.unauthorized, ApiError.sessionEndedMessage, status: 401);
  }
  try {
    final record = await pb.collection('source_texts').getFirstListItem('source = ${_quoted(sourceId)}');
    return SourceText.fromRecord(record);
  } on ClientException catch (e) {
    if (e.statusCode == 404) return null;
    throw apiErrorFromClient(e);
  }
}, retry: (_, _) => null);

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/// "Attorney" on the US site, "Lawyer" on the India site (the web's `lawyerWord`).
String lawyerWord(Site site, {bool capital = false}) {
  final word = site == Site.india ? 'lawyer' : 'attorney';
  return capital ? '${word[0].toUpperCase()}${word.substring(1)}' : word;
}

/// Name of the service an authority's address points at, for "Open on ...".
String serviceName(String url) {
  final host = Uri.tryParse(url)?.host.toLowerCase() ?? '';
  const known = {
    'courtlistener.com': 'CourtListener',
    'ecfr.gov': 'eCFR',
    'indiankanoon.org': 'Indian Kanoon',
    'indiacode.nic.in': 'India Code',
  };
  for (final e in known.entries) {
    if (host == e.key || host.endsWith('.${e.key}')) return e.value;
  }
  final plain = host.startsWith('www.') ? host.substring(4) : host;
  return plain.isEmpty ? 'Source' : plain;
}

/// A matter document or a firm precedent: the quote is checked against stored text.
bool isDocumentEvidence(Evidence e) => e.authorityType == AuthorityType.clientDocument || e.authorityType == AuthorityType.firmPrecedent;

/// What the stored verification fields establish, each as a plain statement.
/// For matter documents this is the check by code that the quote is in the
/// stored document (`match` and `verified`); it says nothing about whether
/// Lisa read the passage correctly.
class VerificationView {
  const VerificationView({
    required this.title,
    required this.short,
    required this.body,
    required this.tone,
    required this.icon,
    this.caveat,
  });

  final String title;

  /// One line for a status strip.
  final String short;
  final String body;
  final String? caveat;
  final Tone tone;
  final IconData icon;
}

VerificationView describeVerification(Evidence ev) {
  const caveat = 'This checks the quoted words only. It does not confirm that the interpretation is legally correct.';
  if (isDocumentEvidence(ev)) {
    if (!ev.verified || ev.match == EvidenceMatch.unverified) {
      return const VerificationView(
        title: 'Quote not found in source',
        short: 'Quote not found in source',
        tone: Tone.blocked,
        icon: Icons.gpp_maybe_outlined,
        body: 'The citation check could not find this quotation in the stored document version, so it is excluded from work product.',
      );
    }
    if (ev.match == EvidenceMatch.fuzzy) {
      return const VerificationView(
        title: 'Quote matched to source, not word for word',
        short: 'Near-verbatim match to source',
        tone: Tone.judgment,
        icon: Icons.verified_user_outlined,
        caveat: caveat,
        body: 'Found in the stored document with minor wording differences or omitted passages. Compare it with the highlighted text.',
      );
    }
    final exact = ev.match == EvidenceMatch.exact;
    return VerificationView(
      title: 'Quote verified against source',
      short: exact ? 'Quote verified against source: exact match' : 'Quote verified against source: typographic differences only',
      tone: Tone.ok,
      icon: Icons.verified_user_outlined,
      caveat: caveat,
      body: exact
          ? 'The quotation appears word for word in the stored document version.'
          : 'The quotation appears in the stored document version, ignoring quotation marks, dashes, spacing and case.',
    );
  }
  if (ev.authorityType == AuthorityType.modelInference) {
    return const VerificationView(
      title: 'Not verified: Lisa’s analysis',
      short: 'Lisa analysis, not verified',
      tone: Tone.judgment,
      icon: Icons.auto_awesome_outlined,
      body: 'This is Lisa’s own reasoning, not a source. Verify before relying on it.',
    );
  }
  final service = serviceName(ev.url);
  return VerificationView(
    title: ev.verified ? 'Citation retrieved from $service' : 'Citation not verified',
    short: ev.verified ? 'Citation retrieved from the research service' : 'Citation not verified',
    tone: ev.verified ? Tone.primary : Tone.judgment,
    icon: Icons.menu_book_outlined,
    body: ev.verified
        ? 'This record came from the research service itself, not from a model’s memory. The excerpt is the service’s snippet; open the source to read it in context.'
        : 'This citation has not been checked against a research service.',
    caveat: 'Retrieval confirms the authority exists. It does not confirm that it supports the conclusion.',
  );
}

/// The Council's heading, as the web words it: a split review is its own thing,
/// not "confirmed".
String councilLabel(CouncilReview c) =>
    c.split ? 'Council reviewers disagree' : (c.verdict == CouncilVerdict.unknown ? 'Council review' : 'Council ${c.verdict.wire}');

/// What the second review means, in a sentence (the web's `COUNCIL_MEANING`).
String councilMeaning(CouncilReview c) {
  if (c.split) {
    return 'Two independent council reviewers re-read the source and reached different conclusions, so the result is recorded as disputed. A lawyer needs to decide.';
  }
  return switch (c.verdict) {
    CouncilVerdict.confirmed => 'An independent council reviewer re-read the source and reached the same conclusion as Lisa.',
    CouncilVerdict.revised => 'An independent council reviewer re-read the source and changed the severity or consent reading. The issue now shows the reviewer’s values.',
    CouncilVerdict.disputed =>
      'An independent council reviewer re-read the source and disagrees with Lisa’s conclusion. A lawyer needs to decide.',
    CouncilVerdict.unknown => 'A second, independent review of this issue is on record.',
  };
}
