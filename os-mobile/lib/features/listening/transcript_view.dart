import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../data/citations.dart' show dedash;
import '../../data/models.dart';
import '../../ui/sheet.dart';
import '../../app/theme/spacing.dart';
import '../matter_tabs/tab_kit.dart' show showFailure;
import 'conversation_data.dart';
import 'speaker_palette.dart';

/// A speaker's badge: their colour (the shared palette, by label), the name
/// when Lisa is sure of it or "Speaker A", and the role under it when known.
/// Tappable when [onTap] is given.
class SpeakerBadge extends StatelessWidget {
  const SpeakerBadge({super.key, required this.label, required this.text, this.onTap, this.compact = false});

  final String label;
  final SpeakerBadgeText text;
  final VoidCallback? onTap;

  /// Smaller, for each line of the transcript.
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final colors = speakerColorsOf(context, label);
    final type = AppText.of(context);
    final title = type.body.copyWith(fontSize: compact ? 13 : 14, height: 1.2, color: colors.foreground).weight(600);
    final role = type.meta.copyWith(fontSize: compact ? 11 : 12, height: 1.2, color: colors.foreground.withValues(alpha: 0.85));
    final body = Padding(
      padding: EdgeInsets.symmetric(horizontal: compact ? 10 : 12, vertical: compact ? 4 : 7),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(shape: BoxShape.circle, color: colors.foreground)),
          SizedBox(width: compact ? 6 : 8),
          Flexible(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(text.title, style: title, maxLines: 1, overflow: TextOverflow.ellipsis),
                if (text.role.isNotEmpty) Text(text.role, style: role, maxLines: 1, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          if (onTap != null && !compact) ...[
            const SizedBox(width: 6),
            Icon(Icons.edit_outlined, size: 14, color: colors.foreground),
          ],
        ],
      ),
    );
    final radius = BorderRadius.circular(compact ? 10 : 12);
    return Semantics(
      button: onTap != null,
      label: onTap != null ? '${text.spoken}. Double tap to change' : text.spoken,
      excludeSemantics: true,
      child: Material(
        color: colors.background,
        shape: RoundedRectangleBorder(borderRadius: radius, side: BorderSide(color: colors.foreground.withValues(alpha: 0.22))),
        child: onTap == null
            ? body
            : InkWell(
                key: Key('voice-$label'),
                borderRadius: radius,
                onTap: onTap,
                child: ConstrainedBox(constraints: BoxConstraints(minHeight: compact ? 0 : kMinTouchTarget), child: Align(widthFactor: 1, child: body)),
              ),
      ),
    );
  }
}

/// What the lawyer changed in [SpeakerEditSheet]: null fields were left alone.
@immutable
class SpeakerEdit {
  const SpeakerEdit({this.role, this.name});

  final SpeakerRole? role;

  /// The new name; empty clears it.
  final String? name;

  bool get isEmpty => role == null && name == null;
}

/// The longest name the server keeps.
const speakerNameMax = 80;

/// Who a voice is: one tap on a role (Advocate, Client, Other) saves it, or
/// type the person's name and save. Completes with what changed, or null.
class SpeakerEditSheet extends StatefulWidget {
  const SpeakerEditSheet({super.key, required this.label, required this.role, required this.name});

  final String label;
  final SpeakerRole role;
  final String name;

  static Future<SpeakerEdit?> show(BuildContext context, {required String label, required SpeakerRole role, required String name}) =>
      AppSheet.show<SpeakerEdit>(context, title: 'Who is ${speakerFallbackName(label)}?', useRootNavigator: true, child: SpeakerEditSheet(label: label, role: role, name: name));

  @override
  State<SpeakerEditSheet> createState() => _SpeakerEditSheetState();
}

class _SpeakerEditSheetState extends State<SpeakerEditSheet> {
  late final _name = TextEditingController(text: widget.name);

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  String? get _changedName {
    final n = _name.text.trim();
    return n == widget.name.trim() ? null : n;
  }

  void _done(SpeakerEdit edit) => Navigator.of(context).pop(edit.isEmpty ? null : edit);

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final colors = speakerColorsOf(context, widget.label);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Role', style: text.meta),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final r in const [SpeakerRole.advocate, SpeakerRole.client, SpeakerRole.other])
              ChoiceChip(
                key: Key('speaker-role-${r.wire}'),
                label: Text(r.label),
                selected: widget.role == r,
                selectedColor: colors.background,
                labelStyle: widget.role == r ? TextStyle(color: colors.foreground) : null,
                // One tap saves the role (with the name too, if it was changed).
                onSelected: (_) => _done(SpeakerEdit(role: r == widget.role ? null : r, name: _changedName)),
              ),
          ],
        ),
        const SizedBox(height: 18),
        TextField(
          key: const Key('speaker-name'),
          controller: _name,
          maxLength: speakerNameMax,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(labelText: 'Name', hintText: 'For example Devi Supriya'),
          onChanged: (_) => setState(() {}),
          onSubmitted: (_) => _done(SpeakerEdit(name: _changedName)),
        ),
        const SizedBox(height: Space.stack),
        SizedBox(
          height: kDecisionButtonHeight,
          child: FilledButton(
            key: const Key('speaker-save'),
            onPressed: _changedName == null ? null : () => _done(SpeakerEdit(name: _changedName)),
            child: const Text('Save name'),
          ),
        ),
      ],
    );
  }
}

