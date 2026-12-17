import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/platform_only_screen.dart' show webLauncherProvider;
import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/error_state.dart';
import '../../ui/external_link.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/pill.dart';
import '../../ui/section_title.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../matters/matter_picker.dart';
import '../matters/shell_matters.dart';
import 'email_body.dart';
import 'import_sheet.dart';
import 'inbox_data.dart';
import 'inbox_screen.dart' show UrgencyTag;

/// One email: what it says (untrusted, shown safely), why Lisa put it where
/// she did, and what the lawyer can do with it. Lisa reads it and drafts a
/// reply into the lawyer's own mailbox (never sends), files it under a
/// matter or imports it. Leads open the new-matter form.
class InboxItemScreen extends ConsumerWidget {
  const InboxItemScreen({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final item = ref.watch(liveRecordProvider(LiveRecordQuery('inbox_items', id)));
    final Widget body;
    if (item.hasValue) {
      body = _Detail(item: InboxItem.fromRecord(item.value!));
    } else if (item.hasError) {
      final err = item.error;
      body = err is ApiError && err.isForbidden
          ? const ErrorState.noAccess()
          : (err is ApiError && err.isNotFound)
              ? const ErrorState.removed(message: 'The email may have been removed from your inbox.')
              : ErrorState(title: "Couldn't load this email", message: err is ApiError ? err.message : null, onRetry: () => ref.invalidate(liveRecordProvider(LiveRecordQuery('inbox_items', id))));
    } else {
      body = const SkeletonList(count: 4);
    }
    return DetailScreen(title: 'Inbox', fallback: AppRoutes.inbox, child: body);
  }
}

class _Detail extends ConsumerStatefulWidget {
  const _Detail({required this.item});

  final InboxItem item;

  @override
  ConsumerState<_Detail> createState() => _DetailState();
}

class _DetailState extends ConsumerState<_Detail> {
  String? _busy;
  late String _fileTo = _defaultMatter;
  var _remember = true;

  InboxItem get item => widget.item;

  String get _defaultMatter => item.matter.isNotEmpty ? item.matter : (item.candidates.isEmpty ? '' : item.candidates.first.matter);

  @override
  void didUpdateWidget(_Detail old) {
    super.didUpdateWidget(old);
    if (old.item.matter != item.matter || old.item.id != item.id) _fileTo = _defaultMatter;
  }

