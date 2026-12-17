// Citations in Lisa's markdown, numbered the way the web numbers them
// (`components/os/lisa-markdown.tsx`).

import 'package:flutter/foundation.dart';

import 'models/message.dart';

/// `[[E:<evidenceId>]]`. Ids are lowercase letters and digits only, as on the web.
final RegExp _evidenceToken = RegExp(r'\[\[E:([a-z0-9]+)\]\]');
final RegExp _issueToken = RegExp(r'\[I:([a-z0-9]+)\]');

// The long dash is built from its code point so it never appears in source.
final String _dash = String.fromCharCode(0x2014);
final RegExp _spacedDash = RegExp('\\s+$_dash\\s+');
final RegExp _tightDash = RegExp('(\\w)$_dash(\\w)');

/// One `[[E:id]]` mark in a piece of markdown.
@immutable
class CitationRef {
  const CitationRef({required this.id, required this.number, required this.start, required this.end});

  /// The evidence record's id.
  final String id;

  /// The chip number: 1 for the first evidence cited in the text, 2 for the next
  /// new one, and so on. Citing the same evidence again repeats its number.
  final int number;

  /// Where the whole `[[E:id]]` mark sits in the string that was parsed.
  final int start;
  final int end;
}

/// Every `[[E:id]]` mark in [markdown], in reading order. Numbers go by first
/// appearance and a repeated id keeps its first number, so
/// `[[E:a]] [[E:b]] [[E:a]]` reads 1, 2, 1.
///
/// Parse the same string you render (after [cleanLisaMarkdown]), so the offsets line up.
List<CitationRef> parseCitations(String markdown) {
  final numbers = <String, int>{};
  final out = <CitationRef>[];
  for (final m in _evidenceToken.allMatches(markdown)) {
    final id = m.group(1)!;
    final n = numbers.putIfAbsent(id, () => numbers.length + 1);
    out.add(CitationRef(id: id, number: n, start: m.start, end: m.end));
  }
  return out;
}

/// Evidence id to chip number, for the ids cited in [markdown].
Map<String, int> citationNumbers(String markdown) => {
  for (final c in parseCitations(markdown)) c.id: c.number,
};

/// House style: no long dashes in anything Lisa wrote (older output predates the
/// rule). Same replacements as the web's `dedash`.
String dedash(String s) => s
    .replaceAll(_spacedDash, ', ')
    .replaceAllMapped(_tightDash, (m) => '${m[1]}, ${m[2]}')
    .replaceAll(_dash, '-');

/// What the web does to Lisa's markdown before showing it: house-style dashes
/// and no bare `[I:id]` issue marks. `[[E:id]]` marks stay for [parseCitations].
String cleanLisaMarkdown(String content) => dedash(content).replaceAll(_issueToken, '');

/// A quoted passage a chat answer points at with `[P1]`.
@immutable
class PassageRef {
  const PassageRef({required this.key, required this.source, this.start = -1, this.end = -1, this.label = ''});

  /// `P1`, `P2`, ...
  final String key;

  /// The document the passage is in.
  final String source;

  /// Character offsets into the document's text; -1 when unplaced.
  final int start;
  final int end;
  final String label;
}

/// A chat message's `citations` as passages, like the web's Lisa tab: entries
/// with no key or no document are dropped, and the label falls back to the locator.
List<PassageRef> passagesOf(Message message) => [
  for (final c in message.citations)
    if (c.key.isNotEmpty && c.source.isNotEmpty)
      PassageRef(
        key: c.key,
        source: c.source,
        start: c.start ?? -1,
        end: c.end ?? -1,
        label: c.label.isNotEmpty ? c.label : c.locator,
      ),
];
