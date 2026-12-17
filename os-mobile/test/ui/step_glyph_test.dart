import 'dart:io';

import 'package:councilgpt_os/ui/step_glyph.dart';
import 'package:councilgpt_os/ui/tone.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

void main() {
  // Copied by hand from STEP_META in components/os/ui.tsx.
  const web = {
    'queued': ('Queued', Tone.muted),
    'running': ('Running', Tone.run),
    'waiting_approval': ('Waiting for your approval', Tone.judgment),
    'waiting_judgment': ('Needs your judgment', Tone.judgment),
    'completed': ('Complete', Tone.ok),
    'failed': ('Failed', Tone.blocked),
    'skipped': ('Removed', Tone.muted),
    'cancelled': ('Not run', Tone.muted),
    'blocked': ('Blocked by policy', Tone.blocked),
  };

  test('step_glyph_labels_match_web', () {
    expect(StepStatus.values.map((s) => s.wire).toSet(), web.keys.toSet());
    for (final entry in web.entries) {
      final status = StepStatus.fromWire(entry.key);
      expect(stepMeta[status]!.label, entry.value.$1, reason: entry.key);
      expect(stepMeta[status]!.tone, entry.value.$2, reason: entry.key);
    }
  });

  test('step_glyph_labels_match_web: STEP_META in the web source has not drifted', () {
    final source = File('../components/os/ui.tsx');
    if (!source.existsSync()) {
      markTestSkipped('web source not found next to os-mobile');
      return;
    }
    final text = source.readAsStringSync();
    final block = RegExp(
      r'export const STEP_META[^=]*=\s*\{(.*?)\n\};',
      dotAll: true,
    ).firstMatch(text)!.group(1)!;
    final found = {
      for (final m in RegExp(
        r"(\w+):\s*\{\s*label:\s*'([^']*)',\s*tone:\s*'(\w+)'",
      ).allMatches(block))
        m.group(1)!: (m.group(2)!, m.group(3)!),
    };
    expect(found.keys.toSet(), web.keys.toSet());
    for (final entry in found.entries) {
      expect(entry.value.$1, web[entry.key]!.$1, reason: entry.key);
      expect(entry.value.$2, web[entry.key]!.$2.name, reason: entry.key);
    }
  });

  test('unknown server values read as queued', () {
    expect(StepStatus.fromWire('something_new'), StepStatus.queued);
    expect(StepStatus.fromWire(null), StepStatus.queued);
  });

  testWidgets('every glyph announces its label to screen readers', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(
      themed(
        Column(
          mainAxisSize: MainAxisSize.min,
          children: [for (final s in StepStatus.values) StepGlyph(status: s)],
        ),
        disableAnimations: true,
      ),
    );
    for (final meta in stepMeta.values) {
      expect(find.bySemanticsLabel(meta.label), findsWidgets, reason: meta.label);
    }
    handle.dispose();
  });
}
