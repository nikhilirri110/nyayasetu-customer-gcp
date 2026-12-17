import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../app/routes.dart';
import '../../core/api/api_error.dart';
import 'voice_protocol.dart';

// The tools the voice model may call (lib/os/voice-tools.ts). The gateway
// declares them to the model; the phone runs every one as the signed-in
// lawyer, exactly as the web's Lisa pet does (components/os/voice/lisa-pet.tsx):
// the matter-data tools through `POST /api/os/voice/tool`, the rest on the
// phone (open a page, a matter, a document; fill and open the new-matter
// form; ask for documents). Nothing is approved, sent or deleted by voice.

/// `VOICE_PAGES`.
const voicePages = ['today', 'matters', 'approvals', 'library', 'settings', 'admin', 'matter'];

/// `MATTER_TABS`.
const voiceMatterTabs = ['overview', 'plan', 'issues', 'documents', 'graph', 'review', 'work', 'lisa', 'activity'];

/// `SERVER_TOOLS`: answered by the app server (matter data).
const voiceServerTools = {
  'match_matter',
  'list_matters',
  'get_matter',
  'list_issues',
  'ask_lisa',
  'build_graph',
  'schedule_call',
  'call_when_ready',
  'my_calendar',
  'next_hearing',
  'my_tasks',
  'get_brief',
  'add_hearing_note',
  'my_email',
};

/// Server tools that are about the lawyer, not one matter: the matter on screen is not added.
const _globalServerTools = {'match_matter', 'list_matters', 'my_calendar', 'my_tasks', 'get_brief', 'my_email'};

const _pagePaths = {
  'today': AppRoutes.today,
  'matters': AppRoutes.matters,
  'approvals': AppRoutes.approvals,
  'library': AppRoutes.library,
  'settings': AppRoutes.settings,
  'admin': AppRoutes.admin,
};

/// The new-matter form fields voice may fill (`VOICE_FORM_FIELDS`).
const _voiceFormFieldNames = {
  'client_name', 'matter_name', 'matter_number', 'practice', 'matter_type', 'jurisdictions', 'classification', 'playbook', //
  'responsible_partner', 'team', 'objective', 'target_date', 'buyer', 'target', 'seller', 'price', 'structure', 'signing_date',
  'cc_name', 'cc_firm', 'cc_email',
};

/// A value that is not an answer: empty, the field's own name, or a stand-in
/// like "unknown" or `<client>` (`isPlaceholder`). The live model sometimes
/// fills a field with one when it heard noise rather than an answer.
bool isPlaceholder(String field, String value) {
  final v = value.trim();
  if (v.isEmpty) return true;
  final k = v.toLowerCase().replaceAll(RegExp(r'[\s-]+'), '_');
  if (k == field || _voiceFormFieldNames.contains(k)) return true;
  return RegExp(r'^(unknown|n/?a|null|undefined|tbd|todo|placeholder|xxx+|\?+|<[^>]*>|\[[^\]]*\]|\{[^}]*\})$', caseSensitive: false).hasMatch(v);
}

/// A matter as voice needs it: enough to find it from what the lawyer said.
@immutable
class VoiceMatter {
  const VoiceMatter({required this.id, required this.name, this.number = '', this.client = ''});

  final String id;
  final String name;
  final String number;
  final String client;

  String get spoken => number.isEmpty ? name : '$name ($number)';
}

/// A document or work product on a matter.
@immutable
class VoiceDoc {
  const VoiceDoc({required this.id, required this.title, required this.work});

  final String id;
  final String title;

  /// A work product Lisa prepared (it opens on its own page).
  final bool work;
}

/// Which matter the lawyer meant.
sealed class MatterPick {
  const MatterPick();
}

class MatterFound extends MatterPick {
  const MatterFound(this.matter);
  final VoiceMatter matter;
}

class MatterAmbiguous extends MatterPick {
  const MatterAmbiguous(this.matches);
  final List<VoiceMatter> matches;
}

class MatterNotFound extends MatterPick {
  const MatterNotFound();
}

