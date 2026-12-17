import 'package:flutter/material.dart';

import '../app/theme/typography.dart';
import 'avatar.dart';
import 'decision_bar.dart';
import 'empty_state.dart';
import 'error_state.dart';
import 'lisa_mark.dart';
import 'list_row.dart';
import 'offline_banner.dart';
import 'pill.dart';
import 'section_title.dart';
import 'segmented_tabs.dart';
import 'severity_badge.dart';
import 'sheet.dart';
import 'skeleton.dart';
import 'status_dot.dart';
import 'step_glyph.dart';
import 'toast.dart';
import 'tone.dart';
import 'verified_mark.dart';

/// Every design-system widget on one scrolling page, for checking them by eye in
/// both themes. Debug builds only: `app.dart` registers the route behind
/// `kDebugMode`, so release builds drop this file.
///
/// Open it with `flutter run --dart-define=UI_GALLERY=true`.
class UiGallery extends StatefulWidget {
  const UiGallery({super.key});

  static const route = '/ui-gallery';

  @override
  State<UiGallery> createState() => _UiGalleryState();
}

class _UiGalleryState extends State<UiGallery> {
  String _tab = 'overview';
  bool _offline = true;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('UI gallery')),
      bottomNavigationBar: DecisionBar(
        actions: [
          DecisionAction(
            label: 'Approve',
            kind: DecisionKind.primary,
            onPressed: () async {
              await Future<void>.delayed(const Duration(seconds: 1));
              if (context.mounted) AppToast.show(context, 'Approval sent', tone: ToastTone.success);
            },
          ),
          DecisionAction(
            label: 'Reject',
            kind: DecisionKind.destructive,
            onPressed: () async {
              await Future<void>.delayed(const Duration(milliseconds: 600));
              if (context.mounted) {
                AppToast.show(context, 'Could not reach the server', tone: ToastTone.error);
              }
            },
          ),
        ],
      ),
      body: Column(
        children: [
          OfflineBanner(visible: _offline),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
              children: [
                SectionTitle(
                  'Pills and badges',
                  action: TextButton(
                    onPressed: () => setState(() => _offline = !_offline),
                    child: const Text('Toggle offline'),
                  ),
                ),
                const Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    Pill(label: 'Complete', tone: Tone.ok),
                    Pill(label: 'Running', tone: Tone.run),
                    Pill(label: 'Needs your judgment', tone: Tone.judgment),
                    Pill(label: 'Failed', tone: Tone.blocked),
                    Pill(label: 'Queued'),
                    Pill(label: 'Lisa', tone: Tone.primary),
                    Pill(label: 'C3 · External', tone: Tone.judgment, mono: true),
                    SeverityBadge(severity: Severity.high),
                    SeverityBadge(severity: Severity.medium),
                    SeverityBadge(severity: Severity.low),
                    VerifiedMark(match: 'exact', verified: true),
                    VerifiedMark(match: 'exact', verified: true, compact: true),
                    VerifiedMark(match: 'unverified'),
                  ],
                ),
                const SizedBox(height: 20),
                const SectionTitle('Step glyphs'),
                for (final status in StepStatus.values)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 5),
                    child: Row(
                      children: [
                        StepGlyph(status: status),
                        const SizedBox(width: 10),
                        Text(stepMeta[status]!.label, style: text.body),
                        const Spacer(),
                        StatusDot(
                          tone: stepMeta[status]!.tone,
                          pulse: status == StepStatus.running,
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: 20),
                const SectionTitle('Lisa and people'),
                const Row(
                  children: [
                    LisaMark(size: 32),
                    SizedBox(width: 16),
                    LisaMark(size: 32, working: true),
                    SizedBox(width: 24),
                    Avatar(name: 'Maya Rao'),
                    SizedBox(width: 8),
                    Avatar(name: 'Dev Patel', size: 32),
                  ],
                ),
                const SizedBox(height: 20),
                const SectionTitle('Tabs'),
                // Tabs carry their own 16pt gutter; cancel the list's so they line up.
                Transform.translate(
                  offset: const Offset(-16, 0),
                  child: SizedBox(
                    width: MediaQuery.sizeOf(context).width,
                    child: SegmentedTabs(
                      tabs: const [
                        TabSpec(id: 'overview', label: 'Overview'),
                        TabSpec(id: 'plan', label: 'Plan'),
                        TabSpec(id: 'evidence', label: 'Evidence', count: 12),
                        TabSpec(id: 'files', label: 'Files'),
                        TabSpec(id: 'people', label: 'People'),
                        TabSpec(id: 'billing', label: 'Billing'),
                      ],
                      current: _tab,
                      onSelect: (id) => setState(() => _tab = id),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                const SectionTitle('Rows'),
                const ListRow(
                  leading: Avatar(name: 'Maya Rao', size: 32),
                  title: 'Northwind supply agreement',
                  subtitle: 'Updated 4 minutes ago',
                  trailing: Pill(label: 'Needs you', tone: Tone.judgment),
                  chevron: true,
                  serifTitle: true,
                ),
                ListRow(
                  title: 'Open the sheet',
                  subtitle: 'Grabber, drag to dismiss, keyboard safe',
                  chevron: true,
                  onTap: () => AppSheet.show<void>(
                    context,
                    title: 'Add a note',
                    child: const Column(
                      children: [
                        TextField(decoration: InputDecoration(hintText: 'What should Lisa know?')),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 20),
                const SectionTitle('Loading, empty, error'),
                const SkeletonList(count: 2, padding: EdgeInsets.zero),
                const EmptyState(
                  icon: Icons.inbox_outlined,
                  title: 'Nothing waiting for you',
                  body: 'Approvals and questions from Lisa will show up here.',
                ),
                ErrorState(message: 'We could not load your matters.', onRetry: () {}),
                const ErrorState.noAccess(),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
