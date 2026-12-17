import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/spacing.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/pb/pb_client.dart';
import '../../data/models.dart';
import '../../ui/list_row.dart';
import '../../ui/section_title.dart';
import '../../ui/sheet.dart';
import '../../ui/toast.dart';
import '../settings/settings_common.dart';
import 'identity_logic.dart';

/// `POST /api/os/profile/identity`.
Future<void> saveIdentity(OsApi api, Map<String, Object?> body) => api.post<Object?>('/profile/identity', body);

/// `POST /api/os/profile/identity {action: 'later'}`: asked, put off.
Future<void> identityLater(OsApi api) => api.post<Object?>('/profile/identity', {'action': 'later'});

/// The identity step was offered this session (it is offered once a launch at most).
final identityOfferedProvider = NotifierProvider<IdentityOffered, bool>(IdentityOffered.new);

class IdentityOffered extends Notifier<bool> {
  @override
  bool build() => false;

  void mark() => state = true;
}

/// Opens the identity step (as onboarding) when it is the advocate's first time
/// on the India site: nothing given yet and never put off. Once per launch.
void maybeOfferIdentity(BuildContext context, WidgetRef ref) {
  if (ref.read(identityOfferedProvider)) return;
  final fresh = ref.read(freshMeStateProvider);
  if (fresh == null || !fresh.live || !ref.read(indiaSiteProvider)) return;
  final u = fresh.user;
  if (!u.hasIdentityFields || u.identityDone || u.identityPromptedAt != null) return;
  ref.read(identityOfferedProvider.notifier).mark();
  unawaited(pushPage<void>(context, const IdentityPage(onboarding: true)));
}

/// The advocate's identity for court lists and portals (spec section 3): the
/// name as cause lists print it (with suggested spellings), identity numbers
/// of any format with their kind, the courts they practise in (primary first)
/// and the mobile number portals send codes to. All optional; [onboarding]
/// adds "Later".
class IdentityPage extends ConsumerStatefulWidget {
  const IdentityPage({super.key, this.onboarding = false});

  final bool onboarding;

  @override
  ConsumerState<IdentityPage> createState() => _IdentityPageState();
}

class _IdentityPageState extends ConsumerState<IdentityPage> {
  final _name = TextEditingController();
  final _idValue = TextEditingController();
  final _idLabel = TextEditingController();
  final _mobile = TextEditingController();
  AdvocateIdKind _idKind = AdvocateIdKind.enrolment;

  List<String> _names = const [];
  List<AdvocateId> _ids = const [];
  List<PracticeCourt> _courts = const [];
  String _profileName = '';

  var _loaded = false;
  var _loadFailed = false;
  var _touched = false;
  var _busy = false;
  String? _error;

  void _take(OsUser u) {
    _profileName = u.name;
    _names = [...u.causelistNames];
    _ids = [...u.allAdvocateIds];
    _courts = [...u.courts]..sort((a, b) => (b.primary ? 1 : 0) - (a.primary ? 1 : 0));
    _mobile.text = u.portalMobile;
    _loaded = true;
  }

  @override
  void initState() {
    super.initState();
    final fresh = ref.read(freshMeStateProvider);
    if (fresh != null && fresh.live) {
      _take(fresh.user);
    } else if (fresh != null) {
      _loadFailed = true;
    }
    for (final c in [_name, _idValue, _idLabel]) {
      c.addListener(() => setState(() {}));
    }
    _mobile.addListener(() {
      if (_loaded) _touched = true;
      setState(() {});
    });
  }

  @override
  void dispose() {
    for (final c in [_name, _idValue, _idLabel, _mobile]) {
      c.dispose();
    }
    super.dispose();
  }

  void _addName(String raw) {
    final n = raw.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (n.length < 2) return;
    if (!_names.any((x) => x.toLowerCase() == n.toLowerCase())) {
      setState(() {
        _names = [..._names, n];
        _touched = true;
      });
    }
    if (raw == _name.text) _name.clear();
  }

  void _addId() {
    final value = _idValue.text.trim();
    if (value.isEmpty) return;
    final id = AdvocateId(kind: _idKind, value: value, label: _idKind == AdvocateIdKind.other ? _idLabel.text.trim() : '');
    setState(() {
      _ids = addAdvocateId(_ids, id);
      _touched = true;
    });
    _idValue.clear();
    _idLabel.clear();
  }