/// Matches what the lawyer said to one of [matters]: the id, the number, or
/// words of the name or client (the web's `findMatter`).
MatterPick findMatter(List<VoiceMatter> matters, String ref) {
  final key = ref.trim().toLowerCase();
  if (key.isEmpty) return const MatterNotFound();
  for (final m in matters) {
    if (m.id == ref.trim() || (m.number.isNotEmpty && m.number.toLowerCase() == key)) return MatterFound(m);
  }
  final words = key
      .replaceAll(RegExp(r'\b(the|matter|deal|case|archived?)\b'), ' ')
      .split(RegExp(r'\W+'))
      .where((w) => w.length > 2)
      .toList();
  final scored = [
    for (final m in matters)
      (m, words.where((w) => '${m.name} ${m.number} ${m.client}'.toLowerCase().contains(w)).length),
  ].where((x) => x.$2 > 0).toList()..sort((a, b) => b.$2.compareTo(a.$2));
  if (scored.isEmpty) return const MatterNotFound();
  if (scored.length > 1 && scored[0].$2 == scored[1].$2) return MatterAmbiguous([for (final x in scored.take(4)) x.$1]);
  return MatterFound(scored.first.$1);
}

/// The new-matter form, as voice drives it (the web's `FormHandlers`).
abstract interface class VoiceForm {
  /// Applies spoken values; says what was filled, offered or not understood.
  String fill(List<({String field, String value})> fields);

  /// `next`, `back`, `review` or `status`.
  String step(String action);

  /// Opens the matter and waits for the outcome. Throws [VoiceToolFailure] when it did not open.
  Future<String> submit();

  /// One compact line of what the form shows (silent context for Lisa).
  String snapshot();
}

/// A tool step that failed with a message Lisa should hear.
class VoiceToolFailure implements Exception {
  const VoiceToolFailure(this.message);
  final String message;

  @override
  String toString() => message;
}

/// What the tools need from the app. The real one is in voice_controller.dart;
/// tests give a fake.
abstract interface class VoiceToolHost {
  /// The location on screen, with its query (`/matters/abc?tab=plan`).
  String get location;

  /// Shows [location] (a tab's page switches tab; anything else opens over it).
  void open(String location);

  /// The lawyer's open matters, as the app already has them.
  List<VoiceMatter> get matters;

  /// Looks matters up on the server: a matter opened seconds ago, or an archived one.
  Future<List<VoiceMatter>> searchMatters(String key);

  Future<VoiceMatter?> matterById(String id);

  Future<List<VoiceDoc>> documents(String matterId, {required bool documents, required bool workProducts});

  /// Pending approvals: title and matter name.
  List<({String title, String matter})> get pendingApprovals;

  /// `POST /api/os<path>` with a JSON body; throws `ApiError`.
  Future<Object?> post(String path, Object body, {Duration? timeout});

  /// The new-matter form, while it is on screen.
  VoiceForm? get form;

  /// Waits (a few seconds) for the new-matter form to be on screen.
  Future<VoiceForm?> waitForForm();

  /// The matter the form opened last ("open it" after creating means this one).
  VoiceMatter? get lastOpened;

  /// Shows a file picker in the voice view (the lawyer must tap it).
  void requestDocuments(String purpose, VoiceMatter? matter);

  /// Ends the conversation a moment after Lisa's goodbye.
  void endConversation();

  /// When the lawyer last spoke or typed.
  DateTime get lastUserAt;
}

/// Runs the voice model's tool calls (`runTool` in lisa-pet.tsx).
class VoiceToolRunner {
  VoiceToolRunner(this.host);

  final VoiceToolHost host;

  // Confirmation gate for the new-matter form. Speech mishears names and
  // numbers, so after Lisa enters anything on a step she must finish a turn
  // (the read-back and "Is that all correct?") and the lawyer must reply after
  // it before the form moves on. Same for the final read-back before opening.
  bool _filled = false;
  bool _pending = false;
  DateTime? _readbackAt;

  /// Lisa finished a turn: a read-back she was asked for counts as said.
  void onTurnComplete() {
    if (_pending) {
      _readbackAt = DateTime.now();
      _pending = false;
    }
  }

  bool _confirmedByLawyer() {
    final at = _readbackAt;
    return at != null && host.lastUserAt.isAfter(at);
  }

  void _resetGate({bool reviewing = false}) {
    _filled = reviewing;
    _pending = reviewing;
    _readbackAt = null;
  }

  Uri get _here => Uri.parse(host.location);

  /// The matter on screen, if any.
  Future<VoiceMatter?> _currentMatter() async {
    final segs = _here.pathSegments;
    if (segs.length >= 2 && segs[0] == 'matters' && segs[1] != 'new') {
      final id = segs[1];
      for (final m in host.matters) {
        if (m.id == id) return m;
      }
      return host.matterById(id);
    }
    return null;
  }

