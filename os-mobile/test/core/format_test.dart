import 'package:councilgpt_os/core/format.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  // Expected values come from running lib/os/format.ts (Node) on the same inputs.
  final now = DateTime.utc(2026, 10, 18, 12);

  group('compactAgo: the trailing time column', () {
    final now = DateTime(2026, 10, 20, 18);
    test('now, minutes, hours, days', () {
      expect(compactAgo(now.subtract(const Duration(seconds: 20)), now: now), 'now');
      expect(compactAgo(now.add(const Duration(minutes: 2)), now: now), 'now', reason: 'a server clock a little ahead');
      expect(compactAgo(now.subtract(const Duration(minutes: 1)), now: now), '1 m');
      expect(compactAgo(now.subtract(const Duration(minutes: 8, seconds: 40)), now: now), '8 m');
      expect(compactAgo(now.subtract(const Duration(minutes: 59)), now: now), '59 m');
      expect(compactAgo(now.subtract(const Duration(hours: 1)), now: now), '1 h');
      expect(compactAgo(now.subtract(const Duration(hours: 8, minutes: 50)), now: now), '8 h');
      expect(compactAgo(now.subtract(const Duration(hours: 23, minutes: 59)), now: now), '23 h');
      expect(compactAgo(now.subtract(const Duration(days: 1)), now: now), '1 d');
      expect(compactAgo(now.subtract(const Duration(days: 6, hours: 23)), now: now), '6 d');
      expect(compactAgo(null, now: now), '');
    });

    test('a week or more: the day, in the site\'s order', () {
      final oct13 = DateTime(2026, 10, 13, 9);
      expect(compactAgo(oct13, now: now), 'Oct 13', reason: 'US: en-US month first');
      expect(compactAgo(oct13, now: now, dayFirst: true), '13 Oct', reason: 'India: en-IN day first');
      final lastYear = DateTime(2025, 12, 30);
      expect(compactAgo(lastYear, now: now), 'Dec 30, 2025');
      expect(compactAgo(lastYear, now: now, dayFirst: true), '30 Dec 2025');
    });

    test('dayMonth', () {
      expect(dayMonth(DateTime(2026, 10, 18)), 'Oct 18');
      expect(dayMonth(DateTime(2026, 10, 18), dayFirst: true), '18 Oct');
    });
  });

  test('format_matches_web_examples', () {
    expect(relTime('2026-10-18 11:57:00.000Z', now: now), '3 mins ago');
    expect(relTime('2026-10-18 09:00:00.000Z', now: now), '3 hours ago');
    expect(relTime('2026-10-15 12:00:00.000Z', now: now), '3 days ago');
    expect(relTime('2026-10-18 12:05:00.000Z', now: now), 'in 5 mins');
    expect(relTime('2026-10-19 12:00:00.000Z', now: now), 'in 1 day');
    expect(relTime('2026-10-18 11:59:30.000Z', now: now), 'just now');
    expect(relTime('2026-10-18 12:00:20.000Z', now: now), 'in a moment');
    expect(relTime('2026-10-18 11:00:00.000Z', now: now), '1 hour ago');
    expect(relTime('2026-10-18 11:59:15.000Z', now: now), '1 min ago');
    expect(relTime('2026-10-18 11:15:30.000Z', now: now), '45 mins ago');
    expect(relTime('2026-09-03T10:00:00', now: now), 'Sep 3, 2026');
    expect(ago('2026-10-18 12:05:00.000Z', now: now), 'just now');
    expect(ago('2026-10-18 11:57:00.000Z', now: now), '3 mins ago');

    expect(shortDate('2026-10-18 23:30:00.000Z'), 'Oct 18, 2026');
    expect(shortDate('2026-01-05 00:00:00.000Z'), 'Jan 5, 2026');
    // No zone on the input: read as local time in both JS and Dart, so this holds in any time zone.
    expect(dateTime('2026-10-18T15:45:00'), 'Oct 18, 3:45 PM');
    expect(dateTime('2026-10-18 00:05:00'), 'Oct 18, 12:05 AM');
    expect(dateTime('2026-10-18 12:00:00'), 'Oct 18, 12:00 PM');

    expect(usd(0), r'$0.000');
    expect(usd(0.042), r'$0.042');
    expect(usd(0.0005), r'$0.001');
    expect(usd(0.9996), r'$1.000');
    expect(usd(1), r'$1.00');
    expect(usd(12.5), r'$12.50');
    expect(usd(12.345), r'$12.35');
    expect(usd(1.005), r'$1.00');
    expect(usd(2.675), r'$2.67');
    expect(usd(1234.5678), r'$1234.57');
    expect(usd(-0.5), r'$-0.500');
    expect(usd(null), r'$0.000');

    expect(fileSize(0), '0 B');
    expect(fileSize(1023), '1023 B');
    expect(fileSize(1536), '2 KB');
    expect(fileSize(500000), '488 KB');
    expect(fileSize(1048576), '1.0 MB');
    expect(fileSize(10 * 1048576), '10 MB');
    expect(fileSize(52428800), '50 MB');
  });

  test('empty or unreadable dates read as blank', () {
    for (final s in [null, '', 'garbage']) {
      expect(relTime(s, now: now), '');
      expect(shortDate(s), '');
      expect(dateTime(s), '');
    }
  });
}
