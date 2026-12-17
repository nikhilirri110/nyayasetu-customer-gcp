import 'dart:ui' show Locale, PlatformDispatcher;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'pb/secure_auth_store.dart';

/// shared_preferences key holding the chosen site.
const siteKey = 'site';

/// Which CouncilGPT deployment the app talks to: a regional site or a custom
/// address (set under Advanced).
sealed class Site {
  const Site();

  static const Site us = PresetSite._('us', 'United States', 'https://app.us.councilgpt.com');
  static const Site india = PresetSite._('india', 'India', 'https://app.in.councilgpt.com');

  /// A custom address. Accepts `host`, `https://host` or `http://host:port`
  /// (trailing slashes are dropped). Throws [FormatException] when it is not
  /// a web address.
  factory Site.custom(String url) => CustomSite._(_normalize(url));

  /// India for an Indian locale, the US site for everything else.
  factory Site.defaultForLocale(Locale locale) => locale.countryCode?.toUpperCase() == 'IN' ? india : us;

  /// The region to offer when none is saved, from what the phone already
  /// knows (no permission, no network): India when the clock is on UTC+05:30
  /// (India and Sri Lanka, whatever the language setting), else India for an
  /// Indian locale, else the United States. Only a default: the person can
  /// always change it.
  static Site detect({required Duration utcOffset, required Locale locale}) =>
      utcOffset == const Duration(hours: 5, minutes: 30) ? india : Site.defaultForLocale(locale);

  /// One line for Settings: the region and its server ("United States ·
  /// app.us.councilgpt.com"), or "Custom server · localhost:3100".
  String get summary {
    final self = this;
    final at = Uri.parse(baseUrl).authority;
    return self is CustomSite ? 'Custom server · $at' : '$label · $at';
  }

  /// Reads what [stored] wrote; null when [raw] is empty or not a site.
  static Site? parse(String? raw) {
    final v = raw?.trim() ?? '';
    if (v.isEmpty) return null;
    if (v == 'us') return us;
    if (v == 'india') return india;
    try {
      final custom = Site.custom(v);
      // A regional site's own address (a session stamp) reads as that region.
      return [us, india].firstWhere((s) => s == custom, orElse: () => custom);
    } on FormatException {
      return null;
    }
  }

  /// Web address with no trailing slash, e.g. `https://app.us.councilgpt.com`.
  String get baseUrl;

  /// What the site picker shows.
  String get label;

  /// What is saved under [siteKey].
  String get stored;

  @override
  bool operator ==(Object other) => other is Site && other.baseUrl == baseUrl;

  @override
  int get hashCode => baseUrl.hashCode;

  @override
  String toString() => 'Site($baseUrl)';
}

final class PresetSite extends Site {
  const PresetSite._(this.stored, this.label, this.baseUrl);

  @override
  final String stored;
  @override
  final String label;
  @override
  final String baseUrl;
}

final class CustomSite extends Site {
  const CustomSite._(this.baseUrl);

  @override
  final String baseUrl;

  @override
  String get label => Uri.parse(baseUrl).host;

  @override
  String get stored => baseUrl;
}

String _normalize(String input) {
  var v = input.trim();
  if (v.isEmpty) throw const FormatException('Enter a web address');
  if (!v.contains('://')) {
    // Typed without a scheme: https, except on your own machine or network.
    final host = Uri.tryParse('https://$v')?.host ?? '';
    v = '${allowsCleartext(host) ? 'http' : 'https'}://$v';
  }
  final uri = Uri.tryParse(v);
  if (uri == null ||
      !(uri.scheme == 'https' || uri.scheme == 'http') ||
      uri.host.isEmpty ||
      uri.userInfo.isNotEmpty ||
      uri.hasQuery ||
      uri.hasFragment) {
    throw const FormatException('Enter a web address like https://app.example.com');
  }
  if (uri.scheme == 'http' && !allowsCleartext(uri.host)) {
    throw const FormatException('Use https:// for this address. Plain http works only on your own machine or network.');
  }
  return v.replaceAll(RegExp(r'/+$'), '');
}

/// Hosts that may be reached without TLS: this machine (`localhost`,
/// 127.0.0.1, and 10.0.2.2 which is the host seen from the Android emulator)
/// and private networks (10/8, 172.16/12, 192.168/16). Everything else must be https.
bool allowsCleartext(String host) {
  if (host == 'localhost') return true;
  // Octets without leading zeros: a resolver may read 010 as octal (8), so
  // 010.0.0.1 would be a public address that only looks private.
  final m = RegExp(r'^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$').firstMatch(host);
  if (m == null) return false;
  final o = [for (var i = 1; i <= 4; i++) int.parse(m.group(i)!)];
  if (o.any((n) => n > 255)) return false;
  return (o[0] == 127 && o[1] == 0 && o[2] == 0 && o[3] == 1) ||
      o[0] == 10 ||
      (o[0] == 172 && o[1] >= 16 && o[1] <= 31) ||
      (o[0] == 192 && o[1] == 168);
}

/// Overridden at startup with the loaded instance (see `loadCoreOverrides`).
final sharedPreferencesProvider = Provider<SharedPreferences>(
  (ref) => throw UnimplementedError('sharedPreferencesProvider must be overridden at startup'),
);

/// The saved site, or the one [Site.detect] picks when none is saved. A saved
/// site always wins, so travel or a time zone change never moves it.
/// [utcOffset] and [locale] default to the phone's own (tests pass them).
Site resolveSite(SharedPreferences prefs, {Duration? utcOffset, Locale? locale}) =>
    Site.parse(prefs.getString(siteKey)) ??
    Site.detect(
      utcOffset: utcOffset ?? DateTime.now().timeZoneOffset,
      locale: locale ?? PlatformDispatcher.instance.locale,
    );

/// Saves [site] under [siteKey] unless a site is already saved (after a
/// sign-in, so the region stays put on later launches). Only an explicit
/// choice ([SiteController.choose]) replaces a saved site.
Future<void> rememberSite(SharedPreferences prefs, Site site) async {
  if (Site.parse(prefs.getString(siteKey)) != null) return;
  await prefs.setString(siteKey, site.stored);
}

final siteProvider = NotifierProvider<SiteController, Site>(SiteController.new);

class SiteController extends Notifier<Site> {
  @override
  Site build() {
    return resolveSite(ref.watch(sharedPreferencesProvider));
  }

  /// Switches site and signs out: a session token is only good on the site
  /// that issued it and must never be sent to another address. The store is
  /// rebound (and signed out in memory) before the new site takes effect; the
  /// stored copy is then deleted and checked.
  Future<void> choose(Site site) async {
    if (site == state) return;
    final wiped = ref.read(authStoreProvider).rebind(site.baseUrl);
    state = site;
    await ref.read(sharedPreferencesProvider).setString(siteKey, site.stored);
    await wiped;
  }
}
