import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/listening/speaker_palette.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('palette', () {
    test('A to H take slots 0 to 7 and a ninth label wraps', () {
      expect([for (final l in 'ABCDEFGH'.split('')) speakerPaletteIndex(l)], [0, 1, 2, 3, 4, 5, 6, 7]);
      expect(speakerPaletteIndex('I'), 0);
      expect(speakerPaletteIndex('J'), 1);
      expect(speakerPaletteIndex('Z'), 25 % 8);
    });

    test('the same voice written another way gets the same colour', () {
      expect(speakerPaletteIndex('b'), 1);
      expect(speakerPaletteIndex('Speaker C'), 2);
      expect(speakerPaletteIndex(' D '), 3);
      expect(speakerPaletteIndex('S2'), 2);
      expect(speakerPaletteIndex(''), 0);
      // Anything else still gets a stable slot.
      expect(speakerPaletteIndex('narrator'), speakerPaletteIndex('narrator'));
      expect(speakerPaletteIndex('narrator'), inInclusiveRange(0, 7));
    });

    test('the exact values from the contract, light and dark', () {
      expect(speakerColors('A', Brightness.light), const SpeakerColors(Color(0xFFE3F0E8), Color(0xFF1B5E3B)));
      expect(speakerColors('A', Brightness.dark), const SpeakerColors(Color(0xFF1E3A2B), Color(0xFF8FD0A9)));
      expect(speakerColors('C', Brightness.light), const SpeakerColors(Color(0xFFF7EBDD), Color(0xFF8A4B12)));
      expect(speakerColors('F', Brightness.dark), const SpeakerColors(Color(0xFF3E2226), Color(0xFFEDA3AC)));
      expect(speakerColors('H', Brightness.light), const SpeakerColors(Color(0xFFECE8E2), Color(0xFF5B4E3E)));
      expect(speakerColors('H', Brightness.dark), const SpeakerColors(Color(0xFF312C26), Color(0xFFCBBFAE)));
      expect(speakerPaletteLight.toSet().length, 8, reason: 'eight different colours');
      expect(speakerPaletteDark.toSet().length, 8);
    });
  });

  group('badge text', () {
    test('a sure name with its role: "Hemanth" / "Advocate"', () {
      const s = ConversationSpeaker(label: 'A', role: SpeakerRole.advocate, name: 'Hemanth', nameConfidence: 0.9);
      expect(speakerBadgeText('A', speaker: s), const SpeakerBadgeText('Hemanth', 'Advocate'));
    });

    test('an unsure name is not shown: "Speaker A" / role', () {
      const s = ConversationSpeaker(label: 'A', role: SpeakerRole.client, name: 'Devi', nameConfidence: 0.79);
      expect(speakerBadgeText('A', speaker: s), const SpeakerBadgeText('Speaker A', 'Client'));
    });

    test('a name the lawyer typed always shows', () {
      const s = ConversationSpeaker(label: 'B', role: SpeakerRole.client, name: 'Devi Supriya', edited: true);
      expect(speakerBadgeText('B', speaker: s), const SpeakerBadgeText('Devi Supriya', 'Client'));
    });

    test('no role known: only the first line', () {
      expect(speakerBadgeText('C'), const SpeakerBadgeText('Speaker C', ''));
      expect(speakerBadgeText(''), const SpeakerBadgeText('Speaker ?', ''));
    });

    test('a role changed on screen wins over the stored one', () {
      const s = ConversationSpeaker(label: 'A', role: SpeakerRole.advocate);
      expect(speakerBadgeText('A', speaker: s, role: SpeakerRole.other).role, 'Other');
    });

    test('live: just "Speaker A", even when a role or name is stored', () {
      const s = ConversationSpeaker(label: 'A', role: SpeakerRole.advocate, name: 'Hemanth', nameConfidence: 1);
      expect(speakerBadgeText('A', speaker: s, live: true), const SpeakerBadgeText('Speaker A', ''));
    });

    test('the record reads name_confidence and edited', () {
      final c = ConversationSpeaker.fromFields(const Fields({'label': 'A', 'role': 'advocate', 'name': 'Hemanth', 'name_confidence': 0.85, 'edited': true}));
      expect(c.nameConfidence, 0.85);
      expect(c.edited, isTrue);
      expect(c.nameShown, isTrue);
    });
  });
}
