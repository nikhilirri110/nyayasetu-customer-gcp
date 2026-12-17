import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/platform_only_screen.dart' show webLauncherProvider;
import '../../app/routes.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/decision_bar.dart';
import '../../ui/error_state.dart';
import '../../ui/external_link.dart';
import '../../ui/pill.dart';
import '../../ui/severity_badge.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../ui/verified_mark.dart';
import '../../app/theme/spacing.dart';
import 'evidence_data.dart';
import 'source_viewer.dart';

/// "Show me why": what a citation stands on. The quote, where in the document it
/// came from, how it was checked, who has reviewed it, and the way into the
/// source text at that place. The web's evidence drawer, as a phone sheet.
abstract final class EvidenceSheet {
  /// Opens the sheet over everything, tab bar included.
  static Future<void> show(BuildContext context, String evidenceId) {
    // The sheet lives under the app's navigator; give it the providers of the place it was opened from.
    final scope = ProviderScope.containerOf(context);
    return showModalBottomSheet<void>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      enableDrag: true,
      builder: (sheet) => UncontrolledProviderScope(
        container: scope,
        child: SizedBox(
          height: MediaQuery.sizeOf(sheet).height * 0.9,
          child: EvidencePanel(evidenceId: evidenceId, onClose: () => Navigator.of(sheet).pop()),
        ),
      ),
    );
  }
}

/// The content of the sheet. Evidence opened from "All support" stacks, so Back
/// returns to what was being read.
class EvidencePanel extends ConsumerStatefulWidget {
  const EvidencePanel({super.key, required this.evidenceId, required this.onClose});

  final String evidenceId;
  final VoidCallback onClose;

  @override
  ConsumerState<EvidencePanel> createState() => _EvidencePanelState();
}

class _EvidencePanelState extends ConsumerState<EvidencePanel> {
  late final List<String> _stack = [widget.evidenceId];

  /// What the server just said the review mark is, until the live record agrees.
  bool? _reviewed;

  String get _id => _stack.last;

  void _go(String id) => setState(() {
    _stack.add(id);
    _reviewed = null;
  });

  void _back() => setState(() {
    _stack.removeLast();
    _reviewed = null;
  });

  Future<void> _toggleReview(Evidence ev) async {
    final res = await ref.read(osApiProvider).post<Map<String, dynamic>>('/evidence/${Uri.encodeComponent(ev.id)}', null);
    final reviewed = res['human_reviewed'] == true;
    if (!mounted) return;
    setState(() => _reviewed = reviewed);
    AppToast.show(context, reviewed ? 'Marked as reviewed by you' : 'Review cleared', tone: ToastTone.success);
  }

