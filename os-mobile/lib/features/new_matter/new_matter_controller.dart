import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/temp_files.dart' show deleteScratchCopy, scratchRootsProvider;
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../documents/upload_controller.dart';
import 'draft.dart';
import 'intake_fields.dart';
import 'new_matter_lists.dart';

// ---------------------------------------------------------------- the firm's directory

const newMatterClientsQuery = LiveQuery('clients', sort: 'name', all: true);
const newMatterPeopleQuery = LiveQuery('users', sort: 'name', fields: 'id,name,role,title,initials,office', all: true);
const newMatterPlaybooksQuery = LiveQuery('playbooks', sort: 'name', fields: 'id,name,practice', all: true);

/// The clients, people and playbooks the form chooses from, as far as they have loaded.
@immutable
class DirectoryView {
  const DirectoryView({this.dir = const FirmDirectory(), this.clientsLoading = false, this.peopleLoading = false, this.error});

  final FirmDirectory dir;
  final bool clientsLoading;
  final bool peopleLoading;

  /// Why a list could not load, when there is nothing to show for it.
  final Object? error;
}

final newMatterDirectoryProvider = Provider.autoDispose<DirectoryView>((ref) {
  final clients = ref.watch(liveListProvider(newMatterClientsQuery));
  final people = ref.watch(liveListProvider(newMatterPeopleQuery));
  final playbooks = ref.watch(liveListProvider(newMatterPlaybooksQuery));
  return DirectoryView(
    dir: FirmDirectory(
      clients: [for (final r in clients.value ?? const []) FirmClient.fromRecord(r)],
      users: [for (final r in people.value ?? const []) OsUser.fromRecord(r)],
      playbooks: [for (final r in playbooks.value ?? const []) Playbook.fromRecord(r)],
    ),
    clientsLoading: clients.isLoading && !clients.hasValue,
    peopleLoading: people.isLoading && !people.hasValue,
    error: (clients.hasError && !clients.hasValue) ? clients.error : (people.hasError && !people.hasValue ? people.error : null),
  );
});

/// The lists this deployment offers.
final newMatterListsProvider = Provider<CountryLists>((ref) => CountryLists.of(ref.watch(siteProvider)));

// ---------------------------------------------------------------- the form

/// Where opening the matter has got to.
enum OpenPhase { idle, creating, uploading, objective, done, error }

@immutable
class NewMatterState {
  const NewMatterState({
    required this.draft,
    this.step = NewMatterStep.identity,
    this.maxSeen = 0,
    this.errors = const {},
    this.applied = const {},
    this.owned = const {},
    this.suggestions = const [],
    this.phase = OpenPhase.idle,
    this.matterId,
    this.failure,
  });

  final NewMatterDraft draft;
  final NewMatterStep step;

  /// The furthest page reached (index), for jumping back and forth.
  final int maxSeen;

  /// What stops the current page from being complete, by field.
  final Map<String, String> errors;

  /// What Lisa (intake or voice) put in each field, with the words it came from.
  final Map<IntakeField, AppliedField> applied;

  /// What Lisa last wrote per field, so a field she filled can be refreshed and
  /// one the lawyer changed is left alone.
  final Map<IntakeField, String> owned;

  /// Values Lisa heard for fields the lawyer had already filled differently.
  final List<FieldSuggestion> suggestions;

  final OpenPhase phase;

  /// The matter, once created (it stays set if a later stage fails).
  final String? matterId;

  /// What went wrong while opening, in plain words.
  final String? failure;

  /// Opening is under way (or done): the form cannot change.
  bool get busy => phase == OpenPhase.creating || phase == OpenPhase.uploading || phase == OpenPhase.objective || phase == OpenPhase.done;

  NewMatterState copyWith({
    NewMatterDraft? draft,
    NewMatterStep? step,
    int? maxSeen,
    Map<String, String>? errors,
    Map<IntakeField, AppliedField>? applied,
    Map<IntakeField, String>? owned,
    List<FieldSuggestion>? suggestions,
    OpenPhase? phase,
    String? matterId,
    String? failure,
    bool clearFailure = false,
  }) => NewMatterState(
    draft: draft ?? this.draft,
    step: step ?? this.step,
    maxSeen: maxSeen ?? this.maxSeen,
    errors: errors ?? this.errors,
    applied: applied ?? this.applied,
    owned: owned ?? this.owned,
    suggestions: suggestions ?? this.suggestions,
    phase: phase ?? this.phase,
    matterId: matterId ?? this.matterId,
    failure: clearFailure ? null : (failure ?? this.failure),
  );
}

