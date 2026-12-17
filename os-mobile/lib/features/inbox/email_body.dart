import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:html/dom.dart' as dom;
import 'package:html/parser.dart' as html_parser;

import '../../app/platform_only_screen.dart' show webLauncherProvider;
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/site.dart';
import '../../ui/external_link.dart';
import '../../app/theme/spacing.dart';

// An email's text is untrusted: it is never run, and nothing in it reaches
// the network until the lawyer asks. The server stores mail as plain text
// today; when a body arrives as HTML it is read into plain paragraphs, links
// and images here (no web view, so no scripts, styles, forms or frames), and
// images from the web stay hidden until "Show images" (they can tell the
// sender the email was opened).

/// A run of text inside a paragraph.
@immutable
class EmailRun {
  const EmailRun(this.text, {this.bold = false, this.italic = false, this.href});

  final String text;
  final bool bold;
  final bool italic;

  /// Where the run links to, when it is a link.
  final String? href;
}

sealed class EmailBlock {
  const EmailBlock();
}

/// A paragraph (or list item, heading or quoted line).
class EmailParagraph extends EmailBlock {
  const EmailParagraph(this.runs, {this.heading = false, this.bullet = false, this.quoted = false});

  final List<EmailRun> runs;
  final bool heading;
  final bool bullet;
  final bool quoted;

  String get text => runs.map((r) => r.text).join();
}

/// An image in the email.
class EmailImage extends EmailBlock {
  const EmailImage(this.src, {this.alt = ''});

  final String src;
  final String alt;

  /// Fetched from the web (and so able to report that the email was opened).
  bool get remote {
    final s = src.trim().toLowerCase();
    return s.startsWith('http://') || s.startsWith('https://') || s.startsWith('//');
  }

  /// Carried inside the email itself, so showing it costs nothing.
  bool get inline => src.trim().toLowerCase().startsWith('data:image/');

  /// The address to load, with `//` made secure.
  Uri? get uri {
    final s = src.trim();
    return Uri.tryParse(s.startsWith('//') ? 'https:$s' : s);
  }
}

/// A body as the app shows it.
@immutable
class EmailContent {
  const EmailContent(this.blocks, {required this.html});

  final List<EmailBlock> blocks;

  /// It arrived as HTML.
  final bool html;

  /// The words alone, on one line: what a list row shows of the email.
  String get preview => blocks.whereType<EmailParagraph>().map((p) => p.text).join(' ').replaceAll(RegExp(r'\s+'), ' ').trim();

  int get remoteImages => blocks.whereType<EmailImage>().where((i) => i.remote).length;

  /// A real tag: the name follows `<` at once (`< p >` is text, as browsers
  /// read it) and ends at a space, `/` or `>` (so `<li.wong@x.com>` and
  /// `<p.smith@firm.com>` in a plain-text reply header are not tags), or the
  /// text has a doctype, an `<html` or a closing tag.
  static final _looksHtml = RegExp(
    r'<(html|body|head|div|p|br|table|img|a|span|font|strong|em|ul|ol|li|h[1-6]|blockquote|style|script)(?=[\s/>])'
    r'|<!doctype|<html[\s>]'
    r'|</(html|body|div|p|table|span|a|li|ul|ol|h[1-6]|blockquote|strong|em|font)\s*>',
    caseSensitive: false,
  );

  /// Reads [raw]: HTML when it looks like markup, otherwise plain text kept as written.
  factory EmailContent.parse(String raw) {
    if (!_looksHtml.hasMatch(raw)) {
      return EmailContent([if (raw.trim().isNotEmpty) EmailParagraph([EmailRun(raw.trim())])], html: false);
    }
    return EmailContent(_HtmlReader().read(raw), html: true);
  }
}

/// Elements whose content is never shown: code, styling, embedded documents and forms.
const _dropped = {
  'script', 'style', 'head', 'title', 'meta', 'link', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'form', 'input', 'button', 'select', 'textarea', 'svg', 'math', 'noscript', 'template', 'video', 'audio', 'canvas', 'base',
};

const _blocks = {
  'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'center', 'table', 'tbody', 'thead', 'tfoot',
  'tr', 'ul', 'ol', 'dl', 'dt', 'dd', 'pre', 'address', 'figure', 'figcaption', 'hr', 'html', 'body',
};

class _HtmlReader {
  final _out = <EmailBlock>[];
  var _runs = <EmailRun>[];
  var _heading = false;
  var _bullet = false;
  var _quote = 0;

  List<EmailBlock> read(String raw) {
    final doc = html_parser.parse(raw);
    final root = doc.body ?? doc.documentElement;
    if (root != null) _walk(root, bold: false, italic: false, href: null, pre: false);
    _flush();
    return _out;
  }

