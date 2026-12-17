// Notes are stored as Markdown with attachments referenced as
// `attachment:<filename>` (spec section 7), so the web's editor and the
// phone's edit the same text. This turns that Markdown into the phone
// editor's document (a Parchment delta) and back.
//
// Supported: headings, bold, italic, strikethrough, inline code, links,
// bullet, numbered and check lists, quotes, code blocks, rules, and on a line
// of their own: images (`![alt](attachment:photo.jpg)`, shown inline) and
// other files (`[report.pdf](attachment:report.pdf)`).

import 'package:fleather/fleather.dart';

/// The scheme attachments are referenced with.
const attachmentScheme = 'attachment:';

/// Embed types the editor draws.
const imageEmbed = 'image';
const fileEmbed = 'file';
const ruleEmbed = 'hr';

// ---------------------------------------------------------------- decode

final _heading = RegExp(r'^(#{1,6})\s+(.*)$');
final _quote = RegExp(r'^>\s?(.*)$');
final _check = RegExp(r'^(\s*)[-*+]\s+\[( |x|X)\]\s*(.*)$');
final _bullet = RegExp(r'^(\s*)[-*+]\s+(.*)$');
final _number = RegExp(r'^(\s*)\d+[.)]\s+(.*)$');
final _image = RegExp(r'^\s*!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)\s*$');
final _fileLine = RegExp(r'^\s*\[([^\]]+)\]\(\s*<?(attachment:[^)\s>]+)>?\s*\)\s*$');
final _rule = RegExp(r'^\s*([-*_])(\s*\1){2,}\s*$');
final _fence = RegExp(r'^\s*```');

/// Characters a backslash can escape; held as private-use characters while
/// the inline styles are read, so `\*` stays a star.
const _escapable = r'\`*_{}[]()#+-.!~>|';
const _escBase = 0xE000;

String _hideEscapes(String s) => s.replaceAllMapped(RegExp(r'\\(.)'), (m) {
  final c = m[1]!;
  final i = _escapable.indexOf(c);
  return i < 0 ? m[0]! : String.fromCharCode(_escBase + i);
});

String _showEscapes(String s) => s.replaceAllMapped(RegExp('[-]'), (m) {
  final i = m[0]!.codeUnitAt(0) - _escBase;
  return i >= 0 && i < _escapable.length ? _escapable[i] : m[0]!;
});

/// Markdown to the editor's document delta (always ends with a line break).
Delta markdownToDelta(String markdown) {
  final delta = Delta();
  var inCode = false;
  for (final raw in markdown.replaceAll('\r\n', '\n').split('\n')) {
    if (_fence.hasMatch(raw)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      if (raw.isNotEmpty) delta.insert(raw);
      delta.insert('\n', {'block': 'code'});
      continue;
    }
    final line = _hideEscapes(raw);
    if (line.trim().isEmpty) continue;
    Match? m;
    if ((m = _image.firstMatch(line)) != null) {
      delta.insert(BlockEmbed(imageEmbed, data: {'source': _showEscapes(m![2]!), 'alt': _showEscapes(m[1]!)}).toJson());
      delta.insert('\n');
    } else if ((m = _fileLine.firstMatch(line)) != null) {
      delta.insert(BlockEmbed(fileEmbed, data: {'source': _showEscapes(m![2]!), 'name': _showEscapes(m[1]!)}).toJson());
      delta.insert('\n');
    } else if (_rule.hasMatch(line)) {
      delta.insert(BlockEmbed(ruleEmbed).toJson());
      delta.insert('\n');
    } else if ((m = _heading.firstMatch(line)) != null) {
      _inline(delta, m![2]!.trim(), const {});
      delta.insert('\n', {'heading': m[1]!.length});
    } else if ((m = _quote.firstMatch(line)) != null) {
      _inline(delta, m![1]!, const {});
      delta.insert('\n', {'block': 'quote'});
    } else if ((m = _check.firstMatch(line)) != null) {
      _inline(delta, m![3]!, const {});
      delta.insert('\n', {'block': 'cl', if (m[2] != ' ') 'checked': true, ..._indent(m[1]!)});
    } else if ((m = _bullet.firstMatch(line)) != null) {
      _inline(delta, m![2]!, const {});
      delta.insert('\n', {'block': 'ul', ..._indent(m[1]!)});
    } else if ((m = _number.firstMatch(line)) != null) {
      _inline(delta, m![2]!, const {});
      delta.insert('\n', {'block': 'ol', ..._indent(m[1]!)});
    } else {
      _inline(delta, line.trim(), const {});
      delta.insert('\n');
    }
  }
  if (delta.isEmpty) delta.insert('\n');
  return delta;
}

