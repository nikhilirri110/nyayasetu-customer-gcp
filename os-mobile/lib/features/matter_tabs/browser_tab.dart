import 'package:flutter/material.dart';

import '../../app/theme/typography.dart';
import '../../core/terms.dart';
import '../browser/browser_list.dart';

/// The Browser tab: this matter's own browser (its saved sign-ins are shared by
/// the matter team) and the tasks Lisa has done in it.
class BrowserTab extends StatelessWidget {
  const BrowserTab({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return BrowserTaskList(
      matterId: matterId,
      header: [
        Padding(
          padding: const EdgeInsets.only(bottom: 16),
          child: Text(
            "This ${terms.matter}'s own browser. Sites signed in to here stay signed in for the ${terms.matter} team.",
            style: text.meta.copyWith(fontSize: 14, height: 1.45),
          ),
        ),
      ],
    );
  }
}