/// The fields that still hold what Lisa put there, with the words they came from.
Map<IntakeField, AppliedField> liveMarks(NewMatterState s, FirmDirectory dir) => {
  for (final a in s.applied.values)
    if (currentValue(s.draft, a.field, dir) case final v when v.isNotEmpty && s.owned[a.field] == v) a.field: a,
};

/// What [NewMatterController.fill] did with values given by name.
@immutable
class FillResult {
  const FillResult({this.applied = const [], this.suggestions = const [], this.unusable = const []});

  final List<AppliedField> applied;

  /// Fields the lawyer had filled differently: left alone, offered instead.
  final List<FieldSuggestion> suggestions;

  /// Field names that are not on the form, or values that did not fit it.
  final List<String> unusable;
}

/// What [NewMatterController.open] came to.
@immutable
class OpenOutcome {
  const OpenOutcome.opened(this.matterId, {this.objectiveError}) : ok = true, error = null, stage = null;
  const OpenOutcome.failed(this.stage, this.error, {this.matterId}) : ok = false, objectiveError = null;

  final bool ok;
  final String? matterId;

  /// `invalid`, `create` or `upload` when it failed.
  final String? stage;
  final String? error;

  /// The matter opened but its objective did not reach Lisa.
  final String? objectiveError;
}

/// The new-matter form: what the lawyer and Lisa have entered, which page is
/// showing, and opening the matter (`POST /api/os/matters`, then the documents,
/// then the objective).
///
/// Lisa voice fills it by field name: [fill] takes the names in
/// `VOICE_FORM_FIELDS` (`voiceFormFields`) and [valueOf] reads one back;
/// [missing] lists what is still required. The provider lives while the
/// new-matter screen is open (`ref.exists(newMatterProvider)`).
class NewMatterController extends Notifier<NewMatterState> {
  late NewMatterDraft _blank;
  late Future<List<Directory>> Function() _scratchRoots;

  /// Files already in the matter record, so a retry sends only the rest.
  final _uploaded = <String>{};

  NewMatterState? _last;

  /// The email lead this matter is opened from (`?lead=`), marked converted once it opens.
  String? lead;

  @override
  NewMatterState build() {
    // The directory stays loaded for as long as the form is open.
    ref.listen(newMatterDirectoryProvider, (_, _) {});
    final lists = ref.read(newMatterListsProvider);
    final me = ref.read(meProvider);
    var d = NewMatterDraft.empty(lists, DateTime.now());
    if (me != null) {
      if (me.role == Role.partner) d = d.copyWith(responsiblePartner: me.id);
      if (me.role == Role.partner || me.role == Role.associate) d = d.withAi({'responsible_attorney': me.name});
    }
    // What "untouched" means, as on the web: the blank form without the
    // person's own defaults. A partner who is responsible by default keeps
    // that; Lisa's different name is offered, not written over.
    _blank = NewMatterDraft.empty(lists, DateTime.now());
    _scratchRoots = ref.read(scratchRootsProvider);
    ref.onDispose(_discardCopies);
    // The state cannot be read while the provider is being disposed: keep the last one.
    listenSelf((_, next) => _last = next);
    return NewMatterState(draft: d);
  }

  FirmDirectory get _dir => ref.read(newMatterDirectoryProvider).dir;
  CountryLists get _lists => ref.read(newMatterListsProvider);

  NewMatterDraft get draft => state.draft;

  // ---- editing ----

  /// A change the lawyer made. Errors that no longer apply go.
  void edit(NewMatterDraft Function(NewMatterDraft d) change) {
    if (state.busy) return;
    final d = change(state.draft);
    state = state.copyWith(draft: d, errors: _stillWrong(d));
  }

  /// "This is my case" from a cause-list entry (`/matters/new?case_numbers=&court=&name=`):
  /// the case number and court go on the matter when it opens, and the name
  /// (the parties as printed) starts the matter's name. The advocate checks it all.
  void prefillCase({required String caseNumber, String court = '', String name = ''}) {
    final number = caseNumber.trim();
    if (number.isEmpty) return;
    final code = const {'TSHC', 'APHC', 'other'}.contains(court) ? court : '';
    edit((d) => d.copyWith(
          caseNumbers: [number],
          courtCode: code,
          name: d.name.trim().isEmpty && name.trim().isNotEmpty ? name.trim() : null,
        ));
  }

  /// The errors showing that [d] has not fixed yet (whoever changed it: the lawyer, Lisa or voice).
  Map<String, String> _stillWrong(NewMatterDraft d) {
    if (state.errors.isEmpty) return state.errors;
    final now = validateStep(state.step, d);
    return {
      for (final e in state.errors.entries)
        if (now.containsKey(e.key)) e.key: now[e.key]!,
    };
  }

