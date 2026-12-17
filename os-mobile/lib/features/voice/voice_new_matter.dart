import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../new_matter/draft.dart';
import '../new_matter/intake_fields.dart';
import '../new_matter/new_matter_controller.dart';
import 'voice_tools.dart';

const _phaseSpoken = {
  OpenPhase.idle: '',
  OpenPhase.creating: 'The matter is being opened.',
  OpenPhase.uploading: 'The matter is open; its documents are uploading.',
  OpenPhase.objective: 'The matter is open; the objective is being sent to Lisa.',
  OpenPhase.done: 'The matter is open.',
  OpenPhase.error: 'Opening the matter hit a problem (shown on screen).',
};

/// The new-matter form (M20's [NewMatterController]) as voice drives it: the
/// web wizard's `registerForm` handlers, with the same replies to the voice
/// model. Lives only while the form is on screen ([isOpen]).
class NewMatterVoiceForm implements VoiceForm {
  NewMatterVoiceForm(this.ref, {required this.onOpened, required this.notify});

  final Ref ref;

  /// The matter opened from the form: the app shows its Plan tab and remembers it as "the one just opened".
  final void Function(String id, String name) onOpened;

  /// Tells Lisa something that finished after her tool call returned (a slow open).
  final void Function(String note) notify;

  /// The form is on screen (its provider is alive while the new-matter screen is).
  static bool isOpen(Ref ref) => ref.exists(newMatterProvider);

  NewMatterController get _c => ref.read(newMatterProvider.notifier);
  NewMatterState get _s => ref.read(newMatterProvider);

  static String _label(String wire) => IntakeField.fromWire(wire)?.shortLabel ?? wire;

  List<String> _missing() => _c.missing();

  @override
  String fill(List<({String field, String value})> fields) {
    final values = {for (final f in fields) f.field: f.value};
    final before = _s.step;
    final r = _c.fill(values);
    // Only jump back (to show a corrected field); never skip ahead past an unconfirmed step.
    final first = r.applied.fold<int>(99, (m, x) => x.step.index < m ? x.step.index : m);
    if (first != 99 && first < before.index && !_s.busy) _c.show(NewMatterStep.values[first]);
    final parts = <String>[];
    if (r.applied.isNotEmpty) parts.add('Filled ${r.applied.map((x) => '${x.field.shortLabel} = ${x.shown}').join('; ')}.');
    if (r.suggestions.isNotEmpty) parts.add('Not changed because the lawyer typed a different value: ${r.suggestions.map((x) => x.field.shortLabel).join(', ')}.');
    final unknown = [
      for (final f in fields)
        if (r.unusable.contains(f.field)) '${_label(f.field)} "${f.value}"',
    ];
    if (unknown.isNotEmpty) parts.add('Could not use: ${unknown.join(', ')} (no match, or already set).');
    // Only a count here: the full list on every fill made the voice model nag.
    final gaps = _missing();
    parts.add(
      gaps.isNotEmpty
          ? '${gaps.length} required item(s) remain; list them only if the lawyer asks (new_matter_step status).'
          : 'Everything required is filled; the lawyer can review and open the matter.',
    );
    return parts.join(' ');
  }

  @override
  String step(String action) {
    final s = _s;
    if (s.busy) return '${_phaseSpoken[s.phase]!.isEmpty ? 'The matter is being opened.' : _phaseSpoken[s.phase]} The form cannot change now. Do not call submit_new_matter again.';
    const review = NewMatterStep.review;
    final total = NewMatterStep.values.length;
    switch (action) {
      case 'status':
        final gaps = _missing();
        return 'On step ${s.step.index + 1} of $total (${s.step.isReview ? 'Review' : s.step.label}). ${gaps.isNotEmpty ? 'Still required: ${gaps.take(5).join('; ')}.' : 'Everything required is filled.'}';
      case 'back':
        _c.back();
        return 'Back to ${_s.step.label}.';
      case 'next':
        if (s.step.isReview) return 'Already on the review page.';
        if (!_c.next()) return 'Cannot continue yet: ${_s.errors.values.join('; ')}.';
        return 'Now on ${_s.step.isReview ? 'Review' : _s.step.label}.';
      default: // review
        final gaps = _missing();
        if (gaps.isNotEmpty) {
          for (final st in NewMatterStep.values) {
            if (gaps.first.startsWith(st.label)) {
              _c.show(st);
              break;
            }
          }
          return 'Not ready to review. Still required: ${gaps.take(5).join('; ')}.';
        }
        _c.show(review);
        return 'The review page is open.';
    }
  }