Map<String, Object> _indent(String spaces) {
  final level = spaces.replaceAll('\t', '  ').length ~/ 2;
  return level > 0 ? {'indent': level} : const {};
}

/// Inline styles, earliest first; at the same place bold wins over italic.
final _inlinePatterns = <(String, RegExp)>[
  ('c', RegExp(r'`([^`]+)`')),
  ('a', RegExp(r'\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*\)')),
  ('b', RegExp(r'\*\*(?=\S)(.+?)(?<=\S)\*\*')),
  ('b', RegExp(r'__(?=\S)(.+?)(?<=\S)__')),
  ('s', RegExp(r'~~(?=\S)(.+?)(?<=\S)~~')),
  ('i', RegExp(r'(?<![A-Za-z0-9_])_(?=\S)(.+?)(?<=\S)_(?![A-Za-z0-9_])')),
  ('i', RegExp(r'(?<!\*)\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?!\*)')),
];

void _inline(Delta delta, String text, Map<String, Object> attrs) {
  var rest = text;
  while (rest.isNotEmpty) {
    (String, Match)? best;
    for (final (key, re) in _inlinePatterns) {
      final m = re.firstMatch(rest);
      if (m != null && (best == null || m.start < best.$2.start)) best = (key, m);
    }
    if (best == null) {
      _put(delta, rest, attrs);
      return;
    }
    final (key, m) = best;
    if (m.start > 0) _put(delta, rest.substring(0, m.start), attrs);
    switch (key) {
      case 'c':
        _put(delta, m[1]!, {...attrs, 'c': true});
      case 'a':
        _inline(delta, m[1]!, {...attrs, 'a': _showEscapes(m[2]!)});
      default:
        _inline(delta, m[1]!, {...attrs, key: true});
    }
    rest = rest.substring(m.end);
  }
}

void _put(Delta delta, String text, Map<String, Object> attrs) {
  final shown = _showEscapes(text);
  if (shown.isEmpty) return;
  delta.insert(shown, attrs.isEmpty ? null : Map<String, dynamic>.from(attrs));
}

/// Markdown to an editor document.
ParchmentDocument noteDocument(String markdown) => ParchmentDocument.fromDelta(markdownToDelta(markdown));

// ---------------------------------------------------------------- encode

class _Seg {
  _Seg(this.text, this.attrs);

  final String text;
  final Map<String, dynamic> attrs;
}

class _Line {
  final segs = <_Seg>[];
  Map<String, dynamic>? embed;
  Map<String, dynamic> attrs = const {};
}

List<_Line> _lines(Delta delta) {
  final out = <_Line>[];
  var cur = _Line();
  for (final op in delta.toList()) {
    if (!op.isInsert) continue;
    final data = op.data;
    final attrs = Map<String, dynamic>.from(op.attributes ?? const {});
    if (data is Map) {
      cur.embed = Map<String, dynamic>.from(data);
      continue;
    }
    final text = '$data';
    final parts = text.split('\n');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].isNotEmpty) cur.segs.add(_Seg(parts[i], attrs));
      if (i < parts.length - 1) {
        cur.attrs = attrs;
        out.add(cur);
        cur = _Line();
      }
    }
  }
  if (cur.segs.isNotEmpty || cur.embed != null) out.add(cur);
  return out;
}

String _escapeText(String s) => s.replaceAllMapped(RegExp(r'[\\`*_\[\]~]'), (m) => '\\${m[0]}');