  /// The matter the lawyer named, the one on screen when they named none, or the reply to give instead.
  Future<Object> _resolve(String? ref) async {
    final r = ref?.trim() ?? '';
    if (r.isEmpty) return await _currentMatter() ?? const ToolReply.error('Which matter? Ask the lawyer.');
    switch (findMatter(host.matters, r)) {
      case MatterFound(:final matter):
        return matter;
      case MatterAmbiguous(:final matches):
        return ToolReply.error('More than one matter matches: ${matches.map((m) => m.spoken).join('; ')}. Ask which one.');
      case MatterNotFound():
        break;
    }
    // Not in the live list yet (opened seconds ago, or archived): ask the server.
    final last = host.lastOpened;
    try {
      if (last != null && r.length >= 3 && (r == last.id || last.name.toLowerCase().contains(r.toLowerCase()) || r.toLowerCase().contains(last.name.toLowerCase()))) {
        final m = await host.matterById(last.id);
        if (m != null) return m;
      }
      final found = await host.searchMatters(r.replaceAll(RegExp(r'\barchived?\b', caseSensitive: false), ' ').replaceAll(RegExp(r'\s+'), ' ').trim());
      if (found.length == 1) return found.single;
      if (found.length > 1) return ToolReply.error('More than one matter matches: ${found.take(4).map((m) => m.spoken).join('; ')}. Ask which one.');
    } catch (_) {
      // Not found, or no access.
    }
    return ToolReply.error('No matter of yours matches "$r". Ask the lawyer for the matter name or number.');
  }

  String? _str(Object? v) => v is String ? v : null;

  Future<ToolReply> run(String name, Map<String, Object?> a) async {
    try {
      return await _run(name, a);
    } on VoiceToolFailure catch (e) {
      return ToolReply.error(e.message);
    } on ApiError catch (e) {
      return ToolReply.error(e.message, retryable: e.kind == ApiErrorKind.network || e.kind == ApiErrorKind.server);
    }
  }

  Future<ToolReply> _run(String name, Map<String, Object?> a) async {
    switch (name) {
      case 'navigate':
        return _navigate(a);
      case 'open_document':
        return _openDocument(a);
      case 'open_new_matter':
        if (_here.path != AppRoutes.newMatter) host.open(AppRoutes.newMatter);
        return await host.waitForForm() != null
            ? const ToolReply.ok('The new matter form is open on the first step.')
            : const ToolReply.error('The new matter form did not open. Only partners, associates and admins can open matters.');
      case 'fill_new_matter':
        return _fill(a);
      case 'new_matter_step':
        return _step(a);
      case 'submit_new_matter':
        return _submit(a);
      case 'request_documents':
        VoiceMatter? target;
        if (_here.path != AppRoutes.newMatter) {
          final m = await _resolve(_str(a['matter']));
          if (m is ToolReply) return m;
          target = m as VoiceMatter;
        }
        final purpose = (_str(a['purpose']) ?? '').trim();
        host.requestDocuments(purpose.isEmpty ? 'Add documents' : (purpose.length > 160 ? purpose.substring(0, 160) : purpose), target);
        return const ToolReply.ok('A file picker is showing in the Lisa panel. Ask the lawyer to choose the files. You will get a note when they arrive.');
      case 'browse_web':
        return _browse(a);
      case 'start_objective':
        if (a['confirmed'] != true) return const ToolReply.error('Read the objective back and get a clear yes first.');
        final m = await _resolve(_str(a['matter']));
        if (m is ToolReply) return m;
        final matter = m as VoiceMatter;
        final objective = _str(a['objective']) ?? '';
        await host.post('/matters/${Uri.encodeComponent(matter.id)}/objective', {'objective': objective});
        host.open(AppRoutes.matter(matter.id, tab: 'plan'));
        return ToolReply.ok(
          'Lisa is planning "${objective.length > 120 ? objective.substring(0, 120) : objective}" on ${matter.name}. The plan needs the lawyer\'s approval on the Plan tab.',
        );
      case 'pending_approvals':
        final pending = host.pendingApprovals;
        if (pending.isEmpty) return const ToolReply.ok('Nothing is waiting for approval.');
        final rows = pending.take(5).map((p) => '${p.title} (${p.matter.isEmpty ? 'a matter' : p.matter})');
        return ToolReply.ok('${pending.length} waiting: ${rows.join('; ')}. Approving happens on the Approvals page.');
      case 'end_conversation':
        host.endConversation();
        return const ToolReply.ok('Ending the conversation.');
      default:
        if (voiceServerTools.contains(name)) return _server(name, a);
        return ToolReply.error('Unknown tool $name.');
    }
  }

