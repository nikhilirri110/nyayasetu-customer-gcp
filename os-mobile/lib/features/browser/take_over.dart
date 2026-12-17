// Taking over Lisa's browser from the phone (spec section 10): the frame is a
// picture of the page, so a tap on it is mapped back to the page's own pixels
// and sent over the same socket messages the web's live view uses
// (`components/os/browser/live-view.tsx`, `browser/src/session.ts`):
// `take`, `return`, `down`/`up`/`move` with x and y, `wheel` with dx and dy,
// `keydown`/`keyup` with a key, `text` with text.

import 'dart:ui' show Offset, Size;

/// Where [local] (a point in a box of [box] size that shows the frame with
/// `BoxFit.contain`) falls on the page, in the page's pixels; null when it is
/// on the bars around the picture.
Offset? framePoint(Offset local, Size box, {required int frameWidth, required int frameHeight}) {
  if (frameWidth <= 0 || frameHeight <= 0 || box.width <= 0 || box.height <= 0) return null;
  final scale = (box.width / frameWidth) < (box.height / frameHeight) ? box.width / frameWidth : box.height / frameHeight;
  final shownW = frameWidth * scale;
  final shownH = frameHeight * scale;
  final left = (box.width - shownW) / 2;
  final top = (box.height - shownH) / 2;
  final x = (local.dx - left) / scale;
  final y = (local.dy - top) / scale;
  if (x < 0 || y < 0 || x > frameWidth || y > frameHeight) return null;
  return Offset(x.clamp(0, frameWidth - 1).toDouble(), y.clamp(0, frameHeight - 1).toDouble());
}

/// How far the page scrolls for a finger drag of [delta] on the picture: the
/// other way (dragging up scrolls down), in page pixels.
Offset scrollFor(Offset delta, Size box, {required int frameWidth, required int frameHeight}) {
  if (box.width <= 0 || box.height <= 0) return Offset.zero;
  final scale = (box.width / frameWidth) < (box.height / frameHeight) ? box.width / frameWidth : box.height / frameHeight;
  if (scale <= 0) return Offset.zero;
  return Offset(-delta.dx / scale, -delta.dy / scale);
}

/// The socket messages for one tap at [p]: the pointer moves there, presses and lets go.
List<Map<String, Object>> tapMessages(Offset p) {
  final at = {'x': _round(p.dx), 'y': _round(p.dy)};
  return [
    {'type': 'move', ...at},
    {'type': 'down', ...at, 'button': 'left'},
    {'type': 'up', ...at, 'button': 'left'},
  ];
}

/// The messages for pressing [key] (`Enter`, `Backspace`, `Tab`).
List<Map<String, Object>> keyMessages(String key) => [
  {'type': 'keydown', 'key': key},
  {'type': 'keyup', 'key': key},
];

/// The message for typing [text] where the page's cursor is.
Map<String, Object> textMessage(String text) => {'type': 'text', 'text': text.length > 5000 ? text.substring(0, 5000) : text};

/// The message for scrolling by [by] page pixels.
Map<String, Object> wheelMessage(Offset by) => {'type': 'wheel', 'dx': _round(by.dx), 'dy': _round(by.dy)};

num _round(double v) => (v * 10).round() / 10;