/// Escapes what would make a plain line read as a heading, quote or list.
String _escapeLineStart(String s) {
  final m = RegExp(r'^(\s*)(#|>|[-+*](?=\s)|\d+(?=[.)]\s))').firstMatch(s);
  if (m == null) return s;
  final lead = m[1]!;
  final mark = m[2]!;
  if (RegExp(r'^\d+$').hasMatch(mark)) return '$lead$mark\\${s.substring(m.end)}';
  return '$lead\\${s.substring(lead.length)}';
}

const _order = ['a', 'b', 'i', 's', 'c'];

String _open(String key, Map<String, dynamic> attrs) => switch (key) {
  'a' => '[',
  'b' => '**',
  'i' => '_',
  's' => '~~',
  _ => '`',
};

String _close(String key, String href) => switch (key) {
  'a' => ']($href)',
  'b' => '**',
  'i' => '_',
  's' => '~~',
  _ => '`',
};

String _inlineMarkdown(List<_Seg> segs) {
  final out = StringBuffer();
  final stack = <(String, String)>[]; // key, href for links
  var held = '';
  for (final seg in segs) {
    final want = <(String, String)>[
      for (final k in _order)
        if (k == 'a' ? seg.attrs['a'] is String : seg.attrs[k] == true) (k, k == 'a' ? '${seg.attrs['a']}' : ''),
    ];
    final lead = RegExp(r'^\s*').firstMatch(seg.text)![0]!;
    final core = seg.text.trim();
    if (core.isEmpty) {
      held += seg.text;
      continue;
    }
    final trail = seg.text.substring(lead.length + core.length);
    var keep = 0;
    while (keep < stack.length && want.contains(stack[keep])) {
      keep++;
    }
    while (stack.length > keep) {
      final (k, href) = stack.removeLast();
      out.write(_close(k, href));
    }
    out.write(held);
    out.write(lead);
    held = '';
    for (final w in want) {
      if (!stack.contains(w)) {
        stack.add(w);
        out.write(_open(w.$1, seg.attrs));
      }
    }
    out.write(stack.any((s) => s.$1 == 'c') ? core : _escapeText(core));
    held = trail;
  }
  while (stack.isNotEmpty) {
    final (k, href) = stack.removeLast();
    out.write(_close(k, href));
  }
  out.write(held);
  return out.toString();
}

/// The editor's delta to Markdown. Blocks are separated by a blank line;
/// lines of one list, quote or code block by a single line break.
String deltaToMarkdown(Delta delta) {
  final lines = _lines(delta);
  final chunks = <({String group, String text})>[];
  var olCount = 0;
  String? lastGroup;
  for (final l in lines) {
    final embed = l.embed;
    if (embed != null) {
      final type = embed[EmbeddableObject.kTypeKey];
      final source = '${embed['source'] ?? ''}';
      final text = switch (type) {
        imageEmbed => '![${_escapeText('${embed['alt'] ?? ''}')}]($source)',
        fileEmbed => '[${_escapeText('${embed['name'] ?? source.replaceFirst(attachmentScheme, '')}')}]($source)',
        ruleEmbed => '---',
        _ => '',
      };
      if (text.isNotEmpty) chunks.add((group: 'embed', text: text));
      lastGroup = 'embed';
      continue;
    }
    final block = l.attrs['block'];
    final indent = l.attrs['indent'] is int ? '  ' * (l.attrs['indent'] as int) : '';
    if (block != 'ol') olCount = 0;
    if (block == 'code') {
      chunks.add((group: 'code', text: l.segs.map((s) => s.text).join()));
      lastGroup = 'code';
      continue;
    }
    final body = _inlineMarkdown(l.segs);
    String? text;
    String group = 'p';
    final heading = l.attrs['heading'];
    if (heading is int && heading > 0) {
      text = '${'#' * heading} $body';
    } else if (block == 'quote') {
      text = '> $body';
      group = 'quote';
    } else if (block == 'ul') {
      text = '$indent- $body';
      group = 'ul';
    } else if (block == 'ol') {
      if (lastGroup != 'ol') olCount = 0;
      olCount++;
      text = '$indent$olCount. $body';
      group = 'ol';
    } else if (block == 'cl') {
      text = '$indent- [${l.attrs['checked'] == true ? 'x' : ' '}] $body';
      group = 'cl';
    } else if (body.trim().isNotEmpty) {
      text = _escapeLineStart(body);
    }
    lastGroup = group;
    if (text != null) chunks.add((group: group, text: text));
  }
  final out = StringBuffer();
  String? prev;
  for (final c in chunks) {
    if (prev != null) {
      final sameBlock = prev == c.group && c.group != 'p' && c.group != 'embed';
      if (prev == 'code' && c.group != 'code') out.write('\n```');
      out.write(sameBlock ? '\n' : '\n\n');
    }
    if (c.group == 'code' && prev != 'code') out.write('```\n');
    out.write(c.text);
    prev = c.group;
  }
  if (prev == 'code') out.write('\n```');
  return out.toString();
}

