// The advocate's identity (spec section 3): how cause lists print their name,
// their identity numbers and the courts they practise in. Pure functions, so
// the web and the phone can be checked against the same examples.

import '../../data/models.dart';

/// Spellings of [name] as cause lists tend to print it, the name as given
/// first. "Hemanth Kumar T" (or "T. Hemanth Kumar") suggests "Hemanth Kumar T",
/// "T. Hemanth Kumar" and "T.H. Kumar". A name with no initials is read both
/// ways (surname first and surname last), so "Thota Hemanth Kumar" also
/// suggests "Hemanth Kumar Thota" and "T. Hemanth Kumar". At most [max]
/// suggestions, none repeated (case and spacing ignored), none in [except].
List<String> suggestNameSpellings(String name, {Iterable<String> except = const [], int max = 6}) {
  final tokens = [
    for (final t in name.replaceAll('.', ' ').split(RegExp(r'\s+')))
      if (t.trim().isNotEmpty) t.trim(),
  ];
  if (tokens.isEmpty) return const [];
  String cap(String w) => w.length <= 1 ? w.toUpperCase() : w[0].toUpperCase() + w.substring(1);
  final words = [for (final t in tokens) if (t.length > 1) cap(t)];
  final initials = [for (final t in tokens) if (t.length == 1) t.toUpperCase()];

  final out = <String>[];
  void add(String s) {
    final clean = s.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (clean.isNotEmpty) out.add(clean);
  }

  String dotted(List<String> letters) => letters.map((l) => '$l.').join();

  // As written, tidied.
  add(name.replaceAll(RegExp(r'\s+'), ' ').trim());

  if (words.isEmpty) {
    add(dotted(initials));
  } else if (initials.isNotEmpty) {
    // The initials are the surname (and any other abbreviated names).
    add('${words.join(' ')} ${initials.join(' ')}');
    add('${dotted(initials)} ${words.join(' ')}');
    if (words.length > 1) {
      add('${dotted([...initials, for (final w in words.sublist(0, words.length - 1)) w[0].toUpperCase()])} ${words.last}');
    }
  } else if (words.length > 1) {
    for (final surnameLast in [true, false]) {
      final surname = surnameLast ? words.last : words.first;
      final given = surnameLast ? words.sublist(0, words.length - 1) : words.sublist(1);
      final s = surname[0].toUpperCase();
      add('$surname ${given.join(' ')}');
      add('${given.join(' ')} $surname');
      add('$s. ${given.join(' ')}');
      add('${given.join(' ')} $s');
      if (given.length > 1) add('${dotted([s, for (final g in given.sublist(0, given.length - 1)) g[0].toUpperCase()])} ${given.last}');
    }
  }

  String key(String s) => s.toLowerCase().replaceAll(RegExp(r'[\s.]+'), ' ').trim();
  final skip = {for (final e in except) key(e)};
  final seen = <String>{};
  final result = <String>[];
  for (final s in out) {
    final k = key(s);
    if (skip.contains(k) || !seen.add(k)) continue;
    result.add(s);
    if (result.length >= max) break;
  }
  return result;
}

/// True when [a] and [b] are the same number once normalised.
bool sameAdvocateId(String a, String b) => normalizeAdvocateId(a) == normalizeAdvocateId(b);

/// Adds [id] to [ids] unless the same number (normalised, same kind) is there.
List<AdvocateId> addAdvocateId(List<AdvocateId> ids, AdvocateId id) {
  if (id.value.trim().isEmpty) return ids;
  if (ids.any((x) => x.norm == id.norm && x.kind == id.kind)) return ids;
  return [...ids, id];
}

/// Makes [court] the primary one: it moves to the top and the others lose the flag.
List<PracticeCourt> makePrimary(List<PracticeCourt> courts, PracticeCourt court) {
  final rest = [for (final c in courts) if (!c.sameAs(court)) c.copyWith(primary: false)];
  return [court.copyWith(primary: true), ...rest];
}

/// Adds [court], primary when it is the first. A court already there is not added twice.
List<PracticeCourt> addCourt(List<PracticeCourt> courts, PracticeCourt court) {
  if (courts.any((c) => c.sameAs(court))) return courts;
  if (courts.isEmpty) return [court.copyWith(primary: true)];
  return [...courts, court.copyWith(primary: false)];
}

/// Removes [court]; when it was the primary one the next becomes primary.
List<PracticeCourt> removeCourt(List<PracticeCourt> courts, PracticeCourt court) {
  final rest = [for (final c in courts) if (!c.sameAs(court)) c];
  if (rest.isEmpty || rest.any((c) => c.primary)) return rest;
  return [rest.first.copyWith(primary: true), ...rest.skip(1)];
}

/// The request body for `POST /api/os/profile/identity`, exactly as the
/// server's (strict) schema takes it: numbers as `{kind, label?, value}` (the
/// server keeps its own normalised copy), courts as `{code, district?, name, primary}`.
Map<String, Object?> identityBody({
  required List<String> names,
  required List<AdvocateId> ids,
  required List<PracticeCourt> courts,
  required String portalMobile,
}) => {
  'names': [for (final n in names) if (n.trim().isNotEmpty) n.trim()],
  'advocate_ids': [
    for (final i in ids)
      if (i.value.trim().isNotEmpty) {for (final e in i.toJson().entries) if (e.key != 'norm') e.key: e.value},
  ],
  'courts': [for (final c in courts) c.toJson()],
  'portal_mobile': portalMobile.trim(),
};

/// Districts with district courts, by state. Free text is allowed too.
const telanganaDistricts = [
  'Adilabad', 'Bhadradri Kothagudem', 'Hanumakonda', 'Hyderabad', 'Jagtial', 'Jangaon', 'Jayashankar Bhupalpally', 'Jogulamba Gadwal',
  'Kamareddy', 'Karimnagar', 'Khammam', 'Kumuram Bheem Asifabad', 'Mahabubabad', 'Mahabubnagar', 'Mancherial', 'Medak', 'Medchal Malkajgiri',
  'Mulugu', 'Nagarkurnool', 'Nalgonda', 'Narayanpet', 'Nirmal', 'Nizamabad', 'Peddapalli', 'Rajanna Sircilla', 'Rangareddy', 'Sangareddy',
  'Siddipet', 'Suryapet', 'Vikarabad', 'Wanaparthy', 'Warangal', 'Yadadri Bhuvanagiri',
];

const andhraDistricts = [
  'Alluri Sitharama Raju', 'Anakapalli', 'Anantapur', 'Annamayya', 'Bapatla', 'Chittoor', 'East Godavari', 'Eluru', 'Guntur', 'Kakinada',
  'Konaseema', 'Krishna', 'Kurnool', 'Nandyal', 'NTR', 'Palnadu', 'Parvathipuram Manyam', 'Prakasam', 'Sri Potti Sriramulu Nellore',
  'Sri Sathya Sai', 'Srikakulam', 'Tirupati', 'Visakhapatnam', 'Vizianagaram', 'West Godavari', 'YSR Kadapa',
];

/// The name a district court gets when picked from the list.
String districtCourtName(String district, {required bool telangana}) => 'District courts, $district (${telangana ? 'Telangana' : 'Andhra Pradesh'})';