  @override
  Future<String> submit() async {
    final gaps = _missing();
    if (gaps.isNotEmpty) throw VoiceToolFailure('Still required: ${gaps.take(5).join('; ')}.');
    final s = _s;
    if (s.busy) return '${_phaseSpoken[s.phase]!.isEmpty ? 'Already opening the matter.' : _phaseSpoken[s.phase]} Do not call submit_new_matter again; a note tells you when it is open.';
    if (!s.step.isReview) _c.show(NewMatterStep.review);
    final name = s.draft.name.trim();
    final run = _c.open();
    // Wait for the real outcome. Never report "opening" as if it worked: a
    // failure the model never hears about makes it call submit again and again.
    final outcome = await Future.any<OpenOutcome?>([run, Future<OpenOutcome?>.delayed(const Duration(seconds: 25))]);
    if (outcome == null) {
      unawaited(run.then((o) => notify(_finish(o, name))));
      return '$name is being opened and its documents are still uploading. Tell the lawyer in one sentence and wait; a note tells you when it is open. Do not call submit_new_matter again.';
    }
    final said = _finish(outcome, name);
    if (!outcome.ok) throw VoiceToolFailure(said);
    return said;
  }

  String _finish(OpenOutcome o, String name) {
    if (o.ok) onOpened(o.matterId!, name);
    return spokenOutcome(o, name);
  }

  @override
  String snapshot() {
    final s = _s;
    final d = s.draft;
    String v(String wire) => (_c.valueOf(wire) ?? '').trim();
    final client = v('client_name');
    final filled = [
      if (client.isNotEmpty) 'client $client${d.clientMode == ClientMode.newClient ? ' (new client)' : ''}',
      if (d.name.trim().isNotEmpty) 'matter name ${d.name.trim()}',
      if (d.number.trim().isNotEmpty) 'number ${d.number.trim()}',
      'practice ${d.practice}',
      if (d.matterType.isNotEmpty) 'type ${d.matterType}',
      if (d.jurisdictions.isNotEmpty) 'jurisdictions ${d.jurisdictions.join(', ')}',
      'region ${d.region}',
      if (v('responsible_partner').isNotEmpty) 'responsible partner ${v('responsible_partner')}',
      if (v('team').isNotEmpty) 'team ${v('team')}',
      if (d.walled.isNotEmpty) '${d.walled.length} screened',
      '${d.files.length} document(s)',
      d.objective.trim().isNotEmpty ? 'objective "${d.objective.trim().length > 90 ? d.objective.trim().substring(0, 90) : d.objective.trim()}"' : 'no objective yet',
      if (d.targetDate.isNotEmpty) 'target ${d.targetDate}',
    ].join('; ');
    final gaps = [for (final g in _missing()) g.split(': ').skip(1).join(': ').split('.').first];
    final where = s.step.isReview ? 'Review page' : '${s.step.label} (step ${s.step.index + 1} of ${NewMatterStep.values.length})';
    final status = s.phase != OpenPhase.idle ? ' ${_phaseSpoken[s.phase]}' : '';
    return 'New matter form, $where. $filled.${gaps.isNotEmpty ? ' Missing: ${gaps.join('; ')}.' : ' Nothing required is missing.'}$status';
  }
}

/// What Lisa voice is told when opening the matter finishes.
String spokenOutcome(OpenOutcome o, String name) {
  if (o.ok) {
    final obj = o.objectiveError != null ? ' The objective was not sent (${o.objectiveError}); it can be given again on the matter.' : '';
    return '$name is open. The screen now shows its Plan tab.$obj Tell the lawyer in one sentence. Do not call submit_new_matter again.';
  }
  if (o.stage == 'upload') return '$name is open, but some documents did not upload: ${o.error} The lawyer can retry on screen or add them from the matter.';
  if (o.stage == 'invalid') return 'The matter was not opened because something required is missing: ${o.error} Ask the lawyer for it.';
  return 'The matter was not opened: ${o.error} Tell the lawyer and offer to fix it (for example a different matter number). Do not retry until something changed.';
}