  Widget _bar(BuildContext context, Evidence ev, bool reviewed) {
    final verification = describeVerification(ev);
    final canOpenSource = isDocumentEvidence(ev) && ev.source.isNotEmpty;
    final placed = ev.end > ev.start;
    return DecisionBar(
      key: ValueKey('bar-${ev.id}'),
      actions: [
        if (canOpenSource)
          DecisionAction(
            label: 'Open source',
            kind: DecisionKind.secondary,
            onPressed: () async => SourceViewer.show(
              context,
              sourceId: ev.source,
              start: placed ? ev.start : -1,
              end: placed ? ev.end : -1,
              label: ev.locator,
              status: verification.short,
              tone: switch (verification.tone) {
                Tone.ok => Tone.ok,
                Tone.blocked => Tone.blocked,
                _ => Tone.judgment,
              },
            ),
          ),
        DecisionAction(
          label: reviewed ? 'Clear my review' : 'Mark reviewed',
          kind: reviewed ? DecisionKind.secondary : DecisionKind.primary,
          onPressed: () => _toggleReview(ev),
          onError: (e) =>
              AppToast.show(context, e is ApiError ? e.message : 'Could not save the review. Try again.', tone: ToastTone.error),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final evidence = ref.watch(evidenceProvider(_id));
    // The live record caught up with what the server said: stop overriding it.
    ref.listen(evidenceProvider(_id), (_, next) {
      final ev = next.value;
      if (ev != null && _reviewed != null && ev.humanReviewed == _reviewed) setState(() => _reviewed = null);
    });
    final loaded = evidence.value;
    return Scaffold(
      backgroundColor: Colors.transparent,
      // The review and source buttons: in the scaffold's own bottom bar, so a toast sits above them.
      bottomNavigationBar: loaded == null ? null : _bar(context, loaded, _reviewed ?? loaded.humanReviewed),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: evidence.when(
              loading: () => _Frame(onClose: widget.onClose, onBack: _stack.length > 1 ? _back : null, child: const _Loading()),
              error: (e, _) => _Frame(
                onClose: widget.onClose,
                onBack: _stack.length > 1 ? _back : null,
                child: switch (e) {
                  ApiError(isForbidden: true) => const ErrorState.noAccess(),
                  ApiError(isNotFound: true) => const ErrorState.removed(),
                  _ => ErrorState(
                    title: 'Could not load the evidence',
                    message: e is ApiError ? e.message : null,
                    onRetry: () => ref.invalidate(evidenceProvider(_id)),
                  ),
                },
              ),
              data: (ev) => _Loaded(
                key: ValueKey(ev.id),
                evidence: ev,
                reviewed: _reviewed ?? ev.humanReviewed,
                onClose: widget.onClose,
                onBack: _stack.length > 1 ? _back : null,
                onNavigate: _go,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Close (and Back) above whatever the sheet is showing.
class _Frame extends StatelessWidget {
  const _Frame({required this.child, required this.onClose, this.onBack, this.header});

  final Widget child;
  final VoidCallback onClose;
  final VoidCallback? onBack;
  final Widget? header;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 0, 4, 0),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (onBack != null)
                TextButton.icon(
                  onPressed: onBack,
                  icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 15),
                  label: const Text('Back'),
                  style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                ),
              Expanded(child: header ?? const SizedBox(height: kMinTouchTarget)),
              IconButton(
                tooltip: 'Close',
                onPressed: onClose,
                icon: const Icon(Icons.close_rounded),
                constraints: const BoxConstraints(minWidth: kMinTouchTarget, minHeight: kMinTouchTarget),
              ),
            ],
          ),
        ),
        Expanded(child: child),
      ],
    );
  }
}

class _Loading extends StatelessWidget {
  const _Loading();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading the evidence',
      liveRegion: true,
      child: const Padding(
        padding: EdgeInsets.fromLTRB(20, 8, 20, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Skeleton(width: 220, height: 20),
            SizedBox(height: 18),
            Skeleton(height: 96, radius: 12),
            SizedBox(height: 18),
            Skeleton(height: 14),
            SizedBox(height: Space.x3),
            Skeleton(width: 260, height: 14),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------

class _Loaded extends ConsumerWidget {
  const _Loaded({
    super.key,
    required this.evidence,
    required this.reviewed,
    required this.onClose,
    required this.onBack,
    required this.onNavigate,
  });

  final Evidence evidence;
  final bool reviewed;
  final VoidCallback onClose;
  final VoidCallback? onBack;
  final void Function(String id) onNavigate;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final ev = evidence;
    final doc = isDocumentEvidence(ev);
    final issue = ev.issue.isEmpty ? null : ref.watch(evidenceIssueProvider(ev.issue)).value;
    final source = ev.source.isEmpty ? null : ref.watch(sourceRecordProvider(ev.source)).value;
    final siblings = ev.issue.isEmpty ? const <Evidence>[] : (ref.watch(issueEvidenceProvider(ev.issue)).value ?? const <Evidence>[]);
    final me = ref.watch(meProvider);
    final reviewerId = ev.reviewedBy;
    final reviewerName = ref.watch(personNameProvider(reviewerId));
    final site = ref.watch(siteProvider);
    final verification = describeVerification(ev);
    final isMine = reviewed && !ev.humanReviewed; // just marked here, record not updated yet
    final reviewer = isMine ? (me?.name ?? '') : (reviewed ? reviewerName : '');
    final title = issue != null && issue.title.trim().isNotEmpty
        ? dedash(issue.title)
        : (ev.citation.isNotEmpty
              ? ev.citation
              : (source?.displayName.isNotEmpty ?? false)
              ? dedash(source!.displayName)
              : 'Evidence');
    return _Frame(
      onClose: onClose,
      onBack: onBack,
      header: Padding(
        padding: const EdgeInsets.only(left: 8, top: 6),
        child: Semantics(
          header: true,
          child: Text(title, style: text.title.copyWith(fontSize: 19), maxLines: 3, overflow: TextOverflow.ellipsis),
        ),
      ),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
        children: [
          _Where(evidence: ev, source: source),
          const SizedBox(height: 14),
          _QuoteCard(evidence: ev, verification: verification, doc: doc),
          const SizedBox(height: 20),
          const _SectionLabel('Status'),
          _StatusCard(
            verification: verification,
            evidence: ev,
            doc: doc,
            reviewed: reviewed,
            reviewer: reviewer,
            site: site,
            reviewedAt: isMine ? DateTime.now().toUtc() : ev.reviewedAt,
          ),
          if (issue != null) ...[
            const SizedBox(height: 20),
            const _SectionLabel('Issue'),
            _IssueBlock(issue: issue),
            if (issue.council != null || issue.supportCheck != null) ...[
              const SizedBox(height: 20),
              const _SectionLabel('Second review'),
              _Card(
                children: [
                  if (issue.council != null) _CouncilBlock(council: issue.council!),
                  if (issue.supportCheck != null) _SupportCheckBlock(check: issue.supportCheck!),
                ],
              ),
            ],
          ],
          const SizedBox(height: 20),
          const _SectionLabel('Provenance'),
          _Provenance(evidence: ev, source: source, doc: doc),
          if ((ev.matter.isNotEmpty || (source?.matter.isNotEmpty ?? false)))
            _AuditLink(matterId: ev.matter.isNotEmpty ? ev.matter : source!.matter, onClose: onClose),
          if (siblings.length > 1) ...[
            const SizedBox(height: 20),
            _SectionLabel('All support · ${siblings.length}'),
            _Siblings(siblings: siblings, currentId: ev.id, onTap: onNavigate),
          ],
        ],
      ),
    );
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel(this.label);

  final String label;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Semantics(header: true, child: Text(label.toUpperCase(), style: AppText.of(context).section)),
  );
}

/// The document, the place in it, and the page.
class _Where extends StatelessWidget {
  const _Where({required this.evidence, required this.source});

