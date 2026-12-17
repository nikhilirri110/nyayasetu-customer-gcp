import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/format.dart';
import '../../core/me.dart' show indiaSiteProvider;
import '../../core/terms.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/pill.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matter_tabs/tab_kit.dart' show TabPanel, compactButton, showFailure;
import '../matters/matter_controller.dart' show matterProvider;
import '../voice/dictation.dart';
import 'conversation_data.dart';

/// "+91 98480 22338" for an Indian mobile; anything else as stored.
String prettyPhone(String e164) {
  final m = RegExp(r'^\+91(\d{5})(\d{5})$').firstMatch(e164);
  return m == null ? e164 : '+91 ${m[1]} ${m[2]}';
}

/// The client's phone and the language Lisa speaks to them.
typedef ClientContact = ({String phone, String language});

/// Asks for the client's phone and language (spec 2.3). Saved on the client
/// when there is one; the result goes back to the caller either way. Null when
/// closed.
abstract final class ClientPhoneSheet {
  static Future<ClientContact?> show(BuildContext context, {String clientId = '', String clientName = '', String phone = '', String language = ''}) =>
      AppSheet.show<ClientContact>(
        context,
        useRootNavigator: true,
        title: clientName.isEmpty ? "Client's phone" : "$clientName's phone",
        child: _ClientPhoneBody(clientId: clientId, phone: phone, language: language),
      );
}

class _ClientPhoneBody extends ConsumerStatefulWidget {
  const _ClientPhoneBody({required this.clientId, required this.phone, required this.language});

  final String clientId;
  final String phone;
  final String language;

  @override
  ConsumerState<_ClientPhoneBody> createState() => _ClientPhoneBodyState();
}

class _ClientPhoneBodyState extends ConsumerState<_ClientPhoneBody> {
  late final _phone = TextEditingController(text: widget.phone);
  late String _language = widget.language;
  var _busy = false;
  String? _error;

  @override
  void dispose() {
    _phone.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final phone = normalizePhone(_phone.text);
    if (phone == null) {
      setState(() => _error = 'Enter a phone number, like 98480 22338 or +91 98480 22338.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (widget.clientId.isNotEmpty) await updateClientContact(ref.read(osApiProvider), widget.clientId, phone: phone, language: _language);
      if (mounted) Navigator.of(context).pop<ClientContact>((phone: phone, language: _language));
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        showFailure(context, e, 'Not saved. Try again.');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const Key('client-phone'),
          controller: _phone,
          keyboardType: TextInputType.phone,
          autofillHints: const [AutofillHints.telephoneNumber],
          inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9+ ()\-]')), LengthLimitingTextInputFormatter(20)],
          decoration: InputDecoration(labelText: 'Phone', hintText: '98480 22338', errorText: _error),
          onSubmitted: (_) => _save(),
        ),
        const SizedBox(height: 16),
        Text('Lisa speaks to them in', style: text.meta),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final e in {...clientLanguages, '': 'Their choice'}.entries)
              ChoiceChip(
                key: Key('language-${e.key.isEmpty ? 'any' : e.key}'),
                label: Text(e.value),
                selected: _language == e.key,
                onSelected: (_) => setState(() => _language = e.key),
              ),
          ],
        ),
        const SizedBox(height: 6),
        Text('With no language set, Lisa follows the client.', style: text.meta.copyWith(fontSize: 12.5, color: status.mutedFg)),
        const SizedBox(height: 20),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            key: const Key('client-phone-save'),
            onPressed: _busy ? null : _save,
            child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Save'),
          ),
        ),
      ],
    );
  }
}

/// What a call to the client is doing, in a few words.
({String label, Tone tone}) clientCallStatusView(ClientCall c) => switch (c.status) {
  ClientCallStatus.queued => (label: 'Waiting to call', tone: Tone.run),
  ClientCallStatus.calling => (label: 'Calling now', tone: Tone.run),
  ClientCallStatus.completed => (label: 'Spoke to the client', tone: Tone.ok),
  ClientCallStatus.noAnswer => (label: 'No answer', tone: Tone.judgment),
  ClientCallStatus.rescheduled => (
    label: c.scheduledFor == null ? 'Calling back later' : 'Calling back ${weekdayTime(c.scheduledFor!)}',
    tone: Tone.judgment,
  ),
  ClientCallStatus.failed => (label: 'Could not call', tone: Tone.blocked),
  ClientCallStatus.cancelled => (label: 'Cancelled', tone: Tone.muted),
  ClientCallStatus.unknown => (label: 'Call', tone: Tone.muted),
};

