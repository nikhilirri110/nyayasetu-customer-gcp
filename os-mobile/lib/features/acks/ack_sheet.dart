import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/opener.dart';
import '../../core/format.dart' show fileSize;
import '../../core/pb/live.dart';
import '../../core/pb/pb_client.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/section_title.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import '../matter_tabs/tab_kit.dart' show TabPanel, failureText;
import '../notes/notes_data.dart' show fileTokenProvider;
import '../today/today_common.dart' show SectionSkeleton;

/// Exactly what will happen, the one box to tick, Proceed and Cancel (spec
/// section 9). Proceed is live only once the box is ticked; there is no
/// "remember my choice".
class AckBody extends StatefulWidget {
  const AckBody({super.key, required this.kind, required this.payload, this.text = ackText, this.screenshot, this.onOpenDocument, required this.onProceed, required this.onCancel, this.busy = false});

  final AckKind kind;
  final AckPayload payload;

  /// The words agreed to (the server's copy of [ackText]).
  final String text;

  /// The page as it is now, when Lisa took a picture of it.
  final Widget? screenshot;
  final void Function(AckDocument doc)? onOpenDocument;
  final VoidCallback onProceed;
  final VoidCallback onCancel;
  final bool busy;

  @override
  State<AckBody> createState() => _AckBodyState();
}

class _AckBodyState extends State<AckBody> {
  var _checked = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final p = widget.payload;
    final action = p.action.isNotEmpty ? p.action : widget.kind.label;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Check exactly what will happen.', style: text.body.copyWith(height: 1.45)),
        const SizedBox(height: Space.stack),
        TabPanel(
          key: const Key('ack-what'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(action, style: text.title.copyWith(fontSize: 17)),
              if (p.site.isNotEmpty || p.url.isNotEmpty) Text([p.site, if (p.url.isNotEmpty && p.url != p.site) p.url].where((s) => s.isNotEmpty).join(' · '), style: text.meta),
              if (p.summary.isNotEmpty) ...[const SizedBox(height: 6), Text(p.summary, style: text.body)],
              if (p.fee.isNotEmpty) ...[const SizedBox(height: 6), Text('Fee: ${p.fee}', key: const Key('ack-fee'), style: text.body.weight(600))],
            ],
          ),
        ),
        if (p.fields.isNotEmpty) ...[
          const SizedBox(height: 16),
          const SectionTitle('What Lisa will fill in'),
          TabPanel(
            padding: EdgeInsets.zero,
            child: Column(
              children: [
                for (var i = 0; i < p.fields.length; i++) ...[
                  if (i > 0) Divider(height: 1, color: status.border),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(flex: 2, child: Text(p.fields[i].label, style: text.meta)),
                        const SizedBox(width: 8),
                        Expanded(flex: 3, child: SelectableText(p.fields[i].value.isEmpty ? '(empty)' : p.fields[i].value, style: text.body.weight(500))),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
        if (p.documents.isNotEmpty) ...[
          const SizedBox(height: 16),
          const SectionTitle('Documents'),
          for (final d in p.documents)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.description_outlined),
              title: Text(d.name),
              subtitle: Text([if (d.pages != null) '${d.pages} ${d.pages == 1 ? 'page' : 'pages'}', if (d.size != null) fileSize(d.size)].join(' · ')),
              trailing: widget.onOpenDocument != null && (d.source.isNotEmpty || d.url.isNotEmpty) ? TextButton(onPressed: () => widget.onOpenDocument!(d), child: const Text('Preview')) : null,
            ),
        ],
        if (widget.screenshot != null) ...[
          const SizedBox(height: 16),
          const SectionTitle('The page now'),
          ClipRRect(borderRadius: BorderRadius.circular(8), child: widget.screenshot!),
        ],
        const SizedBox(height: 16),
        CheckboxListTile(
          key: const Key('ack-check'),
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _checked,
          onChanged: widget.busy ? null : (v) => setState(() => _checked = v ?? false),
          title: Text(widget.text, style: text.body.copyWith(height: 1.45)),
        ),
        const SizedBox(height: Space.stack),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            key: const Key('ack-proceed'),
            onPressed: _checked && !widget.busy ? widget.onProceed : null,
            child: widget.busy ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Proceed'),
          ),
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: kDecisionButtonHeight,
          child: TextButton(key: const Key('ack-cancel'), onPressed: widget.busy ? null : widget.onCancel, child: const Text('Cancel')),
        ),
      ],
    );
  }
}