  /// Runs one action; true when the server took it.
  Future<bool> _run(String key, Map<String, Object?> body, {String? ok, bool leave = false}) async {
    if (_busy != null) return false;
    setState(() => _busy = key);
    try {
      await ref.read(inboxActionsProvider).email(item.id, body);
      if (!mounted) return true;
      if (ok != null) AppToast.show(context, ok, tone: ToastTone.success);
      if (leave && context.canPop()) context.pop();
      return true;
    } catch (e) {
      if (mounted) AppToast.show(context, e is ApiError ? 'Not done. ${e.message}' : 'Not done. Try again.', tone: ToastTone.error);
      return false;
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _lead(Lead lead, String action) async {
    if (_busy != null) return;
    setState(() => _busy = 'lead-$action');
    try {
      await ref.read(inboxActionsProvider).lead(lead.id, action);
      if (mounted) AppToast.show(context, action == 'reject' ? 'Marked not a fit' : 'Marked waiting for information', tone: ToastTone.success);
    } catch (e) {
      if (mounted) AppToast.show(context, e is ApiError ? 'Not done. ${e.message}' : 'Not done. Try again.', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  void _read() => _run('read', {'action': 'read', if (item.matter.isNotEmpty) 'matter': item.matter});

  Future<void> _more({required bool done, required bool quarantined}) async {
    final picked = await showAdaptiveMenu(
      context,
      actions: [
        if (!done) const SheetAction('reject', Icons.close_rounded, 'Reject', destructive: true, symbol: 'xmark'),
        if (!quarantined) const SheetAction('quarantine', Icons.gpp_maybe_outlined, 'Move to quarantine', symbol: 'exclamationmark.shield'),
        const SheetAction('mute', Icons.notifications_off_outlined, 'Never show this sender', symbol: 'bell.slash'),
      ],
    );
    if (!mounted) return;
    switch (picked) {
      case 'reject':
        await _run('reject', {'action': 'reject'}, ok: 'Rejected', leave: true);
      case 'quarantine':
        await _run('quarantine', {'action': 'quarantine'}, ok: 'Moved to quarantine');
      case 'mute':
        final yes = await showAdaptiveConfirm(
          context,
          title: 'Never show mail from ${item.fromEmail}?',
          body: 'New mail from this sender goes straight to Done. It stays in your mailbox; only the Inbox here hides it.',
          confirmLabel: 'Hide this sender',
          fallback: () => showDialog<bool>(
            context: context,
            builder: (d) => AlertDialog(
              title: Text('Never show mail from ${item.fromEmail}?'),
              content: const Text('New mail from this sender goes straight to Done. It stays in your mailbox; only the Inbox here hides it.'),
              actions: [
                TextButton(onPressed: () => Navigator.of(d).pop(false), child: const Text('Cancel')),
                FilledButton(onPressed: () => Navigator.of(d).pop(true), child: const Text('Hide this sender')),
              ],
            ),
          ),
        );
        if (yes == true) await _run('mute', {'action': 'mute'}, ok: 'Sender hidden', leave: true);
    }
  }

  Future<void> _pickCategory() async {
    final current = item.category;
    final picked = await AppSheet.show<InboxCategory>(
      context,
      useRootNavigator: true,
      title: 'Move to',
      child: Builder(
        builder: (sheet) {
          final text = AppText.of(sheet);
          final status = StatusColors.of(sheet);
          return Column(
            children: [
              for (final c in choosableCategories)
                Semantics(
                  button: true,
                  selected: c == current,
                  child: InkWell(
                    onTap: () => Navigator.of(sheet).pop(c),
                    child: Container(
                      constraints: const BoxConstraints(minHeight: kMinTouchTarget + 4),
                      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
                      child: Row(
                        children: [
                          Expanded(child: Text(categoryLabel(c), style: text.body.weight(c == current ? 500 : 400))),
                          if (c == current) Icon(Icons.check_rounded, size: 18, color: Theme.of(sheet).colorScheme.primary),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
    if (picked != null && picked != current) await _run('category', {'action': 'category', 'category': picked.wire}, ok: 'Moved');
  }

  void _openLink(String href) =>
      openExternalLink(context, href, siteBase: ref.read(siteProvider).baseUrl, launch: ref.read(webLauncherProvider));

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final me = ref.watch(meProvider.select((u) => u?.id ?? ''));
    final matters = ref.watch(shellMattersProvider);
    final choosable = matters.live.where((m) => m.status != MatterStatus.closed).toList();
    final leadRecords = ref.watch(liveListProvider(LiveQuery('leads', filter: 'inbox_item = "${item.id}"', perPage: 1))).value;
    final lead = (leadRecords == null || leadRecords.isEmpty) ? null : Lead.fromRecord(leadRecords.first);
    final jobRecords = me.isEmpty
        ? null
        : ref.watch(liveListProvider(LiveQuery('lisa_jobs', filter: 'user = "$me" && kind = "email_read" && ref = "${item.id}"', perPage: 1, fields: 'id,ref,status,error,created'))).value;
    final job = (jobRecords == null || jobRecords.isEmpty) ? null : EmailReadJob.fromRecord(jobRecords.first);
    final mail = mailConnectorOf(ref.watch(liveListProvider(connectorsQuery)).value);
    final vendor = mail?.vendor == ConnectorVendor.microsoft ? 'Outlook' : 'Gmail';

    final quarantined = item.queue == InboxQueue.quarantine;
    final done = isDone(item);
    final linked = item.matter.isEmpty ? null : matters.all[item.matter];
    final reading = job?.running ?? false;
    final failed = job?.failed ?? false;
    final busy = _busy != null;
    final when = item.receivedAt ?? item.created;

    Widget spinnerOr(String key, IconData icon, {bool also = false}) => _busy == key || also
        ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
        : Icon(icon, size: 18);

    final actions = <Widget>[
      if (quarantined) ...[
        OutlinedButton.icon(onPressed: busy ? null : () => _run('release', {'action': 'release'}, ok: 'Released from quarantine'), icon: spinnerOr('release', Icons.verified_user_outlined), label: const Text('Release')),
        TextButton.icon(onPressed: busy ? null : () => _run('archive', {'action': 'archive'}, ok: 'Archived', leave: true), icon: const Icon(Icons.archive_outlined, size: 18), label: const Text('Keep it out')),
      ] else if (done)
        OutlinedButton.icon(onPressed: busy ? null : () => _run('restore', {'action': 'restore'}, ok: 'Back in the inbox'), icon: spinnerOr('restore', Icons.restore_rounded), label: const Text('Restore'))
      else ...[
        if (lead == null)
          FilledButton.icon(
            onPressed: busy || reading ? null : _read,
            icon: _busy == 'read' || reading
                ? SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary))
                : const Icon(Icons.auto_awesome_outlined, size: 18),
            label: Text(item.read != null ? 'Read again' : 'Read with Lisa'),
          ),
        OutlinedButton.icon(
          onPressed: busy ? null : () => ImportSheet.show(context, item: item, matters: choosable, defaultMatter: _fileTo),
          icon: const Icon(Icons.drive_file_move_outline, size: 18),
          label: Text('Import to ${terms.matter}'),
        ),
        if (item.status == InboxStatus.fresh)
          TextButton.icon(onPressed: busy ? null : () => _run('reviewed', {'action': 'reviewed'}, ok: 'Marked reviewed'), icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Reviewed')),
        TextButton.icon(onPressed: busy ? null : () => _run('archive', {'action': 'archive'}, ok: 'Archived', leave: true), icon: const Icon(Icons.archive_outlined, size: 18), label: const Text('Archive')),
      ],
      IconButton(tooltip: 'More actions', onPressed: busy ? null : () => _more(done: done, quarantined: quarantined), icon: const Icon(Icons.more_horiz_rounded)),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const ConnectivityBanner(),
        Expanded(
          child: ListView(
            padding: EdgeInsets.fromLTRB(16, 12, 16, MediaQuery.paddingOf(context).bottom + 32),
            children: [
              Text(item.subject.isEmpty ? '(no subject)' : item.subject, style: text.display.copyWith(fontSize: 24, height: 1.2), textScaler: headlineScaler(context)),
              const SizedBox(height: Space.x3),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  UrgencyTag(urgency: item.urgency),
                  if (item.category != InboxCategory.unknown)
                    Pill(
                      label: categoryLabel(item.category),
                      tone: item.category == InboxCategory.spamOrPhishing ? Tone.blocked : (item.category == InboxCategory.newLead ? Tone.primary : Tone.muted),
                    ),
                  if (item.needsReply) const Pill(label: 'Expects a reply', tone: Tone.judgment),
                  if (done) Pill(label: doneLabel(item.status)),
                  if (linked != null)
                    InkWell(
                      onTap: () => context.push(AppRoutes.matter(linked.id)),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                        child: Align(widthFactor: 1, child: Text(linked.name, style: text.meta.copyWith(color: scheme.primary, fontSize: 14).weight(500))),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: Space.stack),
              _Field(label: 'From', value: item.fromName.isNotEmpty && item.fromEmail.isNotEmpty ? '${item.fromName} <${item.fromEmail}>' : senderName(item)),
              if (item.to.isNotEmpty) _Field(label: 'To', value: item.to.join(', ')),
              if (item.cc.isNotEmpty) _Field(label: 'Cc', value: item.cc.join(', ')),
              if (when != null) _Field(label: 'Received', value: '${dateTime(when.toIso8601String())} (${agoAt(when)})'),
              if (item.webLink.isNotEmpty)
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    style: TextButton.styleFrom(padding: EdgeInsets.zero),
                    onPressed: () => _openLink(item.webLink),
                    icon: const Icon(Icons.open_in_new_rounded, size: 16),
                    label: Text('Open in $vendor'),
                  ),
                ),
              if (quarantined) ...[
                const SizedBox(height: Space.stack),
                _Notice(
                  tone: Tone.blocked,
                  icon: Icons.gpp_bad_outlined,
                  title: 'Quarantined',
                  body: '${item.quarantineReason.isNotEmpty ? item.quarantineReason : 'Lisa held this email back.'} Lisa does not read or import it. Links and attachments are not opened.',
                ),
              ],
              const SizedBox(height: Space.stack),
              Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: actions),
              if (lead != null && !quarantined) ...[
                const SizedBox(height: 20),
                _LeadCard(
                  lead: lead,
                  matterName: lead.convertedMatter.isEmpty ? '' : (matters.all[lead.convertedMatter]?.name ?? 'a ${terms.matter}'),
                  busy: busy,
                  reading: reading || _busy == 'read',
                  onOpenMatter: () => context.push(Uri(path: AppRoutes.newMatter, queryParameters: {'lead': lead.id}).toString()),
                  onShowMatter: () => context.push(AppRoutes.matter(lead.convertedMatter)),
                  onAsk: _read,
                  onWaiting: () => _lead(lead, 'info_requested'),
                  onReject: () => _lead(lead, 'reject'),
                ),
              ],
              if ((reading || failed) && item.read == null) ...[
                const SizedBox(height: 20),
                Row(
                  children: [
                    if (reading) ...[
                      const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                      const SizedBox(width: 8),
                      Text('Lisa is reading', style: text.meta.copyWith(fontSize: 14)),
                    ] else
                      Expanded(child: Text('Lisa could not read it: ${job!.error}', style: text.meta.copyWith(fontSize: 14, color: status.blocked))),
                  ],
                ),
              ],
              if (item.read != null) ...[
                const SizedBox(height: 20),
                _LisaRead(item: item, vendor: vendor, reading: reading, onOpen: _openLink),
              ],
              const SizedBox(height: 24),
              const SectionTitle('Email'),
              _Card(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    EmailBody(content: item.snippet),
                    if (!quarantined && item.snippet.length >= 1990) ...[
                      const SizedBox(height: 8),
                      Text('Shortened. Lisa reads the whole email when you ask.', style: text.meta.copyWith(fontSize: 12.5)),
                    ],
                  ],
                ),
              ),
              if (item.attachments.isNotEmpty) ...[
                const SizedBox(height: Space.x3),
                for (final a in item.attachments) _AttachmentRow(attachment: a),
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    'Attachments open from the ${terms.matter} once imported, or in your mail app.',
                    style: text.meta.copyWith(fontSize: 12.5),
                  ),
                ),
              ],
              if (!quarantined && !done) ...[
                const SizedBox(height: 24),
                SectionTitle('File under a ${terms.matter}'),
                MatterField(matters: choosable, value: _fileTo, onChanged: (v) => setState(() => _fileTo = v), enabled: !busy),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _remember,
                  onChanged: (v) => setState(() => _remember = v ?? false),
                  title: Text('Remember this sender for the ${terms.matter}', style: text.body.copyWith(fontSize: 14)),
                ),
                Align(
                  alignment: Alignment.centerLeft,
                  child: OutlinedButton.icon(
                    onPressed: _fileTo.isEmpty || busy || _fileTo == item.matter
                        ? null
                        : () => _run('link', {'action': 'link', 'matter': _fileTo, 'remember': _remember}, ok: 'Filed under the matter'),
                    icon: spinnerOr('link', Icons.folder_open_outlined),
                    label: const Text('File'),
                  ),
                ),
              ],
              const SizedBox(height: 24),
              _WhyHere(item: item, busy: busy, onCategory: _pickCategory),
            ],
          ),
        ),
      ],
    );
  }
}

class _Field extends StatelessWidget {
  const _Field({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 72, child: Text(label, style: text.meta.copyWith(fontSize: 14))),
          Expanded(child: SelectableText(value, style: text.body.copyWith(fontSize: 14))),
        ],
      ),
    );
  }
}

class _Card extends StatelessWidget {
  const _Card({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerLowest,
        border: Border.all(color: status.border),
        borderRadius: BorderRadius.circular(12),
      ),
      child: child,
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.tone, required this.icon, required this.title, required this.body});