/// An editor document to Markdown.
String noteMarkdown(ParchmentDocument doc) => deltaToMarkdown(doc.toDelta());

// ---------------------------------------------------------------- attachments

/// A file name safe to put in a Markdown link: no spaces, brackets or
/// slashes (PocketBase cleans names the same way).
String safeAttachmentName(String name) {
  final dot = name.lastIndexOf('.');
  final base = dot > 0 ? name.substring(0, dot) : name;
  final ext = dot > 0 ? name.substring(dot + 1).toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '') : '';
  var clean = base.trim().replaceAll(RegExp(r'[^A-Za-z0-9._-]+'), '_').replaceAll(RegExp(r'_+'), '_').replaceAll(RegExp(r'^[_.]+|[_.]+$'), '');
  if (clean.isEmpty) clean = 'file';
  return ext.isEmpty ? clean : '$clean.$ext';
}

/// [name] made unique among [taken] (`photo.jpg`, `photo_2.jpg`, ...).
String uniqueAttachmentName(String name, Iterable<String> taken) {
  final used = {for (final t in taken) t.toLowerCase()};
  final safe = safeAttachmentName(name);
  if (!used.contains(safe.toLowerCase())) return safe;
  final dot = safe.lastIndexOf('.');
  final base = dot > 0 ? safe.substring(0, dot) : safe;
  final ext = dot > 0 ? safe.substring(dot) : '';
  for (var i = 2;; i++) {
    final next = '${base}_$i$ext';
    if (!used.contains(next.toLowerCase())) return next;
  }
}

/// Every attachment file name the Markdown references, in order, once each.
List<String> attachmentRefs(String markdown) {
  final seen = <String>{};
  return [
    for (final m in RegExp(r'\]\(\s*<?attachment:([^)\s>]+)>?\s*\)').allMatches(markdown))
      if (seen.add(m[1]!)) m[1]!,
  ];
}

/// The stored file on a note that [name] (from `attachment:<name>`) means.
/// PocketBase keeps a file as `<name>_<random>.<ext>`, so an exact match is
/// tried first, then the stored name with its random suffix taken off.
String? resolveAttachment(String name, List<String> stored) {
  if (stored.contains(name)) return name;
  final lower = name.toLowerCase();
  for (final s in stored) {
    if (s.toLowerCase() == lower) return s;
  }
  String strip(String s) {
    final dot = s.lastIndexOf('.');
    final base = dot > 0 ? s.substring(0, dot) : s;
    final ext = dot > 0 ? s.substring(dot) : '';
    return '${base.replaceFirst(RegExp(r'_[A-Za-z0-9]{10}$'), '')}$ext'.toLowerCase();
  }
  final want = safeAttachmentName(name).toLowerCase();
  for (final s in stored) {
    if (strip(s) == want) return s;
  }
  return null;
}

/// Image file names by extension.
bool isImageName(String name) => RegExp(r'\.(jpe?g|png|gif|webp|heic|heif)$', caseSensitive: false).hasMatch(name);
