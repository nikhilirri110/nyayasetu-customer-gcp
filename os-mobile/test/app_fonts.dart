import 'package:flutter/services.dart';

/// Tests draw with a placeholder font (every glyph one em wide) unless the real
/// ones are loaded, so widths, and with them overflow, only mean something once
/// the fonts the app ships are in.
Future<void> loadAppFonts() async {
  for (final (family, file) in const [
    ('Geist', 'assets/fonts/Geist-Variable.ttf'),
    ('GeistMono', 'assets/fonts/GeistMono-Variable.ttf'),
    ('Newsreader', 'assets/fonts/Newsreader-Variable.ttf'),
  ]) {
    final loader = FontLoader(family)..addFont(rootBundle.load(file));
    await loader.load();
  }
}
