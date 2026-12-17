import 'package:flutter/material.dart';

/// Design tokens, taken from the web app (`app/globals.css`, `:root` and `.dark`).
///
/// The web writes colours in OKLCH. These are the same colours converted once to
/// sRGB with `tool/oklch_to_hex.mjs`; the original OKLCH value is in a comment on
/// every constant so a change to the web tokens is easy to carry over.

/// Status and surface colours that Material's [ColorScheme] has no slot for.
@immutable
class StatusColors extends ThemeExtension<StatusColors> {
  const StatusColors({
    required this.ok,
    required this.okSoft,
    required this.run,
    required this.runSoft,
    required this.judgment,
    required this.judgmentSoft,
    required this.blocked,
    required this.blockedSoft,
    required this.lisaAccent,
    required this.paper,
    required this.border,
    required this.muted,
    required this.mutedFg,
  });

  /// Done, approved, healthy.
  final Color ok;
  final Color okSoft;

  /// Lisa is working.
  final Color run;
  final Color runSoft;

  /// Waiting on a lawyer's judgment or approval.
  final Color judgment;
  final Color judgmentSoft;

  /// Stuck, failed or rejected.
  final Color blocked;
  final Color blockedSoft;

  /// The brass diamond in Lisa's mark.
  final Color lisaAccent;

  /// Warm paper surface, a touch deeper than the page background.
  final Color paper;
  final Color border;
  final Color muted;
  final Color mutedFg;

  static StatusColors of(BuildContext context) =>
      Theme.of(context).extension<StatusColors>()!;

  @override
  StatusColors copyWith({
    Color? ok,
    Color? okSoft,
    Color? run,
    Color? runSoft,
    Color? judgment,
    Color? judgmentSoft,
    Color? blocked,
    Color? blockedSoft,
    Color? lisaAccent,
    Color? paper,
    Color? border,
    Color? muted,
    Color? mutedFg,
  }) {
    return StatusColors(
      ok: ok ?? this.ok,
      okSoft: okSoft ?? this.okSoft,
      run: run ?? this.run,
      runSoft: runSoft ?? this.runSoft,
      judgment: judgment ?? this.judgment,
      judgmentSoft: judgmentSoft ?? this.judgmentSoft,
      blocked: blocked ?? this.blocked,
      blockedSoft: blockedSoft ?? this.blockedSoft,
      lisaAccent: lisaAccent ?? this.lisaAccent,
      paper: paper ?? this.paper,
      border: border ?? this.border,
      muted: muted ?? this.muted,
      mutedFg: mutedFg ?? this.mutedFg,
    );
  }

  @override
  StatusColors lerp(ThemeExtension<StatusColors>? other, double t) {
    if (other is! StatusColors) return this;
    Color mix(Color a, Color b) => Color.lerp(a, b, t)!;
    return StatusColors(
      ok: mix(ok, other.ok),
      okSoft: mix(okSoft, other.okSoft),
      run: mix(run, other.run),
      runSoft: mix(runSoft, other.runSoft),
      judgment: mix(judgment, other.judgment),
      judgmentSoft: mix(judgmentSoft, other.judgmentSoft),
      blocked: mix(blocked, other.blocked),
      blockedSoft: mix(blockedSoft, other.blockedSoft),
      lisaAccent: mix(lisaAccent, other.lisaAccent),
      paper: mix(paper, other.paper),
      border: mix(border, other.border),
      muted: mix(muted, other.muted),
      mutedFg: mix(mutedFg, other.mutedFg),
    );
  }
}

/// The two colour sets. Material slots are mapped from the web's shadcn names:
/// background -> surface, card -> surfaceContainerLowest, muted -> surfaceContainerHighest,
/// muted-foreground -> onSurfaceVariant, border -> outline and outlineVariant,
/// destructive -> error, lisa-accent -> tertiary.
abstract final class Tokens {
  static const lightScheme = ColorScheme(
    brightness: Brightness.light,
    primary: Color(0xFF185B37), // --primary oklch(0.42 0.09 155)
    onPrimary: Color(0xFFFFFFFF), // --primary-foreground #ffffff
    secondary: Color(0xFFF4F3F1), // --secondary oklch(0.965 0.003 95)
    onSecondary: Color(0xFF181715), // --secondary-foreground oklch(0.205 0.005 95)
    tertiary: Color(0xFFC8800D), // --lisa-accent oklch(0.66 0.14 70)
    onTertiary: Color(0xFFFFFFFF),
    error: Color(0xFFC92F33), // --destructive oklch(0.55 0.19 25)
    onError: Color(0xFFFFFFFF),
    surface: Color(0xFFFBFAF7), // --background oklch(0.985 0.004 85)
    onSurface: Color(0xFF1A1815), // --foreground oklch(0.21 0.006 85)
    // --muted-foreground is oklch(0.552 0.005 95) (#73726F) on the web; a step darker here so muted
    // text keeps WCAG AA (4.5:1) on the muted, paper and tab-bar fills too, not only on the page.
    onSurfaceVariant: Color(0xFF6B6A67),
    surfaceContainerLowest: Color(0xFFFFFFFF), // --card #ffffff
    surfaceContainerHighest: Color(0xFFF4F3F1), // --muted oklch(0.965 0.003 95)
    outline: Color(0xFFE6E5E2), // --border oklch(0.922 0.004 95)
    outlineVariant: Color(0xFFE6E5E2), // --input oklch(0.922 0.004 95)
  );