  final Tone tone;
  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final colors = ToneColors.of(context, tone);
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: colors.background,
          border: Border.all(color: colors.foreground.withValues(alpha: 0.3)),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 18, color: colors.foreground),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: text.body.copyWith(color: colors.foreground, fontSize: 14).weight(500)),
                  const SizedBox(height: 2),
                  Text(body, style: text.body.copyWith(fontSize: 14)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _AttachmentRow extends StatelessWidget {
  const _AttachmentRow({required this.attachment});

  final InboxAttachment attachment;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final a = attachment;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          Icon(Icons.attach_file_rounded, size: 16, color: status.mutedFg),
          const SizedBox(width: 6),
          Expanded(child: Text(a.name, style: text.body.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis)),
          const SizedBox(width: 8),
          Text(fileSize(a.size), style: text.mono.copyWith(fontSize: 12, color: status.mutedFg)),
          if (a.risky.isNotEmpty) ...[
            const SizedBox(width: 8),
            Pill(label: a.risky == 'archive' ? 'Archive, not opened' : 'Executable or macro', tone: Tone.blocked, icon: Icons.warning_amber_rounded),
          ],
        ],
      ),
    );
  }
}

class _LeadCard extends StatelessWidget {
  const _LeadCard({
    required this.lead,
    required this.matterName,
    required this.busy,
    required this.reading,
    required this.onOpenMatter,
    required this.onShowMatter,
    required this.onAsk,
    required this.onWaiting,
    required this.onReject,
  });