/// `POST /api/os/acks`, giving an acknowledgement with the exact text.
///
///  * [pending]: the id of the request Lisa made in her browser (status
///    `pending`); the server gives that record. [payload] is what the sheet
///    showed, checked by hash on the server.
///  * otherwise a direct acknowledgement ([kind] `no_appeal` or
///    `document_out`) is created over [payload], which must be the payload
///    the server asked about (a 428's `ack.payload`), or its hash will not
///    match when it is used.
Future<Map<String, dynamic>> postAck(OsApi api, {AckKind? kind, String? matter, String? browserTask, required Map<String, dynamic> payload, String? pending}) async {
  final r = await api.post<Map<String, dynamic>?>(
    '/acks',
    pending != null && pending.isNotEmpty
        ? {'id': pending, 'payload': payload, 'agree': true, 'text': ackText, 'device': 'phone'}
        : {
            'kind': ?kind?.wire,
            if (matter != null && matter.isNotEmpty) 'matter': matter,
            if (browserTask != null && browserTask.isNotEmpty) 'browser_task': browserTask,
            'payload': payload,
            'agree': true,
            'text': ackText,
            'device': 'phone',
          },
  );
  return r ?? const {};
}

/// `POST /api/os/acks {id, action: 'cancel'}`: the advocate said no; Lisa
/// does not do it (she sees the void record and stops).
Future<void> cancelAck(OsApi api, String id) => api.post<Object?>('/acks', {'id': id, 'action': 'cancel'});

/// The acknowledgement a 428 asks for (`{error, ack: {kind, text, payload}}`),
/// or null when [e] is not one.
Map<String, dynamic>? ackAsked(Object e) {
  if (e is! ApiError || e.status != 428) return null;
  final data = e.data;
  final ack = data is Map ? data['ack'] : null;
  final payload = ack is Map ? ack['payload'] : null;
  return payload is Map ? Map<String, dynamic>.from(payload) : null;
}

/// Asks the advocate to acknowledge [payload] (the server's, from a 428) in a
/// sheet and records it. Returns the acknowledgement's id, or null when they
/// cancelled (or it could not be recorded, which says so).
Future<String?> requestAck(BuildContext context, WidgetRef ref, {required AckKind kind, String? matter, String? browserTask, required Map<String, dynamic> payload}) async {
  final api = ref.read(osApiProvider);
  if (!context.mounted) return null;
  final busy = ValueNotifier(false);
  String? id;
  await AppSheet.show<void>(
    context,
    title: 'Before Lisa goes ahead',
    useRootNavigator: true,
    hold: busy,
    child: Builder(
      builder: (sheet) => ValueListenableBuilder<bool>(
        valueListenable: busy,
        builder: (_, b, _) => AckBody(
          kind: kind,
          payload: AckPayload.fromJson(payload),
          text: ackText,
          busy: b,
          onCancel: () => Navigator.of(sheet).pop(),
          onProceed: () async {
            busy.value = true;
            try {
              final r = await postAck(api, kind: kind, matter: matter, browserTask: browserTask, payload: payload);
              id = '${r['id'] ?? ''}';
              busy.value = false;
              if (sheet.mounted) Navigator.of(sheet).pop();
            } catch (e) {
              busy.value = false;
              if (sheet.mounted) {
                AppToast.show(
                  sheet,
                  e is ApiError && e.isNotFound ? 'Acknowledgements are not on your site yet. Try again later.' : failureText(e),
                  tone: ToastTone.error,
                );
              }
            }
          },
        ),
      ),
    ),
  );
  busy.dispose();
  return (id ?? '').isEmpty ? null : id;
}