  Future<ToolReply> _navigate(Map<String, Object?> a) async {
    final page = _str(a['page']) ?? '';
    if (page == 'matter') {
      final m = await _resolve(_str(a['matter']) ?? host.lastOpened?.id);
      if (m is ToolReply) return m;
      final matter = m as VoiceMatter;
      final tab = _str(a['tab']);
      final tabName = tab != null && voiceMatterTabs.contains(tab) ? tab : null;
      final here = _here.path == '${AppRoutes.matters}/${matter.id}' && (tabName == null || _here.queryParameters['tab'] == tabName);
      if (!here) host.open(AppRoutes.matter(matter.id, tab: tabName));
      return ToolReply.ok('${here ? 'Already showing' : 'Opened'} ${matter.name}${tabName != null ? ', $tabName tab' : ''}.');
    }
    final path = _pagePaths[page];
    if (path == null) return ToolReply.error('Unknown page $page.');
    host.open(path);
    return ToolReply.ok('Opened ${page.replaceAll('_', ' ')}.');
  }

  Future<ToolReply> _openDocument(Map<String, Object?> a) async {
    final m = await _resolve(_str(a['matter']));
    if (m is ToolReply) return m;
    final matter = m as VoiceMatter;
    final kind = a['kind'] == 'document' || a['kind'] == 'work_product' ? a['kind'] as String : 'any';
    final asked = _str(a['name']) ?? '';
    final words = asked
        .toLowerCase()
        .replaceAll(RegExp(r'\b(the|a|an|document|file|draft|pdf|doc|copy|of|for|my)\b'), ' ')
        .split(RegExp(r'\W+'))
        .where((w) => w.length > 1)
        .toList();
    int score(String t) => words.where((w) => t.toLowerCase().contains(w)).length;
    final all = await host.documents(matter.id, documents: kind != 'work_product', workProducts: kind != 'document');
    if (all.isEmpty) {
      final what = kind == 'work_product' ? 'work products' : (kind == 'document' ? 'documents' : 'documents or work products');
      return ToolReply.error('${matter.name} has no $what yet.');
    }
    // No name: the newest thing Lisa prepared, else the newest document.
    final ordered = [...all.where((d) => d.work), ...all.where((d) => !d.work)];
    final ranked = words.isEmpty
        ? ordered
        : ([
            for (final d in ordered)
              if (score(d.title) > 0) d,
          ]..sort((x, y) => score(y.title).compareTo(score(x.title))));
    if (ranked.isEmpty) {
      return ToolReply.error('Nothing on ${matter.name} matches "$asked". Some of its files: ${ordered.take(5).map((d) => d.title).join('; ')}. Ask which one.');
    }
    if (words.isNotEmpty && ranked.length > 1 && score(ranked[0].title) == score(ranked[1].title) && score(ranked[0].title) < words.length) {
      return ToolReply.error('More than one matches: ${ranked.take(4).map((d) => d.title).join('; ')}. Ask which one.');
    }
    final hit = ranked.first;
    host.open(hit.work ? AppRoutes.workProduct(hit.id) : AppRoutes.matter(matter.id, tab: 'documents', doc: hit.id));
    return ToolReply.ok('Opened ${hit.work ? 'the work product' : 'the document'} "${hit.title}" on screen.');
  }

  Future<ToolReply> _fill(Map<String, Object?> a) async {
    if (_here.path != AppRoutes.newMatter) host.open(AppRoutes.newMatter);
    final form = await host.waitForForm();
    if (form == null) return const ToolReply.error('The new matter form is not open.');
    final given = <({String field, String value})>[
      for (final f in a['fields'] is List ? a['fields'] as List : const [])
        if (f is Map && f['field'] is String && f['value'] is String) (field: f['field'] as String, value: f['value'] as String),
    ];
    final fields = [
      for (final f in given)
        if (!isPlaceholder(f.field, f.value)) f,
    ];
    final skipped = [
      for (final f in given)
        if (isPlaceholder(f.field, f.value)) f.field,
    ];
    if (fields.isEmpty) {
      return ToolReply.error(skipped.isNotEmpty ? 'Nothing filled: ${skipped.join(', ')} had no real value. Ask the lawyer for it.' : 'No fields given.');
    }
    // Any change (a correction or a refinement) reopens the check: Lisa reads back what changed.
    _filled = true;
    _pending = true;
    _readbackAt = null;
    final skip = skipped.isNotEmpty ? ' Not filled (no real value given): ${skipped.join(', ')}; ask the lawyer for it.' : '';
    return ToolReply.ok('${form.fill(fields)}$skip Read these back to the lawyer and ask if they are correct before moving on.');
  }

