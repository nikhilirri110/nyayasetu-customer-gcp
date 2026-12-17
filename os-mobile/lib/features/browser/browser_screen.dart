import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/feature_gate.dart';
import '../../app/screen_frame.dart';
import '../../app/theme/typography.dart';
import '../../core/terms.dart';
import '../../ui/connectivity_banner.dart';
import '../matters/shell_matters.dart';
import 'browser_list.dart';

/// Lisa's browser gate: the Browser page, a task and a matter's Browser tab all
/// follow the firm's switch (Admin, Model governance).
Widget browserGate({required Widget child, String title = 'Browser'}) => FeatureGate(
  isOn: (f) => f.webBrowser,
  title: title,
  offMessage: "Lisa's browser is off for your firm",
  icon: Icons.public,
  asTab: false,
  child: child,
);

/// Browser: the lawyer's own browser for web work outside a matter, and the
/// tasks Lisa is on in their matters' browsers.
class BrowserScreen extends ConsumerWidget {
  const BrowserScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final names = {for (final m in ref.watch(shellMattersProvider).all.values) m.id: m.name};
    return browserGate(
      child: DetailScreen(
        title: 'Browser',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const ConnectivityBanner(),
            Expanded(
              child: BrowserTaskList(
                header: [
                  Padding(
                    padding: const EdgeInsets.only(bottom: 16),
                    child: Text(
                      'Your own browser for web work outside a ${terms.matter}. Each ${terms.matter} has its own on its Browser tab.',
                      style: text.meta.copyWith(fontSize: 14, height: 1.45),
                    ),
                  ),
                  MatterBrowsersAtWork(matterNames: names),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