  Future<void> _addCourt() async {
    final court = await AppSheet.show<PracticeCourt>(context, title: 'Add a court', useRootNavigator: true, child: const _CourtPicker());
    if (court == null || !mounted) return;
    setState(() {
      _courts = addCourt(_courts, court);
      _touched = true;
    });
  }

  bool get _dirty => _loaded && (_touched || _name.text.trim().length >= 2 || _idValue.text.trim().isNotEmpty);

  Future<void> _save() async {
    if (_name.text.trim().length >= 2) _addName(_name.text);
    if (_idValue.text.trim().isNotEmpty) _addId();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await saveIdentity(ref.read(osApiProvider), identityBody(names: _names, ids: _ids, courts: _courts, portalMobile: _mobile.text));
      try {
        await refreshPbAuth(ref.read(pbProvider));
      } catch (_) {}
      if (!mounted) return;
      setState(() => _touched = false);
      AppToast.show(context, 'Saved. Lisa looks for you on the next cause lists.', tone: ToastTone.success);
      if (widget.onboarding) Navigator.of(context).maybePop();
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.isNotFound ? 'This is not on your site yet. Try again later.' : e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _later() async {
    Navigator.of(context).maybePop();
    try {
      await identityLater(ref.read(osApiProvider));
    } catch (_) {
      // Quietly: Today keeps its card until it is done.
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    ref.listen<FreshMe?>(freshMeStateProvider, (_, next) {
      if (next == null) return;
      if (!next.live) {
        if (!_loaded) setState(() => _loadFailed = true);
      } else if (!_touched && !_busy) {
        setState(() {
          _loadFailed = false;
          _take(next.user);
        });
      }
    });
    ref.watch(freshMeStateProvider);
    final suggestions = _loaded ? suggestNameSpellings(_profileName, except: _names) : const <String>[];
    final enabled = _loaded && !_busy;

    return SubPage(
      title: widget.onboarding ? 'You on the court lists' : 'Identity, numbers and courts',
      children: [
        Text(
          widget.onboarding
              ? 'Tell Lisa how the courts print your name and number, and where you practise. She finds your listings each evening. Everything here is optional and you can change it in Settings.'
              : 'How the courts print your name and number, and where you practise. Lisa uses these to find your listings and to open the right court portals first.',
          style: text.body.copyWith(height: 1.45),
        ),
        const SizedBox(height: 16),
        if (_loadFailed && !_loaded)
          Row(
            children: [
              Expanded(child: Text('Could not load your details. Try again.', key: const Key('identity-load-failed'), style: text.meta.copyWith(color: status.blocked))),
              TextButton(
                onPressed: () {
                  setState(() => _loadFailed = false);
                  final me = ref.read(meProvider);
                  if (me != null) ref.invalidate(liveRecordProvider(LiveRecordQuery('users', me.id)));
                },
                child: const Text('Try again'),
              ),
            ],
          )
        else if (!_loaded)
          Text('Loading your details...', style: text.meta)
        else ...[
          const SectionTitle('Name as printed on cause lists'),
          if (_names.isEmpty) Text('No names yet.', style: text.meta),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final n in _names)
                InputChip(
                  key: Key('identity-name-$n'),
                  label: Text(n),
                  onDeleted: enabled
                      ? () => setState(() {
                          _names = [for (final x in _names) if (x != n) x];
                          _touched = true;
                        })
                      : null,
                  deleteButtonTooltipMessage: 'Remove $n',
                ),
            ],
          ),
          if (suggestions.isNotEmpty) ...[
            const SizedBox(height: Space.x3),
            Text('Suggested spellings. Tap to add.', style: text.meta.copyWith(fontSize: 12.5)),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final s in suggestions)
                  ActionChip(key: Key('identity-suggest-$s'), avatar: const Icon(Icons.add, size: 16), label: Text(s), onPressed: enabled ? () => _addName(s) : null),
              ],
            ),
          ],
          const SizedBox(height: Space.x3),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: TextField(
                  key: const Key('identity-name-field'),
                  controller: _name,
                  enabled: enabled,
                  textCapitalization: TextCapitalization.characters,
                  maxLength: 120,
                  decoration: const InputDecoration(labelText: 'Another spelling', hintText: 'T. HEMANTH KUMAR', counterText: ''),
                  onSubmitted: _addName,
                ),
              ),
              const SizedBox(width: 8),
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: OutlinedButton(
                  key: const Key('identity-name-add'),
                  style: OutlinedButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                  onPressed: enabled && _name.text.trim().length >= 2 ? () => _addName(_name.text) : null,
                  child: const Text('Add'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 24),
          const SectionTitle('Identity numbers'),
          for (final id in _ids)
            ListTile(
              key: Key('identity-id-${id.norm}'),
              contentPadding: EdgeInsets.zero,
              title: Text(id.value, style: text.body.weight(500)),
              subtitle: Text(id.kind == AdvocateIdKind.other && id.label.isNotEmpty ? id.label : id.kind.label, style: text.meta),
              trailing: IconButton(
                tooltip: 'Remove ${id.value}',
                onPressed: enabled
                    ? () => setState(() {
                        _ids = [for (final x in _ids) if (x != id) x];
                        _touched = true;
                      })
                    : null,
                icon: const Icon(Icons.close_rounded),
              ),
            ),
          DropdownButtonFormField<AdvocateIdKind>(
            key: const Key('identity-id-kind'),
            initialValue: _idKind,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Kind'),
            items: [for (final k in AdvocateIdKind.choices) DropdownMenuItem(value: k, child: Text(k.label, overflow: TextOverflow.ellipsis))],
            onChanged: enabled ? (k) => setState(() => _idKind = k ?? AdvocateIdKind.enrolment) : null,
          ),
          if (_idKind == AdvocateIdKind.other) ...[
            const SizedBox(height: 8),
            TextField(
              key: const Key('identity-id-label'),
              controller: _idLabel,
              enabled: enabled,
              maxLength: 60,
              decoration: const InputDecoration(labelText: 'What it is', hintText: 'Bar association membership', counterText: ''),
            ),
          ],
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: TextField(
                  key: const Key('identity-id-value'),
                  controller: _idValue,
                  enabled: enabled,
                  autocorrect: false,
                  textCapitalization: TextCapitalization.characters,
                  maxLength: 40,
                  decoration: InputDecoration(labelText: 'Number, in any format', hintText: _idKind.hint, counterText: ''),
                  onSubmitted: (_) => _addId(),
                ),
              ),
              const SizedBox(width: 8),
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: OutlinedButton(
                  key: const Key('identity-id-add'),
                  style: OutlinedButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget)),
                  onPressed: enabled && _idValue.text.trim().isNotEmpty ? _addId : null,
                  child: const Text('Add'),
                ),
              ),
            ],
          ),
          Text('Spaces, dashes and slashes do not matter: "TS 1234 2015" and "TS/1234/2015" are the same.', style: text.meta.copyWith(fontSize: 12.5)),
          const SizedBox(height: 24),
          SectionTitle(
            'Courts I practise in',
            action: TextButton.icon(key: const Key('identity-court-add'), onPressed: enabled ? _addCourt : null, icon: const Icon(Icons.add, size: 18), label: const Text('Add')),
          ),
          if (_courts.isEmpty) Text('No courts yet. Your primary court decides which cause lists and portals come first.', style: text.meta),
          for (final c in _courts)
            ListTile(
              key: Key('identity-court-${c.title}'),
              contentPadding: EdgeInsets.zero,
              leading: IconButton(
                tooltip: c.primary ? '${c.title} is your primary court' : 'Make ${c.title} primary',
                onPressed: enabled && !c.primary
                    ? () => setState(() {
                        _courts = makePrimary(_courts, c);
                        _touched = true;
                      })
                    : null,
                icon: Icon(c.primary ? Icons.star_rounded : Icons.star_outline_rounded, color: c.primary ? status.judgment : status.mutedFg),
              ),
              title: Text(c.title, style: text.body.weight(500)),
              subtitle: c.primary ? Text('Primary', style: text.meta) : null,
              trailing: IconButton(
                tooltip: 'Remove ${c.title}',
                onPressed: enabled
                    ? () => setState(() {
                        _courts = removeCourt(_courts, c);
                        _touched = true;
                      })
                    : null,
                icon: const Icon(Icons.close_rounded),
              ),
            ),
          const SizedBox(height: 24),
          const SectionTitle('Mobile for court portals'),
          TextField(
            key: const Key('identity-mobile'),
            controller: _mobile,
            enabled: enabled,
            keyboardType: TextInputType.phone,
            maxLength: 20,
            decoration: const InputDecoration(labelText: 'Mobile number', hintText: '98480 12345', counterText: ''),
          ),
          Text('Only to show you which number the court portals send their codes to.', style: text.meta.copyWith(fontSize: 12.5)),
        ],
        FormError(_error),
        const SizedBox(height: 20),
        ActionButton(key: const Key('identity-save'), label: 'Save', busy: _busy, onPressed: _dirty ? _save : null),
        if (widget.onboarding) ...[
          const SizedBox(height: 8),
          TextButton(key: const Key('identity-later'), onPressed: _busy ? null : _later, child: const Text('Later')),
        ],
      ],
    );
  }
}

