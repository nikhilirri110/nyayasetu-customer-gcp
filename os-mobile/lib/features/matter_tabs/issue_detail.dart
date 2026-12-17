import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/lisa_text.dart' show cleanRefs;
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/decision_bar.dart';
import '../../ui/error_state.dart';
import '../../ui/pill.dart';
import '../../ui/severity_badge.dart';
import '../../ui/sheet.dart';
import '../../ui/list_row.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../ui/verified_mark.dart';
import '../../app/theme/spacing.dart';
import '../evidence/evidence_data.dart';
import '../evidence/evidence_sheet.dart';
import '../matters/matter_controller.dart' show matterProvider;
import 'issue_bits.dart';
import 'matter_tab_data.dart';
import 'tab_kit.dart';

/// One issue: Lisa's analysis, the playbook against the contract, the readings,
/// the second review and the evidence, then the lawyer's call (resolve, accept
/// the risk, dismiss, reopen, assign). The web's issue panel, as a screen.
class IssueDetail extends ConsumerStatefulWidget {
  const IssueDetail({super.key, required this.matterId, required this.issueId});

  final String matterId;
  final String issueId;

  /// Opens the issue over everything, tab bar included.
  static Future<void> show(BuildContext context, {required String matterId, required String issueId}) {
    final scope = ProviderScope.containerOf(context);
    return Navigator.of(context, rootNavigator: true).push(
      MaterialPageRoute<void>(
        builder: (_) => UncontrolledProviderScope(
          container: scope,
          child: IssueDetail(matterId: matterId, issueId: issueId),
        ),
      ),
    );
  }

  @override
  ConsumerState<IssueDetail> createState() => _IssueDetailState();
}