  final Lead lead;
  final String matterName;
  final bool busy;
  final bool reading;
  final VoidCallback onOpenMatter;
  final VoidCallback onShowMatter;
  final VoidCallback onAsk;
  final VoidCallback onWaiting;
  final VoidCallback onReject;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final tone = switch (lead.status) {
      LeadStatus.converted => Tone.ok,
      LeadStatus.rejected => Tone.muted,
      _ => Tone.primary,
    };
    return _Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SectionTitle('Prospective client', action: Pill(label: leadStatusLabel(lead.status), tone: tone)),
          Text.rich(
            TextSpan(
              text: lead.name.isNotEmpty ? lead.name : lead.email,
              children: [if (lead.name.isNotEmpty && lead.email.isNotEmpty) TextSpan(text: '  ${lead.email}', style: TextStyle(color: status.mutedFg))],
            ),
            style: text.body.copyWith(fontSize: 14.5),
          ),
          if (lead.convertedMatter.isNotEmpty)
            TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: onShowMatter, child: Text('Now $matterName')),
          if (lead.status != LeadStatus.converted) ...[
            const SizedBox(height: Space.x3),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                FilledButton.icon(onPressed: onOpenMatter, icon: const Icon(Icons.person_add_alt_outlined, size: 18), label: Text('Open new ${terms.matter}')),
                OutlinedButton.icon(
                  onPressed: busy || reading ? null : onAsk,
                  icon: reading ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_awesome_outlined, size: 18),
                  label: const Text('Ask for details'),
                ),
                if (lead.status != LeadStatus.infoRequested) TextButton(onPressed: busy ? null : onWaiting, child: const Text('Waiting for info')),
                if (lead.status != LeadStatus.rejected) TextButton(onPressed: busy ? null : onReject, child: Text('Not a fit', style: TextStyle(color: busy ? null : scheme.error))),
              ],
            ),
          ],
          const SizedBox(height: 8),
          Text('No ${terms.matter} is opened until you submit the new-${terms.matter} form. Run the conflict check there.', style: text.meta.copyWith(fontSize: 12.5)),
        ],
      ),
    );
  }
}