  final Evidence evidence;
  final Source? source;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final ev = evidence;
    final name = source == null
        ? (ev.court.isNotEmpty
              ? ev.court
              : (ev.authorityType == AuthorityType.modelInference ? 'Lisa analysis' : (ev.citation.isNotEmpty ? 'External authority' : '')))
        : dedash(source!.displayName);
    if (name.isEmpty && ev.locator.isEmpty) return const SizedBox.shrink();
    return Wrap(
      spacing: 8,
      runSpacing: 4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        if (name.isNotEmpty)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (source != null) ...[Icon(Icons.description_outlined, size: 15, color: status.mutedFg), const SizedBox(width: 4)],
              Flexible(
                child: Text(name, style: text.meta.copyWith(fontSize: 13.5), maxLines: 2, overflow: TextOverflow.ellipsis),
              ),
            ],
          ),
        if (ev.locator.isNotEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
            decoration: BoxDecoration(color: status.muted, borderRadius: BorderRadius.circular(4)),
            child: Text(dedash(ev.locator), style: text.mono.copyWith(fontSize: 12)),
          ),
        if (ev.page > 0) Text('p. ${ev.page}', style: text.meta.copyWith(fontSize: 13.5)),
      ],
    );
  }
}

Tone _authorityTone(AuthorityType t) => switch (t) {
  AuthorityType.modelInference => Tone.judgment,
  AuthorityType.clientDocument || AuthorityType.unknown => Tone.muted,
  _ => Tone.primary,
};

IconData _authorityIcon(AuthorityType t) => switch (t) {
  AuthorityType.clientDocument => Icons.description_outlined,
  AuthorityType.firmPrecedent => Icons.bookmark_border_rounded,
  AuthorityType.primaryAuthority => Icons.gavel_rounded,
  AuthorityType.persuasiveAuthority => Icons.balance_rounded,
  AuthorityType.secondarySource => Icons.menu_book_outlined,
  AuthorityType.modelInference => Icons.auto_awesome_outlined,
  AuthorityType.unknown => Icons.description_outlined,
};

/// The kind of support (matter evidence, primary authority, Lisa's own analysis).
class AuthorityChip extends StatelessWidget {
  const AuthorityChip({super.key, required this.type});

  final AuthorityType type;

  @override
  Widget build(BuildContext context) => Pill(label: type.label, tone: _authorityTone(type), icon: _authorityIcon(type));
}

/// The quoted words, with the mark that says whether they were found in the source.
class _QuoteCard extends ConsumerWidget {
  const _QuoteCard({required this.evidence, required this.verification, required this.doc});

