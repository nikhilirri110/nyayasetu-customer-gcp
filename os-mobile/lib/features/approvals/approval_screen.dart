import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/approval_display.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/decision_bar.dart';
import '../../ui/error_state.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../evidence/evidence_data.dart' show lawyerWord;
import 'approval_email.dart';
import 'approval_facts.dart';
import 'approval_sections.dart';
import 'approvals_data.dart';
import 'note_sheet.dart';

LiveRecordQuery _approvalQuery(String id) => LiveRecordQuery('approvals', id);

/// One approval: what will happen, to whom, on what basis, under which policy
/// and who may say yes, with Approve, Return to Lisa and Reject pinned at the
/// bottom. A push for an approval lands here.
class ApprovalScreen extends ConsumerWidget {
  const ApprovalScreen({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(liveRecordProvider(_approvalQuery(id)));
    final record = v.value;
    if (record != null) {
      final a = Approval.fromRecord(record);
      return _ApprovalDetail(key: ValueKey(a.id), approval: a);
    }
    final Widget body;
    if (v.hasError) {
      final e = v.error;
      if (e is ApiError && e.isForbidden) {
        body = const ErrorState.noAccess(message: 'Ask the responsible partner if you need it.');
      } else if (e is ApiError && e.isNotFound) {
        body = ErrorState.removed(message: 'This approval was withdrawn, or you are no longer on its ${terms.matter}.');
      } else {
        final offline = e is ApiError && e.isNetwork;
        body = ErrorState(
          title: offline ? "You're offline" : "Couldn't open this approval",
          message: offline ? 'Check your connection and try again.' : (e is ApiError ? e.message : null),
          onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll(),
        );
      }
    } else {
      body = const _DetailSkeleton();
    }
    return DetailScreen(title: 'Approval', fallback: AppRoutes.approvals, child: body);
  }
}

class _DetailSkeleton extends StatelessWidget {
  const _DetailSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading',
    liveRegion: true,
    child: const Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Skeleton(height: 26),
          SizedBox(height: 8),
          Skeleton(width: 220, height: 26),
          SizedBox(height: 14),
          Row(children: [Skeleton(width: 80, height: 20, radius: 10), SizedBox(width: 6), Skeleton(width: 110, height: 20, radius: 10)]),
          SizedBox(height: 24),
          Skeleton(height: 220, radius: 12),
        ],
      ),
    ),
  );
}

class _ApprovalDetail extends ConsumerStatefulWidget {
  const _ApprovalDetail({super.key, required this.approval});

  final Approval approval;

  @override
  ConsumerState<_ApprovalDetail> createState() => _ApprovalDetailState();
}

class _ApprovalDetailState extends ConsumerState<_ApprovalDetail> {
  late final _to = TextEditingController();
  late final _cc = TextEditingController();
  late final _subject = TextEditingController();
  late final _body = TextEditingController();
  final _toFocus = FocusNode();
  bool _editing = false;

  /// The stored email the edits started from. When Lisa redrafts while the
  /// lawyer edits, the stored one moves on and they must choose a version.
  late EmailDraft _base = _live;

  /// A text field in the email has focus: the bar shrinks to Approve alone.
  bool _typing = false;

  /// The note typed for Return or Reject: asked before the request goes, kept
  /// if it fails.
  final _notes = <Decision, String>{};

  Approval get a => widget.approval;
  bool get _isEmail => approvalKind(a.action) == ApprovalKind.externalSend;

  /// The email as stored right now.
  EmailDraft get _live => EmailDraft.of(a.payload);
  EmailDraft get _draft => _editing ? EmailDraft(to: _to.text, cc: _cc.text, subject: _subject.text, body: _body.text) : _live;
  bool get _redrafted => _editing && _live != _base;

  @override
  void initState() {
    super.initState();
    _load(_live);
  }

  void _load(EmailDraft d) {
    _to.text = d.to;
    _cc.text = d.cc;
    _subject.text = d.subject;
    _body.text = d.body;
  }

  @override
  void didUpdateWidget(_ApprovalDetail old) {
    super.didUpdateWidget(old);
    final live = _live;
    // Decided (here or elsewhere): show exactly what was decided on.
    if (!a.status.isPending) {
      _editing = false;
      _typing = false;
      _base = live;
      _load(live);
      return;
    }
    // Not editing: follow the stored email. Editing: keep the lawyer's text;
    // `_redrafted` asks them to choose if Lisa changed it underneath.
    if (!_editing) {
      _base = live;
      _load(live);
    }
  }