  /// Lays Lisa's values over the form (see [applyIntake]); the suggestions she
  /// could not apply replace the earlier ones.
  IntakeApplication applyLisa(List<IntakeValue> values, {bool replaceSuggestions = true}) {
    final a = applyIntake(state.draft, values, _dir, state.owned, _blank, _lists);
    if (state.busy) return a;
    final kept = replaceSuggestions ? const <FieldSuggestion>[] : state.suggestions.where((s) => !a.suggestions.any((x) => x.field == s.field));
    state = state.copyWith(
      draft: a.draft,
      errors: _stillWrong(a.draft),
      owned: a.owned,
      applied: {...state.applied, for (final x in a.applied) x.field: x},
      suggestions: [...kept, ...a.suggestions],
    );
    return a;
  }

  /// Fills fields by their names (`client_name`, `matter_number`, ... as in
  /// [voiceFormFields]). A field the lawyer typed is never overwritten: the
  /// value is offered as a suggestion instead.
  FillResult fill(Map<String, String> values, {String source = 'Voice'}) {
    final unusable = <String>[];
    final known = <IntakeValue>[];
    for (final e in values.entries) {
      final f = IntakeField.fromWire(e.key);
      if (f == null || !voiceFormFields.contains(e.key)) {
        unusable.add(e.key);
      } else {
        known.add(IntakeValue(field: f, value: e.value, source: source, quote: e.value));
      }
    }
    final a = applyLisa(known, replaceSuggestions: false);
    return FillResult(applied: a.applied, suggestions: a.suggestions, unusable: [...unusable, for (final u in a.unused) u.field.wire]);
  }

  /// The field's value as text (`client_name` -> "Halden Systems"), or null for a name the form does not have.
  String? valueOf(String field) {
    final f = IntakeField.fromWire(field);
    return f == null ? null : currentValue(state.draft, f, _dir);
  }

  /// Everything still required, as "Page: what is missing".
  List<String> missing() => missingBeforeReview(state.draft);

  void useSuggestion(FieldSuggestion s) {
    if (state.busy) return;
    final d = s.apply(state.draft);
    state = state.copyWith(
      draft: d,
      errors: _stillWrong(d),
      owned: {...state.owned, s.field: currentValue(d, s.field, _dir)},
      applied: {...state.applied, s.field: s},
      suggestions: [
        for (final x in state.suggestions)
          if (x.field != s.field) x,
      ],
    );
  }

  // ---- documents ----

  void addFiles(List<DraftFile> files) {
    if (state.busy) return;
    final have = {for (final f in state.draft.files) f.key};
    final added = [
      for (final f in files)
        if (have.add(f.key)) f,
    ];
    if (added.isEmpty) return;
    state = state.copyWith(draft: state.draft.copyWith(files: [...state.draft.files, ...added]));
  }

  /// Takes a document off, and the copy the phone made of it.
  void removeFile(String key) {
    if (state.busy) return;
    final gone = state.draft.files.where((f) => f.key == key).toList();
    if (gone.isEmpty) return;
    state = state.copyWith(
      draft: state.draft.copyWith(
        files: [
          for (final f in state.draft.files)
            if (f.key != key) f,
        ],
      ),
    );
    for (final f in gone) {
      unawaited(_deleteCopy(f.file));
    }
  }

  /// Replaces the intake transcript and summary (they change as Lisa reads).
  void setIntakeFiles(List<DraftFile> files) {
    if (state.busy) return;
    state = state.copyWith(draft: state.draft.copyWith(files: [...state.draft.files.where((f) => f.origin != 'intake'), ...files]));
  }

  // ---- pages ----

  /// To the next page, unless this one has gaps (then they show).
  bool next() {
    if (state.busy || state.step.isReview) return false;
    final e = validateStep(state.step, state.draft);
    if (e.isNotEmpty) {
      state = state.copyWith(errors: e);
      return false;
    }
    _go(NewMatterStep.values[state.step.index + 1]);
    return true;
  }

  void back() {
    if (state.busy || state.step.index == 0) return;
    _go(NewMatterStep.values[state.step.index - 1]);
  }

  /// To a page already reached; stops at the first earlier page with a gap.
  bool goTo(NewMatterStep step) {
    if (state.busy || step.index > state.maxSeen) return false;
    for (final s in NewMatterStep.values.take(step.index)) {
      final e = validateStep(s, state.draft);
      if (e.isNotEmpty) {
        state = state.copyWith(step: s, errors: e);
        return false;
      }
    }
    _go(step);
    return true;
  }