  final Evidence evidence;
  final VerificationView verification;
  final bool doc;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final ev = evidence;
    final quote = dedash(ev.quote).trim();
    final service = serviceName(ev.url);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: status.paper,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: status.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              AuthorityChip(type: ev.authorityType),
              if (doc) VerifiedMark(match: ev.match.wire, verified: ev.verified),
            ],
          ),
          if (ev.authorityType == AuthorityType.modelInference) ...[
            const SizedBox(height: Space.x3),
            Text(
              'Lisa’s analysis, not authority. Verify before relying.',
              style: text.body.copyWith(fontSize: 14, color: status.judgment).weight(500),
            ),
          ],
          const SizedBox(height: Space.stack),
          if (quote.isEmpty)
            Text('No quotation was kept for this citation.', style: text.meta.copyWith(fontSize: 14))
          else
            Semantics(
              label: 'Quotation: $quote',
              child: ExcludeSemantics(child: Text('“$quote”', style: text.title.copyWith(fontSize: 17, height: 1.5))),
            ),
          if (!doc && ev.citation.isNotEmpty) ...[
            const SizedBox(height: Space.x3),
            Text(dedash(ev.citation), style: text.meta.copyWith(fontSize: 13.5)),
          ],
          if (!doc && ev.url.isNotEmpty)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () =>
                    openExternalLink(context, ev.url, siteBase: ref.read(siteProvider).baseUrl, launch: ref.read(webLauncherProvider)),
                icon: const Icon(Icons.open_in_new_rounded, size: 16),
                label: Text('Open on $service'),
                style: TextButton.styleFrom(
                  minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
                  padding: const EdgeInsets.only(right: 8),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _StatusCard extends StatelessWidget {
  const _StatusCard({
    required this.verification,
    required this.evidence,
    required this.doc,
    required this.reviewed,
    required this.reviewer,
    required this.site,
    required this.reviewedAt,
  });

  final VerificationView verification;
  final Evidence evidence;
  final bool doc;
  final bool reviewed;
  final String reviewer;
  final Site site;
  final DateTime? reviewedAt;

  @override
  Widget build(BuildContext context) {
    final v = verification;
    final lawyer = lawyerWord(site, capital: true);
    final note = evidence.note;
    return _Card(
      children: [
        _StatusRow(
          icon: v.icon,
          tone: v.tone,
          title: v.title,
          body: [v.body, if (doc && note.isNotEmpty && note != 'Supporting provision') dedash(note), if (v.caveat != null) v.caveat!],
          captionLast: v.caveat != null,
        ),
        _StatusRow(
          icon: reviewed ? Icons.how_to_reg_outlined : Icons.radio_button_unchecked_rounded,
          tone: reviewed ? Tone.ok : Tone.muted,
          title: reviewed ? '$lawyer review complete' : '$lawyer review pending',
          body: [
            reviewed
                ? 'Marked reviewed${reviewer.isEmpty ? '' : ' by $reviewer'}${reviewedAt == null ? '' : ', ${dateTime(reviewedAt!.toIso8601String())}'}. A person’s judgment, recorded in the audit trail.'
                : 'No one has marked this evidence as reviewed yet.',
          ],
        ),
      ],
    );
  }
}

class _Card extends StatelessWidget {
  const _Card({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final divider = StatusColors.of(context).border;
    return Container(
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerLowest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: divider),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < children.length; i++) ...[if (i > 0) Divider(height: 1, color: divider), children[i]],
        ],
      ),
    );
  }
}

class _StatusRow extends StatelessWidget {
  const _StatusRow({required this.icon, required this.tone, required this.title, required this.body, this.captionLast = false});

  final IconData icon;
  final Tone tone;
  final String title;
  final List<String> body;