/// What Lisa made of the email, and the reply she drafted for the lawyer to
/// edit and save into their own mailbox.
class _LisaRead extends ConsumerStatefulWidget {
  const _LisaRead({required this.item, required this.vendor, required this.reading, required this.onOpen});

  final InboxItem item;
  final String vendor;
  final bool reading;
  final void Function(String href) onOpen;

  @override
  ConsumerState<_LisaRead> createState() => _LisaReadState();
}

class _LisaReadState extends ConsumerState<_LisaRead> {
  late final _reply = TextEditingController(text: widget.item.read?.reply ?? '');
  var _saving = false;

  @override
  void didUpdateWidget(_LisaRead old) {
    super.didUpdateWidget(old);
    final was = old.item.read;
    final now = widget.item.read;
    if (was?.reply != now?.reply || was?.at != now?.at) _reply.text = now?.reply ?? '';
  }

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      final d = await ref.read(inboxActionsProvider).email(widget.item.id, {'action': 'draft', 'body': _reply.text});
      if (!mounted) return;
      HapticFeedback.lightImpact();
      final url = d['url'] is String ? d['url'] as String : '';
      AppToast.show(
        context,
        'Draft saved in ${widget.vendor}. Not sent: review and send it from your mailbox.',
        tone: ToastTone.success,
        actionLabel: url.isEmpty ? null : 'Open',
        onAction: url.isEmpty ? null : () => widget.onOpen(url),
      );
    } catch (e) {
      if (mounted) AppToast.show(context, e is ApiError ? 'Draft not saved. ${e.message}' : 'Draft not saved. Try again.', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final r = widget.item.read!;
    final judgment = ToneColors.of(context, Tone.judgment);
    Widget bullets(List<String> lines) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final s in lines)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [Text('•  ', style: text.body.copyWith(fontSize: 14.5)), Expanded(child: Text(s, style: text.body.copyWith(fontSize: 14.5, height: 1.45)))],
            ),
          ),
      ],
    );
    return _Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SectionTitle(
            'Lisa read it',
            action: widget.reading
                ? Row(mainAxisSize: MainAxisSize.min, children: [const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2)), const SizedBox(width: 6), Text('Reading again', style: text.meta.copyWith(fontSize: 12))])
                : (r.at == null ? const LisaMark(size: 16) : Text(agoAt(r.at), style: text.meta.copyWith(fontSize: 12))),
          ),
          if (r.injectionWarning.isNotEmpty) ...[
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: judgment.background, borderRadius: BorderRadius.circular(10)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.warning_amber_rounded, size: 18, color: judgment.foreground),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text.rich(
                      TextSpan(children: [const TextSpan(text: 'Caution: ', style: TextStyle(fontWeight: FontWeight.w600)), TextSpan(text: r.injectionWarning)]),
                      style: text.body.copyWith(fontSize: 14),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: Space.x3),
          ],
          if (r.summary.isNotEmpty) bullets(r.summary),
          if (r.requests.isNotEmpty) ...[
            const SizedBox(height: Space.x3),
            Text('They ask for', style: text.meta.copyWith(fontSize: 13).weight(500)),
            const SizedBox(height: 4),
            bullets(r.requests),
          ],
          if (r.deadlines.isNotEmpty) ...[
            const SizedBox(height: Space.x3),
            Text('Dates found', style: text.meta.copyWith(fontSize: 13).weight(500)),
            const SizedBox(height: 4),
            for (final d in r.deadlines)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text.rich(
                  TextSpan(children: [TextSpan(text: d.dueText, style: const TextStyle(fontWeight: FontWeight.w600)), TextSpan(text: ': ${d.title}')]),
                  style: text.body.copyWith(fontSize: 14.5),
                ),
              ),
            Text(
              widget.item.matter.isNotEmpty
                  ? "Proposed to the ${terms.matter}'s dates. Approve them in Approvals."
                  : 'File the email under a ${terms.matter} and read it again to propose these dates.',
              style: text.meta.copyWith(fontSize: 12.5),
            ),
          ],
          // Only when Lisa wrote a reply (the web's `r.reply !== undefined`).
          if (r.hasReply) ...[
            const SizedBox(height: 14),
            TextField(
              controller: _reply,
              minLines: 5,
              maxLines: 12,
              keyboardType: TextInputType.multiline,
              textCapitalization: TextCapitalization.sentences,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(labelText: 'Draft reply', alignLabelWithHint: true),
            ),
            const SizedBox(height: Space.x3),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                OutlinedButton(
                  onPressed: _saving || _reply.text.trim().length < 2 ? null : _save,
                  child: _saving ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : Text('Save as draft in ${widget.vendor}'),
                ),
                if (r.draftUrl.isNotEmpty)
                  TextButton.icon(onPressed: () => widget.onOpen(r.draftUrl), icon: const Icon(Icons.open_in_new_rounded, size: 16), label: const Text('Open draft')),
              ],
            ),
            const SizedBox(height: 4),
            Text('CouncilGPT never sends it. You send it from your mailbox.', style: text.meta.copyWith(fontSize: 12.5)),
          ],
        ],
      ),
    );
  }
}