/// Picks a court: either High Court, or district courts by district (or typed).
class _CourtPicker extends StatefulWidget {
  const _CourtPicker();

  @override
  State<_CourtPicker> createState() => _CourtPickerState();
}

class _CourtPickerState extends State<_CourtPicker> {
  var _telangana = true;
  final _other = TextEditingController();

  @override
  void dispose() {
    _other.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final districts = _telangana ? telanganaDistricts : andhraDistricts;
    void pick(PracticeCourt c) => Navigator.of(context).pop(c);
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.7),
      child: ListView(
        shrinkWrap: true,
        children: [
          ListTile(
            key: const Key('court-pick-TSHC'),
            leading: const Icon(Icons.account_balance_outlined),
            title: const Text('Telangana High Court'),
            onTap: () => pick(const PracticeCourt(code: PracticeCourtCode.tshc, name: 'Telangana High Court')),
          ),
          ListTile(
            key: const Key('court-pick-APHC'),
            leading: const Icon(Icons.account_balance_outlined),
            title: const Text('AP High Court'),
            onTap: () => pick(const PracticeCourt(code: PracticeCourtCode.aphc, name: 'AP High Court')),
          ),
          const SizedBox(height: Space.stack),
          Text('District courts', style: text.body.weight(600)),
          const SizedBox(height: 8),
          SegmentedButton<bool>(
            segments: const [ButtonSegment(value: true, label: Text('Telangana')), ButtonSegment(value: false, label: Text('Andhra Pradesh'))],
            selected: {_telangana},
            onSelectionChanged: (s) => setState(() => _telangana = s.first),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const Key('court-pick-other'),
                  controller: _other,
                  textCapitalization: TextCapitalization.words,
                  decoration: const InputDecoration(labelText: 'Or type the court', hintText: 'City Civil Court, Hyderabad'),
                ),
              ),
              TextButton(
                onPressed: () {
                  final t = _other.text.trim();
                  if (t.length >= 3) pick(PracticeCourt(code: PracticeCourtCode.district, name: t));
                },
                child: const Text('Add'),
              ),
            ],
          ),
          for (final d in districts)
            ListTile(
              dense: true,
              title: Text(d),
              onTap: () => pick(PracticeCourt(code: PracticeCourtCode.district, district: d, name: districtCourtName(d, telangana: _telangana))),
            ),
        ],
      ),
    );
  }
}

/// Today's gentle reminder until the identity step is done (India site).
class IdentityTodayCard extends ConsumerWidget {
  const IdentityTodayCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fresh = ref.watch(freshMeStateProvider);
    if (!ref.watch(indiaSiteProvider) || fresh == null || !fresh.live || !fresh.user.hasIdentityFields || fresh.user.identityDone) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: Material(
        key: const Key('identity-today-card'),
        color: Theme.of(context).colorScheme.surfaceContainerLowest,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: status.border)),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () => pushPage<void>(context, const IdentityPage()),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Icon(Icons.badge_outlined, color: status.mutedFg),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Add how the courts print your name', style: text.body.weight(600)),
                      const SizedBox(height: 2),
                      Text('Your name, enrolment number and courts, so Lisa finds your listings.', style: text.meta),
                    ],
                  ),
                ),
                const SizedBox(width: Space.x3),
                const Disclosure(),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
