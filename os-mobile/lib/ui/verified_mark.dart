import 'package:flutter/material.dart';

import 'pill.dart';
import 'tone.dart';

/// The product's signature trust mark: a quote checked word for word against the
/// source document by code, not by a model.
///
/// Mirrors the web's `VerifiedMark`. [match] is the stored match kind
/// (`exact`, `normalized`, or anything else for a near match; `unverified` for none).
class VerifiedMark extends StatelessWidget {
  const VerifiedMark({super.key, this.match, this.verified = false, this.compact = false});

  final String? match;
  final bool verified;

  /// Short form ("Verified") for dense rows.
  final bool compact;

  @override
  Widget build(BuildContext context) {
    if (!verified || match == 'unverified') {
      return Pill(
        label: compact ? 'Unverified' : 'Not found in source, excluded',
        tone: Tone.blocked,
        icon: Icons.gpp_maybe_outlined,
      );
    }
    final kind = switch (match) {
      'exact' => 'Verbatim',
      'normalized' => 'Verbatim (typographic)',
      _ => 'Near-verbatim',
    };
    return Pill(
      label: compact ? 'Verified' : '$kind · verified against source',
      tone: Tone.ok,
      icon: Icons.verified_user_outlined,
    );
  }
}
