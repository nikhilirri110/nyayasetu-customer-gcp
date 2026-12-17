import 'dart:io';

import 'package:councilgpt_os/app/routes.dart';
import 'package:flutter_test/flutter_test.dart';

/// The Android app-link filter (`AndroidManifest.xml`) must open the app for
/// every place a link may name, and for nothing else under /m (the Drive
/// picker is a web page the app shows itself).
void main() {
  final manifest = File('android/app/src/main/AndroidManifest.xml').readAsStringSync();
  final filter = RegExp(r'<intent-filter android:autoVerify="true">([\s\S]*?)</intent-filter>').firstMatch(manifest)!.group(1)!;
  final prefixes = [for (final m in RegExp(r'android:pathPrefix="([^"]+)"').allMatches(filter)) m.group(1)!];
  final paths = [for (final m in RegExp(r'android:path="([^"]+)"').allMatches(filter)) m.group(1)!];

  /// What a link to [pattern] looks like on the site, with made-up ids.
  String sample(String pattern) => '/m${pattern.replaceAll(RegExp(r':\w+'), 'abc123')}';

  bool opensApp(String path) => paths.contains(path) || prefixes.any(path.startsWith);

  test('the filter has both sites and the bare /m', () {
    expect(filter, contains('android:host="app.us.councilgpt.com"'));
    expect(filter, contains('android:host="app.in.councilgpt.com"'));
    expect(paths, contains('/m'));
  });

  test('every place a link may name opens the app', () {
    for (final pattern in AppRoutes.linkPatterns) {
      // The Drive hand-back only ever comes through the app's own scheme.
      if (pattern == AppRoutes.driveDone) continue;
      expect(opensApp(sample(pattern)), isTrue, reason: '$pattern has no pathPrefix');
    }
  });

  test('every prefix is a place in the app, and the Drive picker stays in the browser', () {
    for (final prefix in prefixes) {
      expect(AppRoutes.linkPatterns.any((p) => sample(p).startsWith(prefix)), isTrue, reason: '$prefix opens nothing in the app');
    }
    expect(opensApp('/m/drive-picker'), isFalse);
    expect(opensApp('/m/drive-picker/done'), isFalse);
  });
}