class _IssueDetailState extends ConsumerState<IssueDetail> with WidgetsBindingObserver {
  /// The decision field with its error line, to scroll the whole of it into view.
  final _fieldBox = GlobalKey();
  final _decision = TextEditingController();
  final _field = FocusNode();
  String? _reading;
  String? _error;
  var _busy = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _decision.dispose();
    _field.dispose();
    super.dispose();
  }

  /// The keyboard opening (or closing) moves the field: keep its error in view.
  @override
  void didChangeMetrics() {
    if (_error != null && _field.hasFocus) _revealError();
  }

  /// Scrolls the decision field, error line included, above the pinned bar.
  void _revealError() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final box = _fieldBox.currentContext;
      if (!mounted || box == null) return;
      Scrollable.ensureVisible(box, alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtEnd);
    });
  }

  OsApi get _api => ref.read(osApiProvider);

  /// Sends one judgment. The bar and the buttons stay off while it is in flight.
  Future<void> _post(String action, String done, {String? assignee}) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await issueAction(
        _api,
        widget.issueId,
        action,
        resolution: action == 'reopen' || action == 'assign' ? '' : _decision.text.trim(),
        reading: action == 'resolve' || action == 'accept' ? _reading : null,
        assignee: assignee,
      );
      if (!mounted) return;
      if (action != 'assign') {
        _decision.clear();
        _reading = null;
      }
      AppToast.show(context, done, tone: ToastTone.success);
    } catch (e) {
      // The server's words, under the field and in a toast (the field may be scrolled away).
      if (mounted) {
        setState(() => _error = failureText(e));
        showFailure(context, e);
        _revealError();
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resolve() async {
    if (_decision.text.trim().isEmpty && (_reading ?? '').isEmpty) {
      setState(() => _error = 'Write down the decision, or adopt one of the readings, before resolving.');
      _field.requestFocus();
      _revealError();
      return;
    }
    await _post('resolve', 'Decision recorded. Lisa will carry it forward.');
  }

  Future<void> _assign(Matter? matter) async {
    final team = matter?.team ?? const <String>[];
    if (team.isEmpty) {
      AppToast.show(context, 'No one is on the ${terms.matter} team yet.');
      return;
    }
    final who = await AppSheet.show<String>(
      context,
      title: 'Assign to',
      useRootNavigator: true,
      child: Consumer(
        builder: (sheet, ref, _) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final id in team)
              ListRow(
                title: ref.watch(personNameProvider(id)).isEmpty ? 'Someone on the team' : ref.watch(personNameProvider(id)),
                leading: const Icon(Icons.person_outline, size: 22),
                divider: false,
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                onTap: () => Navigator.of(sheet).pop(id),
              ),
          ],
        ),
      ),
    );
    if (who == null || !mounted) return;
    final name = ref.read(personNameProvider(who));
    await _post('assign', name.isEmpty ? 'Assigned' : 'Assigned to $name', assignee: who);
  }

  @override
  Widget build(BuildContext context) {
    final issueValue = ref.watch(evidenceIssueProvider(widget.issueId));
    final refs = ref.watch(issueRefsProvider(widget.matterId));
    final reference = refs[widget.issueId] ?? '';
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    final issue = issueValue.value;
    // The team, for Assign.
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    final role = ref.watch(meProvider.select((u) => u?.role ?? Role.unknown));
    final lawyer = role != Role.paralegal;

    Widget? bar;
    if (issue != null && issue.status != IssueStatus.superseded) {
      if (isDecided(issue.status)) {
        bar = DecisionBar(
          actions: [
            DecisionAction(label: 'Reopen', kind: DecisionKind.secondary, onPressed: () => _post('reopen', 'Issue reopened')),
          ],
        );
      } else if (lawyer) {
        bar = DecisionBar(
          actions: [
            DecisionAction(label: 'Accept risk', kind: DecisionKind.secondary, onPressed: () => _post('accept', 'Risk accepted')),
            DecisionAction(label: 'Resolve', kind: DecisionKind.primary, onPressed: _resolve),
          ],
        );
      }
    }

    Widget body;
    if (issue == null) {
      final e = issueValue.error;
      if (issueValue.hasError) {
        body = e is ApiError && e.isForbidden
            ? const ErrorState.noAccess()
            : const ErrorState.removed(message: 'Issue not found. It may have been superseded by a newer review.');
      } else {
        body = ListView(padding: const EdgeInsets.all(16), children: const [Skeleton(height: 24), SizedBox(height: Space.stack), Skeleton(height: 160, radius: 12)]);
      }
    } else {
      body = _IssueBody(
        issue: issue,
        reference: reference,
        matterId: widget.matterId,
        lawyer: lawyer,
        busy: _busy,
        reading: _reading,
        error: _error,
        decision: _decision,
        field: _field,
        fieldBox: _fieldBox,
        onAdopt: (label) {
          setState(() {
            _reading = label;
            _error = null;
          });
          _field.requestFocus();
        },
        onClearReading: () => setState(() => _reading = null),
        onDismiss: () => _post('dismiss', 'Dismissed'),
        onAssign: () => _assign(matter),
      );
    }

    return Scaffold(
      appBar: AppBar(
        centerTitle: ios,
        title: Text(reference.isEmpty ? 'Issue' : 'Issue $reference', style: AppText.of(context).title.copyWith(fontSize: 18)),
        leading: IconButton(
          tooltip: 'Back',
          icon: Icon(ios ? Icons.arrow_back_ios_new_rounded : Icons.arrow_back_rounded, size: ios ? 20 : 24),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: SafeArea(
        top: false,
        bottom: bar == null,
        child: Column(children: [const ConnectivityBanner(), Expanded(child: body)]),
      ),
      bottomNavigationBar: bar,
    );
  }
}

class _IssueBody extends ConsumerWidget {
  const _IssueBody({
    required this.issue,
    required this.reference,
    required this.matterId,
    required this.lawyer,
    required this.busy,
    required this.reading,
    required this.error,
    required this.decision,
    required this.fieldBox,
    required this.field,
    required this.onAdopt,
    required this.onClearReading,
    required this.onDismiss,
    required this.onAssign,
  });

  final Issue issue;
  final String reference;
  final String matterId;
  final bool lawyer;
  final bool busy;
  final String? reading;
  final String? error;
  final TextEditingController decision;
  final FocusNode field;
  final GlobalKey fieldBox;
  final ValueChanged<String> onAdopt;
  final VoidCallback onClearReading;
  final VoidCallback onDismiss;
  final VoidCallback onAssign;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final i = issue;
    final titles = ref.watch(sourceTitlesProvider(matterId));
    final evidence = [...?ref.watch(issueEvidenceProvider(i.id)).value]
      ..sort((a, b) => authorityRank(a.authorityType).compareTo(authorityRank(b.authorityType)));
    final docs = [for (final e in evidence) if (e.authorityType == AuthorityType.clientDocument) e];
    final playbook = [for (final e in evidence) if (e.authorityType == AuthorityType.firmPrecedent) e];
    final authorities = [
      for (final e in evidence)
        if (const {AuthorityType.primaryAuthority, AuthorityType.persuasiveAuthority, AuthorityType.secondarySource}.contains(e.authorityType)) e,
    ];
    final inference = [for (final e in evidence) if (e.authorityType == AuthorityType.modelInference) e];
    final (:action, :why) = splitWhy(i.actionRequired);
    final decided = isDecided(i.status);
    final document = titles[i.source] ?? '';
    final resolver = ref.watch(personNameProvider(i.resolvedBy));
    final assignee = ref.watch(personNameProvider(i.assignee));
    final bottom = MediaQuery.paddingOf(context).bottom;

    Widget block(String label, Widget child, {IconData? icon}) => Padding(
      padding: const EdgeInsets.only(top: 22),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [CapsLabel(label, icon: icon), const SizedBox(height: 8), child],
      ),
    );
    Widget para(String s, {double size = 15}) => Text(cleanRefs(s), style: text.body.copyWith(fontSize: size, height: 1.5));

    return ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: EdgeInsets.fromLTRB(16, 12, 16, 32 + bottom),
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (reference.isNotEmpty) Text(reference, style: text.mono.copyWith(fontSize: 12.5, color: status.mutedFg)),
            SeverityBadge(severity: i.severity),
            IssueStatusPill(status: i.status),
            ConsentPill(value: i.consentRequired),
            ChangeBadge(change: i.change, note: i.changeNote),
            i.verified
                ? const Pill(label: 'Quotes verified', tone: Tone.ok, icon: Icons.check_rounded)
                : const Pill(label: 'Unverified quote', tone: Tone.blocked, icon: Icons.gpp_maybe_outlined),
          ],
        ),
        const SizedBox(height: Space.x3),
        Semantics(header: true, child: Text(dedash(i.title), style: text.title.copyWith(fontSize: 22, height: 1.3))),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text([topicLabel(i.topic), i.counterparty, dedash(document)].where((p) => p.trim().isNotEmpty).join(' · '), style: text.meta),
            if (i.section.isNotEmpty && docs.isNotEmpty)
              _ClauseChip(label: i.section, onTap: () => EvidenceSheet.show(context, docs.first.id)),
          ],
        ),
        block('Lisa’s analysis', para(i.description)),
        if (playbook.isNotEmpty || i.playbookPosition.isNotEmpty || docs.isNotEmpty)
          block(
            'Playbook position and the contract',
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TabPanel(
                  tone: Tone.primary,
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Client playbook says', style: text.meta.copyWith(color: Theme.of(context).colorScheme.primary).weight(500)),
                      const SizedBox(height: 6),
                      if (playbook.isNotEmpty)
                        _Quote(text: playbook.first.quote.replaceFirst(RegExp(r'^\|\s*'), ''), onTap: () => EvidenceSheet.show(context, playbook.first.id))
                      else
                        Text(
                          i.playbookPosition.isEmpty ? 'No playbook position recorded for this topic.' : cleanRefs(i.playbookPosition),
                          style: text.body.copyWith(fontFamily: text.title.fontFamily, height: 1.45),
                        ),
                      if (i.playbookRef.isNotEmpty) ...[const SizedBox(height: 6), Text(i.playbookRef, style: text.meta.copyWith(fontSize: 12.5))],
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                TabPanel(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        ['Contract says', if (docs.isNotEmpty && docs.first.locator.isNotEmpty) docs.first.locator].join('  '),
                        style: text.meta.weight(500),
                      ),
                      const SizedBox(height: 6),
                      if (docs.isNotEmpty) ...[
                        _Quote(text: docs.first.quote, onTap: () => EvidenceSheet.show(context, docs.first.id)),
                        const SizedBox(height: 8),
                        VerifiedMark(match: docs.first.match.wire, verified: docs.first.verified),
                      ] else
                        Text('No verified quote.', style: text.meta),
                    ],
                  ),
                ),
                if (i.deviation.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  TabPanel(
                    tone: Tone.judgment,
                    padding: const EdgeInsets.all(12),
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(text: 'Deviation · ', style: TextStyle(color: status.judgment, fontWeight: FontWeight.w600)),
                          TextSpan(text: cleanRefs(i.deviation)),
                        ],
                      ),
                      style: text.body.copyWith(fontSize: 14, height: 1.45),
                    ),
                  ),
                ],
              ],
            ),
            icon: Icons.balance_outlined,
          ),
        if (i.recommendation.isNotEmpty) block('Recommendation', para(i.recommendation, size: 14.5)),
        if (action.isNotEmpty) block('Action required', para(action, size: 14.5)),
        if (why.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 16),
            child: TabPanel(
              tone: Tone.judgment,
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [CapsLabel('Why this needs you', color: status.judgment), const SizedBox(height: 6), para(why, size: 14.5)],
              ),
            ),
          ),
        if (i.readings.isNotEmpty)
          block(
            'Two plausible readings',
            Column(
              children: [
                for (var n = 0; n < i.readings.length; n++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: _ReadingCard(
                      reading: i.readings[n],
                      letter: String.fromCharCode(65 + n),
                      adopted: reading == i.readings[n].label,
                      canAdopt: !decided && lawyer,
                      onAdopt: () => onAdopt(i.readings[n].label),
                    ),
                  ),
              ],
            ),
            icon: Icons.balance_outlined,
          ),
        if (i.council != null || i.supportCheck != null) block('Second review', _SecondReview(issue: i), icon: Icons.groups_outlined),
        if (docs.isNotEmpty || playbook.isNotEmpty)
          block(
            'Evidence · ${docs.length + playbook.length}',
            TabPanel(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  for (final e in [...docs, ...playbook])
                    _EvidenceRow(evidence: e, title: e.authorityType == AuthorityType.firmPrecedent ? 'Client playbook' : (titles[e.source] ?? 'Source')),
                ],
              ),
            ),
            icon: Icons.description_outlined,
          ),
        if (authorities.isNotEmpty || inference.isNotEmpty)
          block(
            'Authorities',
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final e in authorities)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: InkWell(
                      onTap: () => EvidenceSheet.show(context, e.id),
                      borderRadius: BorderRadius.circular(12),
                      child: TabPanel(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Pill(label: e.authorityType.label, tone: Tone.primary),
                            const SizedBox(height: 6),
                            Text(e.citation.isNotEmpty ? e.citation : e.locator, style: text.body.weight(500)),
                            if (e.note.isNotEmpty) ...[const SizedBox(height: 4), Text(cleanRefs(e.note), style: text.meta.copyWith(fontSize: 13))],
                          ],
                        ),
                      ),
                    ),
                  ),
                for (final e in inference)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: TabPanel(
                      tone: Tone.judgment,
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Lisa’s analysis, not authority', style: text.meta.copyWith(color: status.judgment).weight(500)),
                          const SizedBox(height: 4),
                          Text(cleanRefs(e.quote), style: text.body.copyWith(fontSize: 14, height: 1.45)),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
            icon: Icons.gavel_outlined,
          ),
        if (decided)
          Padding(
            padding: const EdgeInsets.only(top: 22),
            child: TabPanel(
              tone: Tone.ok,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(Icons.check_rounded, size: 18, color: status.ok),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          [
                            switch (i.status) {
                              IssueStatus.resolved => 'Decided',
                              IssueStatus.accepted => 'Risk accepted',
                              _ => 'Dismissed',
                            } + (resolver.isEmpty ? '' : ' by $resolver'),
                            if (i.resolvedAt != null) dateTime(i.resolvedAt!.toIso8601String()),
                          ].join(' · '),
                          style: text.body.copyWith(color: status.ok).weight(500),
                        ),
                      ),
                    ],
                  ),
                  if (i.resolution.isNotEmpty) ...[const SizedBox(height: 6), para(i.resolution)],
                  const SizedBox(height: 8),
                  Text('Lisa carries this decision into the issue register, the consent matrix and the memo. Recorded in the audit trail.', style: text.meta.copyWith(fontSize: 13)),
                ],
              ),
            ),
          )
        else
          block(
            'Your judgment',
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(assignee.isEmpty ? 'Not assigned' : 'Assigned to $assignee', style: text.meta.copyWith(fontSize: 13.5)),
                    ),
                    TextButton.icon(
                      style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                      onPressed: busy ? null : onAssign,
                      icon: const Icon(Icons.person_add_alt_outlined, size: 18),
                      label: const Text('Assign'),
                    ),
                  ],
                ),
                if (!lawyer)
                  Text('Judgment calls are made by the lawyers on the ${terms.matter}.', style: text.meta.copyWith(fontSize: 13.5))
                else ...[
                  if (reading != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        children: [
                          Flexible(child: Pill(label: 'Adopted reading: $reading', tone: Tone.primary)),
                          TextButton(
                            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                            onPressed: onClearReading,
                            child: const Text('Clear'),
                          ),
                        ],
                      ),
                    ),
                  TextField(
                    key: fieldBox,
                    controller: decision,
                    focusNode: field,
                    enabled: !busy,
                    minLines: 2,
                    maxLines: 6,
                    maxLength: 4000,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: InputDecoration(
                      labelText: 'Record the decision',
                      hintText: 'Seek consent before signing; make it a closing condition.',
                      errorText: error,
                      errorMaxLines: 3,
                      counterText: '',
                    ),
                  ),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton(
                      style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
                      onPressed: busy ? null : onDismiss,
                      child: const Text('Dismiss as not an issue'),
                    ),
                  ),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

