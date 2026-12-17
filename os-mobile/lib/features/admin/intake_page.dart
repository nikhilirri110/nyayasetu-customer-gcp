import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../../ui/empty_state.dart';
import '../../ui/error_state.dart';
import '../../ui/skeleton.dart';
import '../settings/settings_common.dart';

const firmIntakeQuery = LiveQuery('firm_intake', sort: 'seq', all: true);

bool _required(FirmIntake r) => r.required.toLowerCase().startsWith('y');
bool _missing(FirmIntake r) => _required(r) && r.value.trim().isEmpty;

/// Firm intake (read only): the provisioning questionnaire, each answer mapped
/// to a variable and a policy effect.
class IntakePage extends ConsumerStatefulWidget {
  const IntakePage({super.key});

  @override
  ConsumerState<IntakePage> createState() => _IntakePageState();
}

class _IntakePageState extends ConsumerState<IntakePage> {
  var _onlyMissing = false;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final async = ref.watch(liveListProvider(firmIntakeQuery));
    final records = async.value;
    final List<Widget> body;
    if (records == null && !async.hasError) {
      body = const [SkeletonList(count: 5, padding: EdgeInsets.zero)];
    } else if (records == null) {
      final e = async.error;
      body = [
        if (e is ApiError && e.isForbidden)
          const ErrorState.noAccess()
        else
          ErrorState(title: "Couldn't load the intake", message: e is ApiError ? e.message : null, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll()),
      ];
    } else if (records.isEmpty) {
      body = const [EmptyState(icon: Icons.assignment_outlined, title: 'No intake questionnaire loaded', body: 'Seed the firm workbook to see provisioning readiness.')];
    } else {
      final items = [for (final r in records) FirmIntake.fromRecord(r)];
      final sections = <String, List<FirmIntake>>{};
      for (final r in items) {
        (sections[r.section.isEmpty ? 'Other' : r.section] ??= []).add(r);
      }
      final required = items.where(_required).length;
      final missing = items.where(_missing).length;
      body = [
        SettingsGroup(
          children: [
            GroupBody(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(missing > 0 ? Icons.error_outline : Icons.check_circle_outline, size: 20, color: missing > 0 ? status.judgment : status.ok),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          missing > 0 ? '$missing required field${missing == 1 ? '' : 's'} missing' : 'Every required field is answered',
                          style: text.body.weight(500),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${required - missing} of $required required · ${items.length} fields in ${sections.length} sections${missing > 0 ? '. Production provisioning waits for the rest.' : ''}',
                    style: text.meta,
                  ),
                ],
              ),
            ),
            if (missing > 0 || _onlyMissing)
              SwitchRow(title: 'Missing only', value: _onlyMissing, onChanged: (v) => setState(() => _onlyMissing = v)),
          ],
        ),
        for (final s in sections.entries)
          if ((_onlyMissing ? s.value.where(_missing) : s.value).isNotEmpty)
            SettingsGroup(
              title: s.key,
              action: Text(
                s.value.any(_missing) ? '${s.value.where(_missing).length} missing' : 'Complete',
                style: text.meta.copyWith(color: s.value.any(_missing) ? status.judgment : null),
              ),
              children: [
                for (final r in _onlyMissing ? s.value.where(_missing) : s.value)
                  GroupBody(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(r.question, style: text.body.copyWith(height: 1.35)),
                        const SizedBox(height: 4),
                        r.value.isNotEmpty
                            ? Text(r.value, style: text.body.weight(500))
                            : Text(_required(r) ? 'Missing' : 'Not answered', style: text.body.weight(500).copyWith(color: _required(r) ? status.judgment : status.mutedFg)),
                        const SizedBox(height: 4),
                        Text(
                          [r.fieldId, if (r.variable.isNotEmpty) r.variable, if (_required(r)) 'Required'].join(' · '),
                          style: text.mono.copyWith(fontSize: 11.5, color: status.mutedFg),
                        ),
                        if (r.effect.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Text(r.effect, style: text.meta.copyWith(height: 1.4)),
                        ],
                      ],
                    ),
                  ),
              ],
            ),
      ];
    }
    return SubPage(
      title: 'Firm intake',
      onRefresh: () async => ref.read(liveRefreshProvider.notifier).refreshAll(),
      children: [
        Text('Provisioning answers, each mapped to a variable and a policy effect.', style: text.meta.copyWith(fontSize: 14, height: 1.45)),
        const SizedBox(height: 16),
        ...body,
      ],
    );
  }
}