  /// The last paragraph is a quiet caveat.
  final bool captionLast;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final colors = ToneColors.of(context, tone);
    final muted = tone == Tone.muted;
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: ExcludeSemantics(child: Icon(icon, size: 18, color: colors.foreground)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: text.body.copyWith(color: muted ? null : colors.foreground).weight(500)),
                for (var i = 0; i < body.length; i++) ...[
                  const SizedBox(height: 4),
                  Text(
                    body[i],
                    style: text.body.copyWith(
                      fontSize: 14,
                      height: 1.4,
                      color: captionLast && i == body.length - 1 ? text.meta.color : text.body.color?.withValues(alpha: 0.82),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _IssueBlock extends StatefulWidget {
  const _IssueBlock({required this.issue});

  final Issue issue;

  @override
  State<_IssueBlock> createState() => _IssueBlockState();
}

class _IssueBlockState extends State<_IssueBlock> {
  var _more = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final i = widget.issue;
    final description = dedash(i.description).trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SeverityBadge(severity: i.severity),
            if (i.consentRequired == ConsentRequired.yes || i.consentRequired == ConsentRequired.ambiguous)
              Pill(
                label: i.consentRequired == ConsentRequired.yes ? 'Consent: yes' : 'Consent: ambiguous',
                tone: i.consentRequired == ConsentRequired.yes ? Tone.blocked : Tone.judgment,
              ),
          ],
        ),
        if (description.isNotEmpty) ...[
          const SizedBox(height: Space.x3),
          Text(
            description,
            style: text.body.copyWith(fontSize: 14.5, height: 1.45),
            maxLines: _more ? null : 4,
            overflow: _more ? null : TextOverflow.ellipsis,
          ),
          if (description.length > 180)
            TextButton(
              onPressed: () => setState(() => _more = !_more),
              style: TextButton.styleFrom(
                minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
                padding: EdgeInsets.zero,
                alignment: Alignment.centerLeft,
              ),
              child: Text(_more ? 'Show less' : 'Show more'),
            ),
        ],
      ],
    );
  }
}

class _CouncilBlock extends StatelessWidget {
  const _CouncilBlock({required this.council});

  final CouncilReview council;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = council;
    // The web's panel lines: each reviewer when there were two, else the one model.
    final panel = c.panel.length > 1;
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text('Council second review', style: text.body.weight(500)),
              Pill(label: councilLabel(c), tone: c.verdict == CouncilVerdict.confirmed && !c.split ? Tone.muted : Tone.judgment),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            '${councilMeaning(c)} This is a model’s review, not a lawyer’s.',
            style: text.body.copyWith(fontSize: 14, height: 1.4, color: text.body.color?.withValues(alpha: 0.82)),
          ),
          if (c.note.trim().isNotEmpty) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.only(left: 12),
              decoration: BoxDecoration(
                border: Border(left: BorderSide(color: status.border, width: 2)),
              ),
              child: Text(dedash(c.note.trim()), style: text.body.copyWith(fontSize: 14, height: 1.4)),
            ),
          ],
          if (panel) ...[
            const SizedBox(height: 8),
            for (var i = 0; i < c.panel.length; i++)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: 'Reviewer ${i + 1}', style: text.meta.copyWith(fontSize: 13).weight(500)),
                      if (c.panel[i].model.isNotEmpty)
                        TextSpan(
                          text: ' (${c.panel[i].model})',
                          style: text.mono.copyWith(fontSize: 12, color: status.mutedFg),
                        ),
                      TextSpan(text: ': ${c.panel[i].verdict}, consent ${c.panel[i].consentRequired}'),
                    ],
                  ),
                  style: text.meta.copyWith(fontSize: 13),
                ),
              ),
          ] else if (c.model.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text('Reviewer model: ${c.model}', style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
          ],
        ],
      ),
    );
  }
}

/// The web's "Automated support check": the model's answer on whether the quoted
/// passage on its own supports the conclusion, and whether it went to the Council.
class _SupportCheckBlock extends StatelessWidget {
  const _SupportCheckBlock({required this.check});

  final SupportCheck check;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final body = text.body.copyWith(fontSize: 14, height: 1.4);
    final yes = check.supportsYes;
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.balance_rounded, size: 16, color: status.mutedFg),
              const SizedBox(width: 6),
              Text('Automated support check', style: text.body.weight(500)),
            ],
          ),
          const SizedBox(height: 6),
          Text.rich(
            TextSpan(
              children: [
                const TextSpan(text: 'Does the quoted passage, on its own, support the conclusion? Model answer: '),
                TextSpan(text: check.supports.isEmpty ? 'no answer' : check.supports, style: body.weight(500)),
                if (yes != null) TextSpan(text: ' (model probability for \u201Cyes\u201D: ${(yes * 100).round()}%)'),
                if (check.consent.isNotEmpty) ...[
                  const TextSpan(text: '. Consent reading: '),
                  TextSpan(text: check.consent, style: body.weight(500)),
                ],
                const TextSpan(text: '.'),
              ],
            ),
            style: body,
          ),
          const SizedBox(height: 4),
          Text(
            '${check.escalate ? 'Escalated to the Council: ${check.reason}.' : 'Not escalated: consistent with Lisa\u2019s conclusion.'} A model\u2019s estimate of textual support, not legal confidence.',
            style: text.meta.copyWith(fontSize: 13),
          ),
        ],
      ),
    );
  }
}

