import 'package:flutter/material.dart';

import '../../data/models.dart';

/// One speaker's badge colours: a tinted background and a strong colour for
/// the text and the dot.
@immutable
class SpeakerColors {
  const SpeakerColors(this.background, this.foreground);

  final Color background;
  final Color foreground;

  @override
  bool operator ==(Object other) => other is SpeakerColors && other.background == background && other.foreground == foreground;

  @override
  int get hashCode => Object.hash(background, foreground);
}

/// The shared speaker palette (the same eight colours on the web): index 0 is
/// Speaker A, 1 is B, and so on to H; a ninth voice starts again at 0.
const speakerPaletteLight = <SpeakerColors>[
  SpeakerColors(Color(0xFFE3F0E8), Color(0xFF1B5E3B)),
  SpeakerColors(Color(0xFFE6EEF9), Color(0xFF1F4E8C)),
  SpeakerColors(Color(0xFFF7EBDD), Color(0xFF8A4B12)),
  SpeakerColors(Color(0xFFF1E6F5), Color(0xFF6B2E84)),
  SpeakerColors(Color(0xFFE2F2F3), Color(0xFF1D6168)),
  SpeakerColors(Color(0xFFF8E4E6), Color(0xFF932F3B)),
  SpeakerColors(Color(0xFFEEF0DC), Color(0xFF5A6316)),
  SpeakerColors(Color(0xFFECE8E2), Color(0xFF5B4E3E)),
];

const speakerPaletteDark = <SpeakerColors>[
  SpeakerColors(Color(0xFF1E3A2B), Color(0xFF8FD0A9)),
  SpeakerColors(Color(0xFF1E2D44), Color(0xFF9CBDEB)),
  SpeakerColors(Color(0xFF3E2C1A), Color(0xFFE9B57E)),
  SpeakerColors(Color(0xFF35233D), Color(0xFFD1A6E3)),
  SpeakerColors(Color(0xFF1B3537), Color(0xFF87CED4)),
  SpeakerColors(Color(0xFF3E2226), Color(0xFFEDA3AC)),
  SpeakerColors(Color(0xFF2F331B), Color(0xFFC4CF7E)),
  SpeakerColors(Color(0xFF312C26), Color(0xFFCBBFAE)),
];

/// The palette slot for a diarization label: `A` is 0 ... `H` is 7, `I` wraps
/// to 0. Labels the server may write differently (`a`, `Speaker B`, `S2`, `3`)
/// land on the same slot their letter or number would; anything else gets a
/// stable slot from its characters.
int speakerPaletteIndex(String label) {
  final n = speakerPaletteLight.length;
  var t = label.trim().toUpperCase();
  if (t.startsWith('SPEAKER')) t = t.substring(7).trim();
  if (t.isEmpty) return 0;
  final letter = RegExp(r'^[A-Z]$');
  if (letter.hasMatch(t)) return (t.codeUnitAt(0) - 0x41) % n;
  final number = RegExp(r'^[A-Z]?(\d+)$').firstMatch(t);
  if (number != null) return (int.parse(number.group(1)!) % 1000) % n;
  var h = 0;
  for (final c in t.codeUnits) {
    h = (h * 31 + c) & 0x7fffffff;
  }
  return h % n;
}

/// [label]'s colours for the light or dark theme.
SpeakerColors speakerColors(String label, Brightness brightness) =>
    (brightness == Brightness.dark ? speakerPaletteDark : speakerPaletteLight)[speakerPaletteIndex(label)];

/// [speakerColors] for the theme in [context].
SpeakerColors speakerColorsOf(BuildContext context, String label) => speakerColors(label, Theme.of(context).brightness);

/// "Speaker A" (or "Speaker ?" with no label).
String speakerFallbackName(String label) => 'Speaker ${label.trim().isEmpty ? '?' : label.trim()}';

/// What a speaker's badge says: line 1 the person's name when Lisa is sure of
/// it (or the lawyer typed it), else "Speaker A"; line 2 the role when known.
@immutable
class SpeakerBadgeText {
  const SpeakerBadgeText(this.title, this.role);

  final String title;

  /// "Advocate", "Client", "Other"; empty when not known (always while live).
  final String role;

  /// For screen readers: "Hemanth, Advocate".
  String get spoken => role.isEmpty ? title : '$title, $role';

  @override
  bool operator ==(Object other) => other is SpeakerBadgeText && other.title == title && other.role == role;

  @override
  int get hashCode => Object.hash(title, role);

  @override
  String toString() => 'SpeakerBadgeText($title / $role)';
}

/// The badge text for [label]: [speaker] is its entry in `speakers[]` (null
/// when Lisa has not written one), [role] the role to show (the speaker's,
/// the lawyer's change, or the segment's). [live]: before Lisa has read the
/// conversation roles are not known, so only "Speaker A" shows.
SpeakerBadgeText speakerBadgeText(String label, {ConversationSpeaker? speaker, SpeakerRole? role, bool live = false}) {
  if (live) return SpeakerBadgeText(speakerFallbackName(label), '');
  final r = role ?? speaker?.role ?? SpeakerRole.unknown;
  final name = speaker != null && speaker.nameShown ? speaker.name.trim() : '';
  return SpeakerBadgeText(name.isNotEmpty ? name : speakerFallbackName(label), r.label);
}