/// Who said what, live while Lisa listens. The voices sit on top, each in its
/// own colour: one tap on a voice opens who it is (role and name), and Swap
/// trades the advocate's and the client's when Lisa has them the wrong way round.
class TranscriptView extends ConsumerStatefulWidget {
  const TranscriptView({super.key, required this.conversation, this.editable = true, this.live = false});

  final Conversation conversation;

  /// Roles and names can be changed (not while recording, before Lisa has read it).
  final bool editable;

  /// Still recording: roles are not known yet, so badges say only "Speaker A".
  final bool live;

  @override
  ConsumerState<TranscriptView> createState() => _TranscriptViewState();
}

class _TranscriptViewState extends ConsumerState<TranscriptView> {
  /// Roles and names just changed here, shown at once while the server catches up.
  final _roles = <String, SpeakerRole>{};
  final _names = <String, String>{};
  var _busy = false;

  SpeakerRole _role(String label, SpeakerRole fallback) => _roles[label] ?? widget.conversation.roleOf(label, fallback);

  /// The speaker entry with this screen's changes on top.
  ConversationSpeaker? _speaker(String label) {
    final s = widget.conversation.speaker(label);
    final name = _names[label];
    if (name == null) return s;
    return ConversationSpeaker(label: label, role: s?.role ?? SpeakerRole.unknown, name: name, confidence: s?.confidence ?? 0, nameConfidence: s?.nameConfidence ?? 0, edited: true);
  }

  SpeakerBadgeText _text(String label, SpeakerRole fallback) => speakerBadgeText(label, speaker: _speaker(label), role: _role(label, fallback), live: widget.live);

  Future<void> _send(Map<String, SpeakerEdit> edits) async {
    if (_busy || edits.isEmpty) return;
    HapticFeedback.selectionClick();
    final before = (Map.of(_roles), Map.of(_names));
    setState(() {
      _busy = true;
      for (final e in edits.entries) {
        if (e.value.role != null) _roles[e.key] = e.value.role!;
        if (e.value.name != null) _names[e.key] = e.value.name!;
      }
    });
    try {
      final api = ref.read(conversationApiProvider);
      for (final e in edits.entries) {
        await api.relabel(widget.conversation.id, e.key, role: e.value.role, name: e.value.name);
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _roles
            ..clear()
            ..addAll(before.$1);
          _names
            ..clear()
            ..addAll(before.$2);
        });
        showFailure(context, e, 'Not changed. Try again.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _edit(String label, SpeakerRole role) async {
    final current = _speaker(label);
    final edit = await SpeakerEditSheet.show(context, label: label, role: role, name: current?.nameShown == true ? current!.name : (_names[label] ?? ''));
    if (edit == null || !mounted) return;
    await _send({label: edit});
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final c = widget.conversation;
    final voices = c.voices;
    final roles = {for (final v in voices) v.label: _role(v.label, v.role)};
    final advocates = [for (final e in roles.entries) if (e.value == SpeakerRole.advocate) e.key];
    final clients = [for (final e in roles.entries) if (e.value == SpeakerRole.client) e.key];
    final editable = widget.editable && !widget.live;
    final canSwap = editable && advocates.length == 1 && clients.length == 1;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (voices.isNotEmpty) ...[
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              for (final v in voices)
                SpeakerBadge(
                  label: v.label,
                  text: _text(v.label, v.role),
                  onTap: editable && !_busy ? () => _edit(v.label, roles[v.label]!) : null,
                ),
              if (canSwap)
                TextButton.icon(
                  key: const Key('swap-roles'),
                  style: TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                  onPressed: _busy
                      ? null
                      : () => _send({advocates.single: const SpeakerEdit(role: SpeakerRole.client), clients.single: const SpeakerEdit(role: SpeakerRole.advocate)}),
                  icon: const Icon(Icons.swap_horiz_rounded, size: 18),
                  label: const Text('Swap advocate and client'),
                ),
            ],
          ),
          if (editable)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('Tap a voice to set who it is.', style: text.meta.copyWith(fontSize: 12.5)),
            ),
          const SizedBox(height: Space.stack),
        ],
        if (c.segments.isEmpty)
          Text(
            c.status == ConversationStatus.recording ? 'The words appear here as Lisa hears them, a few seconds behind.' : 'No words were heard.',
            style: text.meta,
          )
        else
          for (final seg in c.segments)
            Padding(
              key: ValueKey('segment-${seg.index}'),
              padding: const EdgeInsets.only(bottom: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SpeakerBadge(label: seg.speaker, text: _text(seg.speaker, seg.role), compact: true),
                  const SizedBox(height: 4),
                  Text(dedash(seg.text), style: text.body.copyWith(height: 1.45, color: Theme.of(context).colorScheme.onSurface)),
                ],
              ),
            ),
        if (c.segments.isNotEmpty && c.status == ConversationStatus.recording)
          Text('Listening...', style: text.meta.copyWith(color: status.mutedFg)),
      ],
    );
  }
}