/// What the matter still needs, as plain questions, and the way to get the
/// answers: "Call client" (the tap is the approval), with the client's phone
/// and language set first when they are missing.
class GapsPanel extends ConsumerStatefulWidget {
  const GapsPanel({super.key, required this.conversationId, required this.matterId, required this.gaps, this.suggestedPhone = ''});

  /// The conversation the gaps belong to (an answer is written there).
  final String conversationId;
  final String matterId;
  final List<ConversationGap> gaps;

  /// A phone the client said in the conversation, offered when the client has none.
  final String suggestedPhone;

  @override
  ConsumerState<GapsPanel> createState() => _GapsPanelState();
}

class _GapsPanelState extends ConsumerState<GapsPanel> {
  var _busy = false;
  var _callMe = false;

  /// Set here once entered for a matter with no client record.
  ClientContact? _entered;

  Future<void> _call(FirmClient? client) async {
    if (_busy) return;
    var contact = _entered ?? (client != null && client.phone.isNotEmpty ? (phone: client.phone, language: client.language) : null);
    if (contact == null) {
      contact = await ClientPhoneSheet.show(
        context,
        clientId: client?.id ?? '',
        clientName: client?.name ?? '',
        phone: widget.suggestedPhone,
        language: client?.language ?? '',
      );
      if (contact == null || !mounted) return;
      setState(() => _entered = contact);
    }
    setState(() => _busy = true);
    try {
      await requestClientCall(
        ref.read(osApiProvider),
        matter: widget.matterId,
        gaps: [for (final g in widget.gaps) if (!g.answered) g.id],
        conversation: widget.conversationId,
        client: client?.id,
        phone: contact.phone,
        language: contact.language,
        callMeWithResult: _callMe,
      );
      if (!mounted) return;
      HapticFeedback.lightImpact();
      AppToast.show(context, 'Lisa is calling ${client?.name.isNotEmpty == true ? client!.name : 'the client'}. You will get a notice with the answers.', tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e, 'Lisa could not call. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _editContact(FirmClient? client) async {
    final contact = await ClientPhoneSheet.show(
      context,
      clientId: client?.id ?? '',
      clientName: client?.name ?? '',
      phone: _entered?.phone ?? (client?.phone.isNotEmpty == true ? client!.phone : widget.suggestedPhone),
      language: _entered?.language ?? client?.language ?? '',
    );
    if (contact != null && mounted) setState(() => _entered = contact);
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final matter = ref.watch(matterProvider(widget.matterId)).value;
    final client = ref.watch(firmClientProvider(matter?.client ?? ''));
    final calls = ref.watch(matterClientCallsProvider(widget.matterId));
    final open = [for (final g in widget.gaps) if (!g.answered) g];
    final answered = [for (final g in widget.gaps) if (g.answered) g];
    final phone = _entered?.phone ?? (client?.phone ?? '');
    final language = _entered?.language ?? (client?.language ?? '');
    final pendingCall = calls.where((c) => c.status.pending).firstOrNull;
    final who = client?.name.isNotEmpty == true ? client!.name : 'the client';
    // Lisa calls clients on the India site only (this release).
    final canCall = ref.watch(indiaSiteProvider);

    return Column(
      key: const Key('gaps-panel'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (open.isEmpty && answered.isEmpty) Text('Nothing is missing. The ${terms.matter} has what it needs to start.', style: text.body),
        for (final g in open) _GapRow(gap: g, conversationId: widget.conversationId),
        if (answered.isNotEmpty) ...[
          if (open.isNotEmpty) const SizedBox(height: 4),
          for (final g in answered) _GapRow(gap: g, conversationId: widget.conversationId),
        ],
        if (canCall && open.isNotEmpty) ...[
          const SizedBox(height: Space.stack),
          TabPanel(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Call the client to get these?', style: text.body.weight(600)),
                const SizedBox(height: 4),
                Text(
                  phone.isEmpty
                      ? 'Lisa calls from your office number, asks only these questions and writes the answers to the ${terms.matter}. Add the client\'s phone first.'
                      : 'Lisa calls $who on ${prettyPhone(phone)}${language.isEmpty ? '' : ' in ${clientLanguages[language] ?? language}'}, asks only these questions and writes the answers to the ${terms.matter}.',
                  style: text.meta.copyWith(fontSize: 13.5, height: 1.4),
                ),
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    key: const Key('client-phone-edit'),
                    style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
                    onPressed: () => _editContact(client),
                    child: Text(phone.isEmpty ? 'Add phone and language' : 'Change phone or language'),
                  ),
                ),
                SwitchListTile.adaptive(
                  key: const Key('call-me'),
                  contentPadding: EdgeInsets.zero,
                  value: _callMe,
                  onChanged: (v) => setState(() => _callMe = v),
                  title: Text('Call me with the result', style: text.body.copyWith(fontSize: 14.5)),
                  subtitle: Text('Otherwise you get a notice.', style: text.meta.copyWith(fontSize: 12.5)),
                ),
                const SizedBox(height: 4),
                if (pendingCall != null)
                  Row(
                    children: [
                      Pill(label: clientCallStatusView(pendingCall).label, tone: clientCallStatusView(pendingCall).tone),
                      const SizedBox(width: 8),
                      Expanded(child: Text('Lisa is on it.', style: text.meta.copyWith(fontSize: 13))),
                    ],
                  )
                else
                  SizedBox(
                    height: kDecisionButtonHeight,
                    child: FilledButton.icon(
                      key: const Key('call-client'),
                      onPressed: _busy ? null : () => _call(client),
                      icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.call_rounded, size: 20),
                      label: const Text('Call client'),
                    ),
                  ),
                if (pendingCall == null)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text('Tapping Call client approves the call. It is recorded in the audit trail.', style: text.meta.copyWith(fontSize: 12, color: status.mutedFg)),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _GapRow extends StatelessWidget {
  const _GapRow({required this.gap, required this.conversationId});

  final ConversationGap gap;
  final String conversationId;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final g = gap;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(g.answered ? Icons.check_circle_rounded : Icons.help_outline_rounded, size: 20, color: g.answered ? status.ok : status.judgment),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(dedash(g.question.isEmpty ? g.field : g.question), style: text.body.weight(500)),
                if (!g.answered && g.why.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(dedash(g.why), style: text.meta.copyWith(fontSize: 13.5, height: 1.4)),
                ],
                if (g.answered && g.answer.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(dedash(g.answer), style: text.body.copyWith(fontSize: 14.5)),
                ],
                if (g.answered && g.quote.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text('“${dedash(g.quote)}”', style: text.meta.copyWith(fontSize: 13, fontStyle: FontStyle.italic)),
                ],
                if (g.answered && g.source == 'client_call')
                  Padding(padding: const EdgeInsets.only(top: 4), child: Text('From the call with the client', style: text.meta.copyWith(fontSize: 12))),
                if (!g.answered)
                  TextButton(
                    key: Key('gap-answer-${g.id}'),
                    style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
                    onPressed: () => AnswerGapSheet.show(context, conversationId: conversationId, gap: g),
                    child: const Text('I know this: answer it'),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The client and Lisa's calls to them, on the matter's Overview: the phone
/// and language (editable), each call's state with its answers, and the
/// questions still open from a conversation (with Call client).
class ClientCallsSection extends ConsumerWidget {
  const ClientCallsSection({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final matter = ref.watch(matterProvider(matterId)).value;
    if (matter == null) return const SizedBox.shrink();
    final client = ref.watch(firmClientProvider(matter.client));
    final calls = ref.watch(matterClientCallsProvider(matterId));
    final conversations = ref.watch(matterConversationsProvider(matterId));
    final withGaps = conversations.where((c) => c.openGaps.isNotEmpty).firstOrNull;
    return Padding(
      padding: const EdgeInsets.only(top: 28),
      child: Column(
        key: const Key('client-calls-section'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(header: true, child: Text('CLIENT', style: text.section)),
          const SizedBox(height: 6),
          TabPanel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(client?.name.isNotEmpty == true ? client!.name : 'No client on this ${terms.matter}', style: text.body.weight(600)),
                          const SizedBox(height: 2),
                          Text(
                            client == null || client.phone.isEmpty
                                ? 'No phone yet'
                                : '${prettyPhone(client.phone)}${client.language.isEmpty ? '' : ' · ${clientLanguages[client.language] ?? client.language}'}',
                            style: text.meta.copyWith(fontSize: 13.5),
                          ),
                        ],
                      ),
                    ),
                    if (client != null)
                      OutlinedButton(
                        key: const Key('client-contact-edit'),
                        style: compactButton(),
                        onPressed: () => ClientPhoneSheet.show(context, clientId: client.id, clientName: client.name, phone: client.phone, language: client.language),
                        child: Text(client.phone.isEmpty ? 'Add phone' : 'Edit'),
                      ),
                  ],
                ),
                for (final c in calls.take(3)) ...[
                  Divider(height: 24, color: status.border),
                  _CallRow(call: c),
                ],
              ],
            ),
          ),
          if (withGaps != null) ...[
            const SizedBox(height: 16),
            Text('STILL NEEDED', style: text.section),
            const SizedBox(height: 4),
            GapsPanel(conversationId: withGaps.id, matterId: matterId, gaps: withGaps.gaps, suggestedPhone: withGaps.extraction.clientPhone),
          ],
        ],
      ),
    );
  }
}