  void _flush() {
    // Join runs, tidy spaces around line breaks, drop empty paragraphs.
    final runs = <EmailRun>[];
    for (final r in _runs) {
      if (r.text.isEmpty) continue;
      runs.add(r);
    }
    if (runs.isNotEmpty) {
      final first = runs.first;
      runs[0] = EmailRun(first.text.replaceFirst(RegExp(r'^[ \t]+'), ''), bold: first.bold, italic: first.italic, href: first.href);
      final last = runs.last;
      runs[runs.length - 1] = EmailRun(last.text.replaceFirst(RegExp(r'\s+$'), ''), bold: last.bold, italic: last.italic, href: last.href);
    }
    final p = EmailParagraph(runs, heading: _heading, bullet: _bullet, quoted: _quote > 0);
    if (p.text.trim().isNotEmpty) _out.add(p);
    _runs = <EmailRun>[];
    _heading = false;
    _bullet = false;
  }

  void _walk(dom.Node node, {required bool bold, required bool italic, required String? href, required bool pre}) {
    for (final child in node.nodes) {
      if (child is dom.Text) {
        var t = child.text;
        if (!pre) t = t.replaceAll(RegExp(r'\s+'), ' ');
        if (t.isEmpty) continue;
        // No run of spaces across element edges.
        if (!pre && t.startsWith(' ') && (_runs.isEmpty || _runs.last.text.endsWith(' ') || _runs.last.text.endsWith('\n'))) t = t.substring(1);
        if (t.isNotEmpty) _runs.add(EmailRun(t, bold: bold, italic: italic, href: href));
        continue;
      }
      if (child is! dom.Element) continue;
      final tag = child.localName?.toLowerCase() ?? '';
      if (_dropped.contains(tag)) continue;
      switch (tag) {
        case 'br':
          _runs.add(EmailRun('\n', bold: bold, italic: italic, href: href));
        case 'img':
          final src = child.attributes['src'] ?? '';
          if (src.trim().isEmpty) continue;
          _flush();
          _out.add(EmailImage(src, alt: (child.attributes['alt'] ?? '').trim()));
        case 'a':
          final link = (child.attributes['href'] ?? '').trim();
          _walk(child, bold: bold, italic: italic, href: link.isEmpty ? href : link, pre: pre);
        case 'b' || 'strong':
          _walk(child, bold: true, italic: italic, href: href, pre: pre);
        case 'i' || 'em':
          _walk(child, bold: bold, italic: true, href: href, pre: pre);
        case 'h1' || 'h2' || 'h3' || 'h4' || 'h5' || 'h6':
          _flush();
          _walk(child, bold: true, italic: italic, href: href, pre: pre);
          _heading = true;
          _flush();
        case 'li':
          _flush();
          _walk(child, bold: bold, italic: italic, href: href, pre: pre);
          _bullet = true;
          _flush();
        case 'blockquote':
          _flush();
          _quote++;
          _walk(child, bold: bold, italic: italic, href: href, pre: pre);
          _flush();
          _quote--;
        case 'td' || 'th':
          if (_runs.isNotEmpty && !_runs.last.text.endsWith(' ')) _runs.add(const EmailRun(' '));
          _walk(child, bold: bold || tag == 'th', italic: italic, href: href, pre: pre);
        default:
          final block = _blocks.contains(tag);
          if (block) _flush();
          _walk(child, bold: bold, italic: italic, href: href, pre: pre || tag == 'pre');
          if (block) _flush();
      }
    }
  }
}

/// Shows an email body: plain text as written, HTML as safe paragraphs with
/// images from the web hidden until the lawyer taps "Show images".
class EmailBody extends ConsumerStatefulWidget {
  const EmailBody({super.key, required this.content});

  final String content;

  @override
  ConsumerState<EmailBody> createState() => _EmailBodyState();
}

class _EmailBodyState extends ConsumerState<EmailBody> {
  late EmailContent _parsed = EmailContent.parse(widget.content);
  var _showImages = false;
  final _recognizers = <TapGestureRecognizer>[];

  @override
  void didUpdateWidget(EmailBody old) {
    super.didUpdateWidget(old);
    if (old.content != widget.content) {
      _parsed = EmailContent.parse(widget.content);
      _showImages = false;
    }
  }

  @override
  void dispose() {
    _disposeRecognizers();
    super.dispose();
  }

  void _disposeRecognizers() {
    for (final r in _recognizers) {
      r.dispose();
    }
    _recognizers.clear();
  }

  void _open(String href) {
    final launch = ref.read(webLauncherProvider);
    openExternalLink(context, href, siteBase: ref.read(siteProvider).baseUrl, launch: launch);
  }

