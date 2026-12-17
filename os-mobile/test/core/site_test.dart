import 'dart:io';
import 'dart:ui';

import 'package:councilgpt_os/core/site.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('site_defaults_to_india_for_en_IN', () {
    expect(Site.defaultForLocale(const Locale('en', 'IN')), Site.india);
    expect(Site.defaultForLocale(const Locale('hi', 'IN')), Site.india);
    expect(Site.defaultForLocale(const Locale('en', 'US')), Site.us);
    expect(Site.defaultForLocale(const Locale('en', 'GB')), Site.us);
    expect(Site.defaultForLocale(const Locale('en')), Site.us);
  });

  group('region detection (no saved site)', () {
    const ist = Duration(hours: 5, minutes: 30);
    test('a UTC+05:30 clock is India whatever the language', () {
      expect(Site.detect(utcOffset: ist, locale: const Locale('en', 'US')), Site.india);
      expect(Site.detect(utcOffset: ist, locale: const Locale('en')), Site.india);
    });

    test('elsewhere an Indian locale still means India', () {
      expect(Site.detect(utcOffset: const Duration(hours: -5), locale: const Locale('en', 'IN')), Site.india);
    });

    test('anything else is the United States', () {
      expect(Site.detect(utcOffset: Duration.zero, locale: const Locale('en', 'GB')), Site.us);
      expect(Site.detect(utcOffset: const Duration(hours: 5, minutes: 45), locale: const Locale('ne', 'NP')), Site.us);
    });

    test('a saved choice always wins over detection', () async {
      SharedPreferences.setMockInitialValues({siteKey: 'us'});
      final prefs = await SharedPreferences.getInstance();
      expect(resolveSite(prefs, utcOffset: ist, locale: const Locale('en', 'IN')), Site.us);
      await prefs.setString(siteKey, 'https://firm.example.com');
      expect(resolveSite(prefs, utcOffset: ist, locale: const Locale('en', 'IN')), Site.custom('firm.example.com'));

      SharedPreferences.setMockInitialValues({});
      final empty = await SharedPreferences.getInstance();
      expect(resolveSite(empty, utcOffset: ist, locale: const Locale('en', 'US')), Site.india);
    });

    test('rememberSite saves only when nothing is saved', () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      await rememberSite(prefs, Site.india);
      expect(prefs.getString(siteKey), 'india');
      await rememberSite(prefs, Site.us);
      expect(prefs.getString(siteKey), 'india');
    });

    test('a regional address reads as that region', () {
      expect(Site.parse('https://app.in.councilgpt.com'), isA<PresetSite>());
      expect(Site.parse('https://app.in.councilgpt.com')!.stored, 'india');
    });
  });

  test('regional sites', () {
    expect(Site.us.baseUrl, 'https://app.us.councilgpt.com');
    expect(Site.india.baseUrl, 'https://app.in.councilgpt.com');
    expect(Site.us.label, isNot(Site.india.label));
  });

  test('custom site is normalized and round trips through its stored form', () {
    expect(Site.custom('https://firm.example.com/').baseUrl, 'https://firm.example.com');
    expect(Site.custom('  firm.example.com  ').baseUrl, 'https://firm.example.com');
    expect(Site.custom('http://localhost:3100').baseUrl, 'http://localhost:3100');
    expect(Site.custom('https://firm.example.com').label, 'firm.example.com');
    for (final s in [Site.us, Site.india, Site.custom('https://firm.example.com')]) {
      expect(Site.parse(s.stored), s);
    }
    expect(Site.parse(null), isNull);
    expect(Site.parse(''), isNull);
    expect(Site.parse('ftp://nope'), isNull);
  });

  test('the Settings line names the region, or says a custom server, with its address', () {
    expect(Site.us.summary, 'United States · app.us.councilgpt.com');
    expect(Site.india.summary, 'India · app.in.councilgpt.com');
    expect(Site.custom('http://localhost:3100').summary, 'Custom server · localhost:3100');
    expect(Site.custom('firm.example.com').summary, 'Custom server · firm.example.com');
  });

  test('plain http is for this machine and private networks only', () {
    for (final ok in [
      'http://localhost:3100',
      'http://127.0.0.1:3100',
      'http://10.0.2.2:3100',
      'http://10.1.2.3',
      'http://172.16.0.1',
      'http://172.31.255.255',
      'http://192.168.1.20:3000',
    ]) {
      expect(Site.custom(ok).baseUrl, ok);
    }
    for (final bad in [
      'http://app.example.com',
      'http://8.8.8.8',
      'http://172.15.0.1',
      'http://172.32.0.1',
      'http://192.169.0.1',
      'http://11.0.0.1',
      'http://10.0.0.1.evil.com',
      'http://localhost.evil.com',
      'http://127.0.0.2',
      'http://999.1.1.1',
      // A leading zero can be read as octal by the phone's resolver: 010.0.0.1 is 8.0.0.1.
      'http://010.0.0.1',
      'http://0192.168.1.1',
      'http://192.168.01.1',
    ]) {
      expect(() => Site.custom(bad), throwsFormatException, reason: bad);
    }
    // https is fine anywhere.
    expect(Site.custom('https://app.example.com').baseUrl, 'https://app.example.com');
    expect(Site.custom('https://192.168.1.20').baseUrl, 'https://192.168.1.20');
    // Without a scheme: http only where http is allowed.
    expect(Site.custom('localhost:3100').baseUrl, 'http://localhost:3100');
    expect(Site.custom('192.168.1.20:3000').baseUrl, 'http://192.168.1.20:3000');
    expect(Site.custom('example.com').baseUrl, 'https://example.com');
  });

  test('custom site rejects credentials, queries and fragments in the address', () {
    for (final bad in ['https://user:pw@example.com', 'https://example.com?x=1', 'https://example.com/#a']) {
      expect(() => Site.custom(bad), throwsFormatException, reason: bad);
    }
  });

  test('iOS allows plain http for local networking only', () {
    final plist = File('ios/Runner/Info.plist').readAsStringSync();
    expect(plist, contains('<key>NSAllowsLocalNetworking</key>\n\t\t<true/>'));
    expect(plist, isNot(contains('NSAllowsArbitraryLoads')));
    expect(plist, isNot(contains('NSExceptionDomains')));
  });

  test('custom site rejects what is not a web address', () {
    for (final bad in ['', '   ', 'ftp://x.com', 'https://']) {
      expect(() => Site.custom(bad), throwsFormatException, reason: bad);
    }
  });
}