class _ClauseChip extends StatelessWidget {
  const _ClauseChip({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final primary = Theme.of(context).colorScheme.primary;
    return Semantics(
      button: true,
      label: 'Show clause $label in the source',
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget),
          child: Center(
            widthFactor: 1,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              decoration: BoxDecoration(
                color: primary.withValues(alpha: 0.06),
                border: Border.all(color: primary.withValues(alpha: 0.25)),
                borderRadius: BorderRadius.circular(4),
              ),
              child: Text(label, style: AppText.of(context).mono.copyWith(fontSize: 12, color: primary)),
            ),
          ),
        ),
      ),
    );
  }
}

class _Quote extends StatelessWidget {
  const _Quote({required this.text, required this.onTap});

  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = AppText.of(context);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Text('“${dedash(text)}”', style: t.body.copyWith(fontFamily: t.title.fontFamily, fontSize: 15, height: 1.5)),
      ),
    );
  }
}

class _ReadingCard extends StatelessWidget {
  const _ReadingCard({required this.reading, required this.letter, required this.adopted, required this.canAdopt, required this.onAdopt});

  final Reading reading;
  final String letter;
  final bool adopted;
  final bool canAdopt;
  final VoidCallback onAdopt;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final label = cleanRefs(reading.label.replaceFirst(RegExp(r'^[A-Z]\s*[\u2014\u2013-]\s*'), ''));
    return TabPanel(
      tone: adopted ? Tone.primary : null,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CapsLabel('Reading $letter'),
          const SizedBox(height: 4),
          Text(label, style: text.body.copyWith(fontSize: 15.5).weight(500)),
          const SizedBox(height: 6),
          Text(cleanRefs(reading.reading), style: text.body.copyWith(fontSize: 14, height: 1.45)),
          if (reading.consequence.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text.rich(
              TextSpan(children: [const TextSpan(text: 'Consequence · ', style: TextStyle(fontWeight: FontWeight.w600)), TextSpan(text: cleanRefs(reading.consequence))]),
              style: text.body.copyWith(fontSize: 14, height: 1.45),
            ),
          ],
          if (canAdopt) ...[
            const SizedBox(height: Space.x3),
            adopted
                ? FilledButton.icon(onPressed: onAdopt, icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Adopted'))
                : OutlinedButton(style: compactButton(), onPressed: onAdopt, child: const Text('Adopt this reading')),
          ],
        ],
      ),
    );
  }
}