  @override
  void dispose() {
    _to.dispose();
    _cc.dispose();
    _subject.dispose();
    _body.dispose();
    _toFocus.dispose();
    super.dispose();
  }

  void _startEditing() {
    setState(() {
      _base = _live;
      _load(_base);
      _editing = true;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && recipientState(splitRecipients(_to.text)).status != RecipientStatus.ok) _toFocus.requestFocus();
    });
  }

  void _cancelEditing() {
    FocusScope.of(context).unfocus();
    setState(() {
      _editing = false;
      _base = _live;
      _load(_base);
    });
  }

  void _useLisas() => setState(() {
    _base = _live;
    _load(_base);
  });

  void _keepMine() => setState(() => _base = _live);

  void _reload() => ref.invalidate(liveRecordProvider(_approvalQuery(a.id)));

  /// Return and Reject ask for the note first; backing out sends nothing.
  Future<bool> _askNote(Decision d) async {
    FocusScope.of(context).unfocus();
    final typed = await DecisionNoteSheet.show(context, d, initial: _notes[d] ?? '');
    if (typed == null || !mounted) return false;
    _notes[d] = typed;
    return true;
  }

  Future<void> _decide(Decision d) async {
    final note = d == Decision.approve ? '' : (_notes[d] ?? '');
    // Edits are always measured against the email as stored now, never an older copy.
    final edits = _isEmail && a.status.isPending ? emailEdits(_live, _draft) : null;
    await decideApproval(ref.read(osApiProvider), a.id, d, note: note, edits: edits);
    _notes.clear();
    if (!mounted) return;
    FocusScope.of(context).unfocus();
    setState(() => _editing = false);
    AppToast.show(context, decisionToast(d, email: _isEmail), tone: ToastTone.success);
    _reload();
  }

  /// Decided elsewhere while the note sheet was open: nothing was sent. Say
  /// so, and show the note so the lawyer can copy it rather than lose it.
  Future<void> _noteNotSent(Decision d) async {
    if (!mounted) return;
    final note = (_notes[d] ?? '').trim();
    final status = approvalStatusMeta(a.status).label.toLowerCase();
    final what = a.status.isPending ? 'decided elsewhere' : status;
    if (note.isEmpty) {
      AppToast.show(context, 'This approval was $what while you were deciding. Nothing was sent.', tone: ToastTone.error);
      return;
    }
    final text = AppText.of(context);
    await showDialog<void>(
      context: context,
      useRootNavigator: true,
      builder: (dialog) => AlertDialog(
        title: const Text('Already decided'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('This approval was $what while you were writing, so your note was not sent. Here it is:', style: text.body),
              const SizedBox(height: Space.stack),
              SelectableText(note, style: text.body),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(), child: const Text('Close')),
          FilledButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: note));
              Navigator.of(dialog).pop();
            },
            child: const Text('Copy note'),
          ),
        ],
      ),
    );
  }

  /// The server refused (most often: someone decided first). Say what it said
  /// and show the approval as it is now.
  void _failed(Object e) {
    if (!mounted) return;
    AppToast.show(context, e is ApiError ? e.message : 'Could not record the decision', tone: ToastTone.error);
    _reload();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final me = ref.watch(meProvider);
    final lawyer = lawyerWord(ref.watch(siteProvider));
    final people = ref.watch(approvalsPeopleProvider);
    final matterRecord = a.matter.isEmpty ? null : ref.watch(liveRecordProvider(LiveRecordQuery('matters', a.matter))).value;
    final matter = matterRecord == null ? null : Matter.fromRecord(matterRecord);
    final partners = partnersOn(matter, people.values);

    final pending = a.status.isPending;
    final canApprove = canRoleApprove(a.requiredRole, me?.role);
    final draft = _draft;
    final live = _live;
    final edited = _isEmail && pending && draft != live;
    final redrafted = _isEmail && pending && _redrafted;
    final recipientBlocked = _isEmail && pending && recipientState(splitRecipients(draft.to)).status != RecipientStatus.ok;
    final copy = approveCopy(a.action);

    Widget? message;
    if (pending) {
      if (!canApprove) {
        message = _BarNote(
          icon: Icons.lock_outline,
          tone: Tone.judgment,
          text: '${needsApproverText(a.requiredRole, partners, lawyer: lawyer)}. You can still return it to Lisa with a note.',
        );
      } else if (redrafted) {
        message = const _BarNote(
          icon: Icons.sync_problem_rounded,
          tone: Tone.judgment,
          text: 'Lisa changed this email. Choose her version or yours before approving.',
        );
      } else if (recipientBlocked) {
        message = const _BarNote(
          icon: Icons.warning_amber_rounded,
          tone: Tone.blocked,
          text: 'Add a valid recipient to the email before approving and sending. You can still return it to Lisa.',
        );
      } else {
        message = Text(copy.consequence, style: text.meta);
      }
    }

    final approve = DecisionAction(
      label: '${copy.button}${edited ? ' (edited)' : ''}',
      kind: DecisionKind.primary,
      enabled: canApprove && !recipientBlocked && !redrafted,
      onPressed: () => _decide(Decision.approve),
      onError: _failed,
    );
    // While a field has focus the bar keeps only Approve, so the email stays
    // editable on a small phone.
    final bar = !pending
        ? null
        : _typing
        ? DecisionBar(actions: [approve])
        : DecisionBar(
            message: message,
            actions: [
              approve,
              DecisionAction(
                label: 'Return to Lisa',
                kind: DecisionKind.secondary,
                confirm: () => _askNote(Decision.returnToLisa),
                onPressed: () => _decide(Decision.returnToLisa),
                onError: _failed,
                onGone: () => _noteNotSent(Decision.returnToLisa),
              ),
              DecisionAction(
                label: 'Reject',
                kind: DecisionKind.destructive,
                confirm: () => _askNote(Decision.reject),
                onPressed: () => _decide(Decision.reject),
                onError: _failed,
                onGone: () => _noteNotSent(Decision.reject),
              ),
            ],
          );

    final wpId = '${a.payload.raw['work_product'] ?? ''}'.isNotEmpty ? '${a.payload.raw['work_product']}' : a.workProduct;

    return DetailScreen(
      title: 'Approval',
      fallback: AppRoutes.approvals,
      bottomBar: bar,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: ListView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
              children: [
                ApprovalHeader(approval: a),
                const SizedBox(height: 20),
                ConsequenceCard(approval: a, matter: matter, partners: partners, workProductId: wpId, canApprove: canApprove, lawyer: lawyer),
                if (_isEmail) ...[
                  const SizedBox(height: 28),
                  Focus(
                    canRequestFocus: false,
                    skipTraversal: true,
                    onFocusChange: (focused) {
                      if (focused != _typing) setState(() => _typing = focused);
                    },
                    child: ApprovalEmail(
                      pending: pending,
                      editing: _editing && pending,
                      edited: edited,
                      original: live,
                      to: _to,
                      cc: _cc,
                      subject: _subject,
                      body: _body,
                      toFocus: _toFocus,
                      onEdit: _startEditing,
                      onCancel: _cancelEditing,
                      onChanged: () => setState(() {}),
                      redrafted: redrafted,
                      onUseLisas: _useLisas,
                      onKeepMine: _keepMine,
                    ),
                  ),
                  const SizedBox(height: 8),
                  EvidenceLinks(approval: a, workProductId: wpId),
                ],
                if (approvalKind(a.action) == ApprovalKind.signoff && wpId.isNotEmpty) ...[const SizedBox(height: 28), SignoffWork(id: wpId)],
                const SizedBox(height: 20),
                WhatHappens(kind: approvalKind(a.action)),
                if (!pending) ...[
                  const SizedBox(height: 20),
                  DecidedCard(approval: a, decider: people[a.decidedBy], lawyer: lawyer, email: _isEmail),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A line in the decision bar that explains a greyed-out button.
class _BarNote extends StatelessWidget {
  const _BarNote({required this.icon, required this.tone, required this.text});

  final IconData icon;
  final Tone tone;
  final String text;

  @override
  Widget build(BuildContext context) {
    final colors = ToneColors.of(context, tone);
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
      decoration: BoxDecoration(color: colors.background, borderRadius: BorderRadius.circular(8)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ExcludeSemantics(
            child: Padding(
              padding: const EdgeInsets.only(top: 1),
              child: Icon(icon, size: 15, color: colors.foreground),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(text, style: AppText.of(context).meta.copyWith(color: colors.foreground)),
          ),
        ],
      ),
    );
  }
}