  @override
  Widget build(BuildContext context) {
    _disposeRecognizers();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final base = text.body.copyWith(fontSize: 15, height: 1.5);
    final blocks = _parsed.blocks;
    if (blocks.isEmpty) return Text('No text.', style: base.copyWith(color: status.mutedFg));

    final hidden = _parsed.remoteImages;
    final children = <Widget>[];
    if (hidden > 0 && !_showImages) {
      children.add(_ImagesHiddenNote(count: hidden, onShow: () => setState(() => _showImages = true)));
      children.add(const SizedBox(height: Space.stack));
    }
    for (final b in blocks) {
      switch (b) {
        case EmailParagraph():
          final spans = <InlineSpan>[];
          for (final r in b.runs) {
            TapGestureRecognizer? tap;
            final href = r.href;
            if (href != null && href.isNotEmpty) {
              tap = TapGestureRecognizer()..onTap = () => _open(href);
              _recognizers.add(tap);
            }
            spans.add(TextSpan(
              text: r.text,
              recognizer: tap,
              style: TextStyle(
                fontWeight: r.bold || b.heading ? FontWeight.w600 : null,
                fontVariations: r.bold || b.heading ? const [FontVariation('wght', 600)] : null,
                fontStyle: r.italic ? FontStyle.italic : null,
                color: tap != null ? scheme.primary : null,
                decoration: tap != null ? TextDecoration.underline : null,
              ),
            ));
          }
          Widget para = Text.rich(TextSpan(children: spans), style: b.heading ? base.copyWith(fontSize: 17) : base);
          if (b.bullet) {
            para = Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [Text('•  ', style: base), Expanded(child: para)],
            );
          }
          if (b.quoted) {
            para = Container(
              padding: const EdgeInsets.only(left: 10),
              decoration: BoxDecoration(border: Border(left: BorderSide(color: status.border, width: 3))),
              child: DefaultTextStyle.merge(style: TextStyle(color: status.mutedFg), child: para),
            );
          }
          children.add(Padding(padding: const EdgeInsets.only(bottom: 8), child: para));
        case EmailImage():
          children.add(Padding(padding: const EdgeInsets.only(bottom: 8), child: _image(b, status)));
      }
    }
    return SelectionArea(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children));
  }

  Widget _image(EmailImage img, StatusColors status) {
    if (img.inline) {
      final bytes = _decodeData(img.src);
      if (bytes == null) return _ImagePlaceholder(label: img.alt.isEmpty ? 'Image could not be shown' : img.alt);
      return Align(
        alignment: Alignment.centerLeft,
        child: Image.memory(bytes, semanticLabel: img.alt.isEmpty ? null : img.alt, errorBuilder: (_, _, _) => _ImagePlaceholder(label: img.alt.isEmpty ? 'Image could not be shown' : img.alt)),
      );
    }
    if (!img.remote) {
      // Attached inside the email (`cid:`) or an address the app does not fetch.
      return _ImagePlaceholder(label: img.alt.isEmpty ? 'Embedded image' : img.alt);
    }
    final uri = img.uri;
    if (!_showImages || uri == null) {
      return _ImagePlaceholder(label: img.alt.isNotEmpty ? img.alt : 'Image from ${uri?.host ?? 'the web'}', hidden: true);
    }
    return Align(
      alignment: Alignment.centerLeft,
      child: Image.network(
        uri.toString(),
        semanticLabel: img.alt.isEmpty ? null : img.alt,
        errorBuilder: (_, _, _) => _ImagePlaceholder(label: img.alt.isEmpty ? 'Image did not load' : img.alt),
      ),
    );
  }

  static Uint8List? _decodeData(String src) {
    try {
      return UriData.parse(src.trim()).contentAsBytes();
    } catch (_) {
      try {
        final comma = src.indexOf(',');
        return comma < 0 ? null : base64Decode(src.substring(comma + 1).trim());
      } catch (_) {
        return null;
      }
    }
  }
}

class _ImagesHiddenNote extends StatelessWidget {
  const _ImagesHiddenNote({required this.count, required this.onShow});

  final int count;
  final VoidCallback onShow;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
      decoration: BoxDecoration(color: status.muted, borderRadius: BorderRadius.circular(10)),
      child: Row(
        children: [
          Icon(Icons.image_not_supported_outlined, size: 18, color: status.mutedFg),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              '${count == 1 ? 'An image' : '$count images'} from the web ${count == 1 ? 'is' : 'are'} hidden. Loading them can tell the sender you opened this email.',
              style: text.meta.copyWith(fontSize: 13),
            ),
          ),
          TextButton(onPressed: onShow, child: const Text('Show images')),
        ],
      ),
    );
  }
}

class _ImagePlaceholder extends StatelessWidget {
  const _ImagePlaceholder({required this.label, this.hidden = false});

  final String label;
  final bool hidden;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(border: Border.all(color: status.border), borderRadius: BorderRadius.circular(8)),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(hidden ? Icons.hide_image_outlined : Icons.image_outlined, size: 16, color: status.mutedFg),
            const SizedBox(width: 6),
            Flexible(child: Text(label, style: text.meta.copyWith(fontSize: 12.5), maxLines: 1, overflow: TextOverflow.ellipsis)),
          ],
        ),
      ),
    );
  }
}