class _SecondReview extends StatelessWidget {
  const _SecondReview({required this.issue});

  final Issue issue;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = issue.council;
    final j = issue.supportCheck;
    String words(String s) => s.replaceAll('_', ' ');
    Tone verdictTone(String v) => v == 'confirmed' ? Tone.ok : (v == 'revised' ? Tone.judgment : Tone.blocked);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (c != null)
          TabPanel(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text('The Council', style: text.body.weight(500)),
                    Pill(label: c.verdict.wire.isEmpty ? 'Reviewed' : _cap(words(c.verdict.wire)), tone: verdictTone(c.verdict.wire)),
                    if (c.split) Text('Reviewers disagree, shown side by side', style: text.meta.copyWith(fontSize: 12.5)),
                  ],
                ),
                const SizedBox(height: 8),
                if (c.panel.length > 1)
                  for (var n = 0; n < c.panel.length; n++)
                    Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(top: 6),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: status.muted.withValues(alpha: 0.6), borderRadius: BorderRadius.circular(8)),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Wrap(
                            spacing: 6,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text('Reviewer ${n + 1}', style: text.meta.weight(600)),
                              Pill(label: _cap(words(c.panel[n].verdict)), tone: c.panel[n].verdict == 'confirmed' ? Tone.ok : Tone.judgment),
                              if (c.panel[n].consentRequired.isNotEmpty)
                                Text('Consent: ${c.panel[n].consentRequired == 'n_a' ? 'n/a' : words(c.panel[n].consentRequired)}', style: text.meta.copyWith(fontSize: 12.5)),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(cleanRefs(c.panel[n].note), style: text.body.copyWith(fontSize: 14, height: 1.45)),
                        ],
                      ),
                    )
                else
                  Text(cleanRefs(c.note), style: text.body.copyWith(fontSize: 14, height: 1.45)),
              ],
            ),
          ),
        if (j != null) ...[
          if (c != null) const SizedBox(height: 8),
          TabPanel(
            padding: const EdgeInsets.all(12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(j.escalate ? Icons.gpp_maybe_outlined : Icons.check_rounded, size: 18, color: j.escalate ? status.judgment : status.ok),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Calibrated support check: passage supports the conclusion: ${j.supports.isEmpty ? 'None' : words(j.supports)}'
                        '${j.consent.isEmpty ? '' : ' · consent reading ${words(j.consent)}'}',
                        style: text.body.copyWith(fontSize: 14, height: 1.4),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        j.escalate ? 'Escalated to the Council (${dedash(j.reason)}).' : 'Consistent with Lisa’s conclusion.',
                        style: text.meta.copyWith(fontSize: 12.5),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  static String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);
}

class _EvidenceRow extends StatelessWidget {
  const _EvidenceRow({required this.evidence, required this.title});

  final Evidence evidence;
  final String title;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final e = evidence;
    return InkWell(
      onTap: () => EvidenceSheet.show(context, e.id),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(child: Text(dedash(title), style: text.body.copyWith(fontSize: 14).weight(500), maxLines: 1, overflow: TextOverflow.ellipsis)),
                      if (e.locator.isNotEmpty) ...[
                        const SizedBox(width: 6),
                        Text(e.locator, style: text.mono.copyWith(fontSize: 12, color: Theme.of(context).colorScheme.primary)),
                      ],
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '“${dedash(e.quote.replaceFirst(RegExp(r'^\|\s*'), ''))}”',
                    style: text.meta.copyWith(fontFamily: text.title.fontFamily, fontSize: 14, height: 1.4),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                VerifiedMark(compact: true, match: e.match.wire, verified: e.verified),
                if (e.humanReviewed) ...[const SizedBox(height: 4), const Pill(label: 'Reviewed', tone: Tone.ok)],
              ],
            ),
          ],
        ),
      ),
    );
  }
}