  /// Straight to a page to change something there (Edit on the review, a field Lisa filled).
  void show(NewMatterStep step) {
    if (state.busy) return;
    _go(step);
  }

  void _go(NewMatterStep step) {
    state = state.copyWith(step: step, maxSeen: step.index > state.maxSeen ? step.index : state.maxSeen, errors: const {});
  }

  // ---- opening ----

  /// Opens the matter: creates it, adds its documents (each file on its own,
  /// with its own failure), then gives Lisa the objective. Safe to call again
  /// after a failure: a matter already created is not created twice, and only
  /// the documents that did not go are sent.
  Future<OpenOutcome> open() async {
    if (state.busy) return OpenOutcome.failed('busy', 'The ${terms.matter} is already being opened.');
    for (final s in NewMatterStep.values.where((s) => !s.isReview)) {
      final e = validateStep(s, state.draft);
      if (e.isNotEmpty) {
        state = state.copyWith(step: s, errors: e);
        return OpenOutcome.failed('invalid', '${s.label}: ${e.values.join('; ')}');
      }
    }
    final d = state.draft;
    final api = ref.read(osApiProvider);
    state = state.copyWith(phase: OpenPhase.creating, clearFailure: true);

    var id = state.matterId;
    if (id == null) {
      try {
        final res = await api.post<Object?>('/matters', matterRequestBody(d));
        final created = res is Map ? res['id'] : null;
        if (created is! String || created.isEmpty) throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
        id = created;
        state = state.copyWith(matterId: id);
      } catch (e) {
        final error = e is ApiError ? e.message : 'Could not open the ${terms.matter}. Try again.';
        state = state.copyWith(phase: OpenPhase.error, failure: error);
        return OpenOutcome.failed('create', error);
      }
    }

    final pending = [
      for (final f in d.files)
        if (!_uploaded.contains(f.key)) f,
    ];
    if (pending.isNotEmpty) {
      state = state.copyWith(phase: OpenPhase.uploading);
      final uploads = ref.read(uploadControllerProvider.notifier);
      var failed = 0;
      // One request per folder and origin, as the server files them.
      final groups = <(String, String), List<DraftFile>>{};
      for (final f in pending) {
        (groups[(f.folder, f.origin)] ??= []).add(f);
      }
      for (final g in groups.entries) {
        final rows = await uploads.uploadEach(id, [for (final f in g.value) f.file], folder: g.key.$1, origin: g.key.$2);
        for (var i = 0; i < rows.length; i++) {
          if (rows[i].status == UploadStatus.done) {
            _uploaded.add(g.value[i].key);
          } else {
            failed++;
          }
        }
      }
      if (failed > 0) {
        final error =
            '$failed document${failed == 1 ? '' : 's'} could not be added. Retry, or continue and add ${failed == 1 ? 'it' : 'them'} from the matter.';
        state = state.copyWith(phase: OpenPhase.error, failure: error);
        return OpenOutcome.failed('upload', error, matterId: id);
      }
    }

    String? objectiveError;
    final objective = d.objective.trim();
    if (objective.isNotEmpty) {
      state = state.copyWith(phase: OpenPhase.objective);
      try {
        await api.post<Object?>('/matters/${Uri.encodeComponent(id)}/objective', {'objective': objective});
      } catch (e) {
        objectiveError = e is ApiError ? e.message : 'unknown error';
      }
    }
    final lead = this.lead;
    if (lead != null) {
      try {
        await api.post<Object?>('/leads/${Uri.encodeComponent(lead)}', {'action': 'converted', 'matter': id});
      } catch (_) {
        // Best effort, as on the web: the matter is open either way.
      }
    }
    state = state.copyWith(phase: OpenPhase.done);
    return OpenOutcome.opened(id, objectiveError: objectiveError);
  }

  Future<void> _deleteCopy(UploadFile f) async {
    final path = f.path;
    if (path == null) return;
    try {
      await deleteScratchCopy(path, await _scratchRoots());
    } catch (_) {
      // The purge on start and sign-out gets it.
    }
  }

  /// The form is going away: the copies of documents that never reached a matter go with it.
  void _discardCopies() {
    for (final f in _last?.draft.files ?? const <DraftFile>[]) {
      if (!_uploaded.contains(f.key)) unawaited(_deleteCopy(f.file));
    }
  }
}

final newMatterProvider = NotifierProvider.autoDispose<NewMatterController, NewMatterState>(NewMatterController.new);