class _CallRow extends ConsumerStatefulWidget {
  const _CallRow({required this.call});

  final ClientCall call;

  @override
  ConsumerState<_CallRow> createState() => _CallRowState();
}

class _CallRowState extends ConsumerState<_CallRow> {
  var _busy = false;

  Future<void> _act(String action, String done) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await clientCallAction(ref.read(osApiProvider), widget.call.id, action);
      if (mounted) AppToast.show(context, done, tone: ToastTone.success);
    } catch (e) {
      if (mounted) showFailure(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final c = widget.call;
    final view = clientCallStatusView(c);
    final when = c.created == null ? '' : shortDateAt(c.created);
    return Column(
      key: Key('client-call-${c.id}'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Pill(label: view.label, tone: view.tone, icon: Icons.call_outlined),
            if (when.isNotEmpty) Text(when, style: text.meta.copyWith(fontSize: 12.5)),
            if (c.attempts > 1) Text('${c.attempts} tries', style: text.meta.copyWith(fontSize: 12.5)),
          ],
        ),
        if (c.summary.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(dedash(c.summary), style: text.body.copyWith(fontSize: 14.5, height: 1.4)),
        ],
        if (c.knownAnswers > 0) ...[
          const SizedBox(height: 4),
          Text('${c.knownAnswers} ${c.knownAnswers == 1 ? 'answer' : 'answers'} written to the matter', style: text.meta.copyWith(fontSize: 13)),
        ],
        if (c.status.pending)
          TextButton(
            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
            onPressed: _busy ? null : () => _act('cancel', 'Call cancelled'),
            child: const Text('Cancel the call'),
          )
        else if (c.status.retryable)
          TextButton(
            style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), padding: EdgeInsets.zero),
            onPressed: _busy ? null : () => _act('retry', 'Lisa will call again'),
            child: const Text('Call again'),
          ),
      ],
    );
  }
}