  static const darkScheme = ColorScheme(
    brightness: Brightness.dark,
    primary: Color(0xFF50986B), // --primary oklch(0.62 0.10 155)
    onPrimary: Color(0xFF061009), // --primary-foreground oklch(0.16 0.02 155)
    secondary: Color(0xFF252422), // --secondary oklch(0.26 0.004 95)
    onSecondary: Color(0xFFE8E8E6), // --secondary-foreground oklch(0.93 0.003 95)
    tertiary: Color(0xFFEBB353), // --lisa-accent oklch(0.80 0.13 78)
    onTertiary: Color(0xFF131311),
    error: Color(0xFFE24947), // --destructive oklch(0.62 0.19 25)
    onError: Color(0xFF131311),
    surface: Color(0xFF131311), // --background oklch(0.185 0.004 95)
    onSurface: Color(0xFFE8E8E6), // --foreground oklch(0.93 0.003 95)
    onSurfaceVariant: Color(0xFF999895), // --muted-foreground oklch(0.68 0.004 95)
    surfaceContainerLowest: Color(0xFF1C1C1A), // --card oklch(0.225 0.004 95)
    surfaceContainerHighest: Color(0xFF252422), // --muted oklch(0.26 0.004 95)
    outline: Color(0x14FFFFFF), // --border oklch(1 0 0 / 8%)
    outlineVariant: Color(0x1AFFFFFF), // --input oklch(1 0 0 / 10%)
  );

  static const lightStatus = StatusColors(
    ok: Color(0xFF296944), // --ok oklch(0.47 0.09 155)
    okSoft: Color(0xFFE0F5E6), // --ok-soft oklch(0.95 0.03 155)
    run: Color(0xFF296898), // --run oklch(0.50 0.10 245)
    runSoft: Color(0xFFE1F1FF), // --run-soft oklch(0.95 0.025 245)
    // --judgment is oklch(0.58 0.13 65) (#AE6700) on the web; darker here so judgment text keeps
    // AA on its own tint (it was 3.9:1 on --judgment-soft).
    judgment: Color(0xFF9C5D00),
    judgmentSoft: Color(0xFFFFF0D4), // --judgment-soft oklch(0.96 0.04 80)
    blocked: Color(0xFFB6322B), // --blocked oklch(0.52 0.17 28)
    blockedSoft: Color(0xFFFFECE9), // --blocked-soft oklch(0.96 0.025 28)
    lisaAccent: Color(0xFFC8800D), // --lisa-accent oklch(0.66 0.14 70)
    paper: Color(0xFFF9F6F2), // --paper oklch(0.975 0.006 85)
    border: Color(0xFFE6E5E2), // --border oklch(0.922 0.004 95)
    muted: Color(0xFFF4F3F1), // --muted oklch(0.965 0.003 95)
    mutedFg: Color(0xFF6B6A67), // --muted-foreground, darkened for AA (see lightScheme)
  );

  static const darkStatus = StatusColors(
    ok: Color(0xFF61B380), // --ok oklch(0.70 0.11 155)
    okSoft: Color(0xFF1D3425), // --ok-soft oklch(0.30 0.04 155)
    run: Color(0xFF6DABDF), // --run oklch(0.72 0.10 245)
    runSoft: Color(0xFF1C3041), // --run-soft oklch(0.30 0.04 245)
    judgment: Color(0xFFE4AC59), // --judgment oklch(0.78 0.12 75)
    judgmentSoft: Color(0xFF422F13), // --judgment-soft oklch(0.32 0.05 75)
    blocked: Color(0xFFED7668), // --blocked oklch(0.70 0.15 28)
    blockedSoft: Color(0xFF492924), // --blocked-soft oklch(0.32 0.05 28)
    lisaAccent: Color(0xFFEBB353), // --lisa-accent oklch(0.80 0.13 78)
    paper: Color(0xFF191816), // --paper oklch(0.21 0.004 95)
    border: Color(0x14FFFFFF), // --border oklch(1 0 0 / 8%)
    muted: Color(0xFF252422), // --muted oklch(0.26 0.004 95)
    mutedFg: Color(0xFF999895), // --muted-foreground oklch(0.68 0.004 95)
  );
}
