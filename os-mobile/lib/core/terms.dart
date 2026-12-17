// The capitalised getters (Matter, Matters) read like the words they stand for.
// ignore_for_file: non_constant_identifier_names

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api/api_client.dart';
import 'pb/pb_client.dart';
import 'site.dart';

/// The words the app uses for a matter. Indian lawyers say "case": on the
/// India site every "matter" the app shows reads "case" (the US site keeps
/// "matter"). Only words change: routes, API paths, JSON keys and identifiers
/// stay `matter`.
///
/// Read [terms] (the current site's words) anywhere a string is built:
/// `'Open ${terms.matter}'`. [TermsHost] at the app's root keeps it current
/// and rebuilds the screens when it changes.
@immutable
class Terms {
  const Terms._({required this.cases});

  /// "Matter" words (the US site, and the default).
  static const matterWords = Terms._(cases: false);

  /// "Case" words (the India site).
  static const caseWords = Terms._(cases: true);

  /// True for "case", false for "matter".
  final bool cases;

  /// "matter" or "case".
  String get matter => cases ? 'case' : 'matter';

  /// "matters" or "cases".
  String get matters => cases ? 'cases' : 'matters';

  /// "Matter" or "Case".
  String get Matter => cases ? 'Case' : 'Matter';

  /// "Matters" or "Cases".
  String get Matters => cases ? 'Cases' : 'Matters';

  /// "MATTERS" or "CASES", for a section title in capitals.
  String get MATTERS => cases ? 'CASES' : 'MATTERS';

  /// [n] with the right noun: "1 matter", "3 cases".
  String count(int n) => '$n ${n == 1 ? matter : matters}';

  /// The firm's own reference for a matter, where the court's case number may
  /// sit beside it. On the India site the firm's number is the "File number"
  /// and only the court's number is the "Case number".
  String get firmNumber => cases ? 'File number' : 'Matter number';

  /// [firmNumber] mid-sentence: "matter number" or "file number".
  String get firmNumberLower => cases ? 'file number' : 'matter number';

  /// Swaps the matter words in [text] for this site's ("New matter" ->
  /// "New case", "matters" -> "cases"), keeping capitals. For text the app
  /// composes from a fixed English template; never for API values.
  String apply(String text) {
    if (!cases) return text;
    // The firm's number is the "File number", so it is never mistaken for
    // the court's case number.
    text = text.replaceAll('Matter number', firmNumber).replaceAll('matter number', firmNumberLower);
    return text.replaceAllMapped(_word, (m) {
      final w = m[0]!;
      final plural = w.toLowerCase().endsWith('s');
      final base = plural ? 'cases' : 'case';
      if (w == w.toUpperCase()) return base.toUpperCase();
      if (w[0] == w[0].toUpperCase()) return base[0].toUpperCase() + base.substring(1);
      return base;
    });
  }

  static final _word = RegExp(r'\b[Mm][Aa][Tt][Tt][Ee][Rr][Ss]?\b');

  @override
  bool operator ==(Object other) => other is Terms && other.cases == cases;

  @override
  int get hashCode => cases.hashCode;

  @override
  String toString() => cases ? 'Terms(case)' : 'Terms(matter)';

  /// The words in use now. Set by [TermsHost]; matter words until then (and in
  /// tests that do not pick a site).
  static Terms current = matterWords;
}

/// The current site's words; see [Terms].
Terms get terms => Terms.current;

/// What `GET /api/os/deployment` reports as the server's country ("IN",
/// "US"), for a custom server. Null for the preset sites, when signed out, or
/// when the server does not say.
final deploymentCountryProvider = FutureProvider<String?>((ref) async {
  final site = ref.watch(siteProvider);
  if (site is! CustomSite) return null;
  if (ref.watch(authStateProvider) == null) return null;
  try {
    final body = await ref.read(osApiProvider).get<Map<String, dynamic>>('/deployment');
    final c = body['country'];
    return c is String && c.isNotEmpty ? c.toUpperCase() : null;
  } catch (_) {
    return null;
  }
});

/// The words for the current site: India -> case, US -> matter, a custom
/// server -> its reported country (case for "IN"), else matter.
final termsProvider = Provider<Terms>((ref) {
  final site = ref.watch(siteProvider);
  if (site == Site.india) return Terms.caseWords;
  if (site == Site.us) return Terms.matterWords;
  return ref.watch(deploymentCountryProvider).value == 'IN' ? Terms.caseWords : Terms.matterWords;
});

/// Keeps [Terms.current] in step with [termsProvider] and, when the words
/// change (another site, or a custom server's answer arrives), rebuilds every
/// screen so each string is built again with the new words. State is kept.
class TermsHost extends ConsumerStatefulWidget {
  const TermsHost({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<TermsHost> createState() => _TermsHostState();
}

class _TermsHostState extends ConsumerState<TermsHost> {
  @override
  void dispose() {
    // Tests mount one app after another; the next starts from matter words.
    Terms.current = Terms.matterWords;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final next = ref.watch(termsProvider);
    if (next != Terms.current) {
      Terms.current = next;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _rebuildAll(context as Element);
      });
    }
    return widget.child;
  }

  static void _rebuildAll(Element element) {
    element.markNeedsBuild();
    element.visitChildren(_rebuildAll);
  }
}