/// The push target `/acks/:id`: an acknowledgement Lisa is waiting for on a
/// court site ("Lisa needs your OK to submit the filing").
class AckScreen extends ConsumerStatefulWidget {
  const AckScreen({super.key, required this.id});

  final String id;

  @override
  ConsumerState<AckScreen> createState() => _AckScreenState();
}

class _AckScreenState extends ConsumerState<AckScreen> {
  var _busy = false;

  /// Gives Lisa's request: the record turns `given` and her browser, which
  /// is polling it, re-checks the page and carries on. Nothing is sent to the
  /// task itself.
  Future<void> _proceed(Acknowledgement a) async {
    setState(() => _busy = true);
    try {
      await postAck(ref.read(osApiProvider), payload: a.payload.raw, pending: a.id);
      if (!mounted) return;
      AppToast.show(context, 'Acknowledged. Lisa goes ahead.', tone: ToastTone.success);
      if (a.browserTask.isNotEmpty) {
        context.pushReplacement(AppRoutes.browserTask(a.browserTask));
      } else {
        Navigator.of(context).maybePop();
      }
    } catch (e) {
      if (mounted) AppToast.show(context, failureText(e), tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cancel(Acknowledgement a) async {
    try {
      await cancelAck(ref.read(osApiProvider), a.id);
    } catch (_) {
      // Already answered or ended: Lisa stops either way.
    }
    if (mounted) Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    final async = ref.watch(liveRecordProvider(LiveRecordQuery('acknowledgements', widget.id)));
    final bottom = MediaQuery.paddingOf(context).bottom;
    Widget body;
    if (async.hasValue) {
      final a = Acknowledgement.fromRecord(async.value!);
      if (!a.open) {
        body = EmptyState(
          icon: Icons.verified_outlined,
          title: a.status == AckStatus.void_ ? 'This was cancelled' : 'Already acknowledged',
          body: a.status == AckStatus.void_ ? 'Something changed after it was asked. Lisa asks again when she is ready.' : 'Nothing more is needed here.',
        );
      } else {
        final token = ref.watch(fileTokenProvider).value;
        final shot = a.screenshot.isEmpty || token == null
            ? null
            : Image.network(
                ref.read(pbProvider).files.getUrl(async.value!, a.screenshot, token: token.isEmpty ? null : token).toString(),
                errorBuilder: (_, _, _) => const SizedBox.shrink(),
              );
        body = ListView(
          padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
          children: [
            AckBody(
              kind: a.kind,
              payload: a.payload,
              text: ackText,
              screenshot: shot,
              busy: _busy,
              onOpenDocument: (d) async {
                try {
                  if (d.source.isNotEmpty) await ref.read(fileOpenerProvider).openSource(d.source);
                } catch (e) {
                  if (context.mounted) AppToast.show(context, failureText(e), tone: ToastTone.error);
                }
              },
              onProceed: () => _proceed(a),
              onCancel: () => _cancel(a),
            ),
          ],
        );
      }
    } else if (async.hasError) {
      final e = async.error;
      body = e is ApiError && (e.isNotFound || e.isForbidden)
          ? const ErrorState.removed(message: 'This request is no longer here.')
          : ErrorState(title: "Couldn't load this", message: e is ApiError ? e.message : null, onRetry: () => ref.invalidate(liveRecordProvider(LiveRecordQuery('acknowledgements', widget.id))));
    } else {
      body = const Padding(padding: EdgeInsets.all(16), child: SectionSkeleton(rows: 4));
    }
    return DetailScreen(title: 'Your OK is needed', child: body);
  }
}