/// Why Lisa put it here: the matters it may belong to, the rules that fired,
/// who sorted it, and a way to move it.
class _WhyHere extends StatelessWidget {
  const _WhyHere({required this.item, required this.busy, required this.onCategory});

  final InboxItem item;
  final bool busy;
  final VoidCallback onCategory;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final sortedBy = item.triagedBy == 'lawyer'
        ? 'You sorted this.'
        : item.decisionModel.isNotEmpty
            ? 'Sorted by rules and a decision model (${item.decisionModel}).'
            : item.decisionSkipped.isNotEmpty
                ? '${item.decisionSkipped}.'
                : 'Sorted by rules.';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionTitle('Why it is here'),
        for (final c in item.candidates)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Text.rich(
              TextSpan(children: [
                TextSpan(text: c.name.isEmpty ? 'A ${terms.matter}' : c.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                TextSpan(text: ' (${scoreWord(c.score)})${c.reasons.isEmpty ? '' : ': ${c.reasons.join('; ')}'}', style: TextStyle(color: status.mutedFg)),
              ]),
              style: text.body.copyWith(fontSize: 14),
            ),
          ),
        for (final s in item.signals) Padding(padding: const EdgeInsets.only(bottom: 2), child: Text('•  $s', style: text.meta.copyWith(fontSize: 13.5))),
        const SizedBox(height: 6),
        Text(sortedBy, style: text.meta.copyWith(fontSize: 13.5)),
        const SizedBox(height: 6),
        Row(
          children: [
            Text('Wrong place?', style: text.meta.copyWith(fontSize: 13.5)),
            const SizedBox(width: 4),
            TextButton(onPressed: busy ? null : onCategory, child: const Text('Move it')),
          ],
        ),
      ],
    );
  }
}