/// The advocate answers a gap themselves, typed or dictated
/// (`POST /conversations/:id {action: 'answer', gap, answer}`).
abstract final class AnswerGapSheet {
  static Future<void> show(BuildContext context, {required String conversationId, required ConversationGap gap}) => AppSheet.show<void>(
    context,
    useRootNavigator: true,
    title: 'Answer',
    child: _AnswerBody(conversationId: conversationId, gap: gap),
  );
}

class _AnswerBody extends ConsumerStatefulWidget {
  const _AnswerBody({required this.conversationId, required this.gap});

  final String conversationId;
  final ConversationGap gap;

  @override
  ConsumerState<_AnswerBody> createState() => _AnswerBodyState();
}

class _AnswerBodyState extends ConsumerState<_AnswerBody> {
  final _answer = TextEditingController();
  var _busy = false;

  @override
  void initState() {
    super.initState();
    _answer.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _answer.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final a = _answer.text.trim();
    if (a.isEmpty || _busy) return;
    setState(() => _busy = true);
    try {
      await ref.read(conversationApiProvider).answerGap(widget.conversationId, widget.gap.id, a);
      if (!mounted) return;
      AppToast.show(context, 'Answer written to the ${terms.matter}', tone: ToastTone.success);
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        showFailure(context, e, 'Not saved. Try again.');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(dedash(widget.gap.question.isEmpty ? widget.gap.field : widget.gap.question), style: text.body.weight(500)),
        const SizedBox(height: Space.stack),
        TextField(
          key: const Key('gap-answer-field'),
          controller: _answer,
          autofocus: true,
          minLines: 2,
          maxLines: 6,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(hintText: 'Type the answer, or dictate it'),
        ),
        Row(
          children: [
            DictateButton(controller: _answer, enabled: !_busy),
            Expanded(child: Text('Dictate in any language.', style: text.meta.copyWith(fontSize: 12.5))),
          ],
        ),
        DictationNotice(controller: _answer),
        const SizedBox(height: Space.stack),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            key: const Key('gap-answer-save'),
            onPressed: _busy || _answer.text.trim().isEmpty ? null : _save,
            child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Save answer'),
          ),
        ),
      ],
    );
  }
}