class _Provenance extends StatelessWidget {
  const _Provenance({required this.evidence, required this.source, required this.doc});

  final Evidence evidence;
  final Source? source;
  final bool doc;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final ev = evidence;
    final s = source;
    final items = <(String, String)>[];
    if (doc) {
      if (s != null) items.add(('Document', dedash(s.displayName)));
      if (ev.locator.isNotEmpty) items.add(('Clause', dedash(ev.locator)));
      if (ev.page > 0) items.add(('Page', '${ev.page}'));
      if (s != null) {
        final received = s.receivedAt == null ? '' : ' · ${shortDate(s.receivedAt!.toIso8601String())}';
        final taken = ev.version.isNotEmpty && s.version.isNotEmpty && ev.version != s.version ? '\nQuote taken from v${ev.version}' : '';
        items.add(('Version', 'v${s.version.isEmpty ? '1' : s.version}$received$taken'));
      }
      items.add((
        'Type',
        ev.authorityType == AuthorityType.firmPrecedent
            ? 'Client playbook'
            : (s?.origin == SourceOrigin.email ? 'Correspondence' : 'Client document'),
      ));
      if (ev.end > ev.start) items.add(('Characters', '${_group(ev.start)} to ${_group(ev.end)}'));
    } else {
      if (ev.citation.isNotEmpty) items.add(('Citation', dedash(ev.citation)));
      if (ev.court.isNotEmpty) items.add(('Court', ev.court));
      if (ev.locator.isNotEmpty) items.add(('Locator', ev.locator));
      if (ev.url.isNotEmpty) items.add(('Service', serviceName(ev.url)));
      if (ev.note.isNotEmpty) items.add(('Relevance', dedash(ev.note)));
    }
    if (items.isEmpty) return Text('Nothing more is recorded for this evidence.', style: text.meta);
    return _Card(
      children: [
        for (final (label, value) in items)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(width: 92, child: Text(label, style: text.meta.copyWith(fontSize: 13.5))),
                Expanded(child: Text(value, style: text.body.copyWith(fontSize: 14.5, height: 1.35))),
              ],
            ),
          ),
      ],
    );
  }

  static String _group(int n) => n.toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (m) => ',');
}

class _AuditLink extends StatelessWidget {
  const _AuditLink({required this.matterId, required this.onClose});

  final String matterId;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final router = GoRouter.maybeOf(context);
    if (router == null) return const SizedBox.shrink();
    return Align(
      alignment: Alignment.centerLeft,
      child: TextButton.icon(
        onPressed: () {
          onClose();
          router.push(AppRoutes.matter(matterId, tab: 'activity'));
        },
        icon: const Icon(Icons.history_rounded, size: 16),
        label: Text('Open the ${terms.matter} audit trail'),
        style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: const EdgeInsets.only(right: 8)),
      ),
    );
  }
}

class _Siblings extends StatelessWidget {
  const _Siblings({required this.siblings, required this.currentId, required this.onTap});

  final List<Evidence> siblings;
  final String currentId;
  final void Function(String id) onTap;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return _Card(
      children: [
        for (final s in siblings)
          Semantics(
            button: s.id != currentId,
            selected: s.id == currentId,
            child: InkWell(
              onTap: s.id == currentId ? null : () => onTap(s.id),
              child: Container(
                constraints: const BoxConstraints(minHeight: 56),
                color: s.id == currentId ? Theme.of(context).colorScheme.primary.withValues(alpha: 0.07) : null,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      children: [
                        AuthorityChip(type: s.authorityType),
                        if (isDocumentEvidence(s)) VerifiedMark(compact: true, match: s.match.wire, verified: s.verified),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      dedash(s.citation.isNotEmpty ? s.citation : (s.locator.isNotEmpty ? s.locator : 'Source')),
                      style: text.body.copyWith(fontSize: 14.5).weight(500),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(
                      '“${dedash(s.quote)}”',
                      style: text.title.copyWith(fontSize: 14, color: status.mutedFg),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}