  Future<ToolReply> _step(Map<String, Object?> a) async {
    final action = _str(a['action']) ?? 'status';
    // Speech gets names and numbers wrong: nothing moves on until the lawyer confirmed this step.
    if ((action == 'next' || action == 'review') && _filled && (a['confirmed'] != true || !_confirmedByLawyer())) {
      return const ToolReply.error(
        'Not confirmed yet. Read back what was entered on this step, spelling names and numbers, ask "Is that all correct?", then stop and wait for the lawyer to answer. Call again with confirmed true only after they say yes.',
      );
    }
    final form = host.form;
    if (form == null) return const ToolReply.error('The new matter form is not open.');
    final out = form.step(action);
    final reviewing = action == 'review' && RegExp('review page is open', caseSensitive: false).hasMatch(out);
    // The lawyer's yes to the read-back covers opening it (one question, then open): keep that confirmation for submit.
    if (reviewing && a['confirmed'] == true && _confirmedByLawyer()) {
      _filled = true;
      _pending = false;
    } else if (action != 'status') {
      _resetGate(reviewing: reviewing);
    }
    return ToolReply.ok(out);
  }

  Future<ToolReply> _submit(Map<String, Object?> a) async {
    final last = host.lastOpened;
    // Asked again after the matter opened and the form closed: say so first.
    if (host.form == null && last != null) {
      return ToolReply.ok('${last.name} is already open. To show it, call navigate with page "matter". Do not call submit_new_matter again.');
    }
    if (a['confirmed'] != true || !_confirmedByLawyer()) {
      return const ToolReply.error(
        'Not confirmed yet. Read back client, matter name, number, responsible partner, documents and objective, ask the lawyer to confirm, and wait for their yes.',
      );
    }
    final form = host.form;
    if (form == null) return const ToolReply.error('The new matter form is not open.');
    return ToolReply.ok(await form.submit());
  }

  Future<ToolReply> _browse(Map<String, Object?> a) async {
    if (a['confirmed'] != true) return const ToolReply.error('Read the job back in one sentence and get a clear yes first.');
    VoiceMatter? matter;
    final ref = _str(a['matter']);
    if (ref != null && ref.trim().isNotEmpty) {
      final m = await _resolve(ref);
      if (m is ToolReply) return m;
      matter = m as VoiceMatter;
    } else {
      matter = await _currentMatter();
    }
    final res = await host.post('/browser/tasks', {'goal': _str(a['goal']) ?? '', 'url': _str(a['url']) ?? '', 'matter': matter?.id ?? '', 'source': 'voice'});
    final task = res is Map && res['task'] is String ? res['task'] as String : '';
    host.open(matter != null ? AppRoutes.matter(matter.id, tab: 'browser') : (task.isEmpty ? AppRoutes.browser : AppRoutes.browserTask(task)));
    return ToolReply.ok(
      'Lisa has started in ${matter != null ? "the matter's own browser. Its Browser tab" : 'her browser. The Browser page'} is open so the lawyer can watch. '
      'She will stop and ask before submitting, paying or sending anything, and when a site wants a password or a CAPTCHA. Tell them in one or two sentences.',
    );
  }

  Future<ToolReply> _server(String name, Map<String, Object?> a) async {
    final args = {...a};
    if ((args['matter'] is! String || (args['matter'] as String).isEmpty) && !_globalServerTools.contains(name)) {
      final here = await _currentMatter();
      if (here != null) args['matter'] = here.id;
    }
    // ask_lisa runs Lisa's full answer path with the accuracy check: up to a few minutes.
    final raw = await host.post('/voice/tool', {'name': name, 'args': args}, timeout: name == 'ask_lisa' ? const Duration(seconds: 340) : null);
    final r = ToolReply.fromJson(raw);
    // Show Lisa working: a matter question streams into the matter's Lisa tab.
    if (name == 'ask_lisa' && args['matter'] is String && r.ok && r.open == null) {
      final m = await _resolve(args['matter'] as String);
      if (m is VoiceMatter) {
        final onLisa = _here.path == '${AppRoutes.matters}/${m.id}' && _here.queryParameters['tab'] == 'lisa';
        if (!onLisa) {
          host.open(AppRoutes.matter(m.id, tab: 'lisa'));
          return r.withMessage("${r.message} The matter's Lisa tab is now open on screen so the lawyer can watch her work.");
        }
      }
    }
    // The server can ask to show a page, such as the mailbox connect screen.
    final open = r.open;
    if (open != null && open.startsWith('/')) {
      final local = appLocationFor(Uri.parse(open));
      if (local != null) host.open(local.toString());
    }
    return r;
  }
}
