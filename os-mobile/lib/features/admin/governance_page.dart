import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/pb/live.dart';
import '../../core/site.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/error_state.dart';
import '../../ui/pill.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../ui/tone.dart';
import '../settings/settings_common.dart';
import 'admin_data.dart';

/// Model governance and policies: the firm switches (`POST /api/os/firm`,
/// admins and partners; what phone notifications show, administrators only),
/// the models this site runs, and the firm's default execution policy.
class GovernancePage extends ConsumerStatefulWidget {
  const GovernancePage({super.key});

  @override
  ConsumerState<GovernancePage> createState() => _GovernancePageState();
}

class _GovernancePageState extends ConsumerState<GovernancePage> {
  /// Switches flipped here and not yet back from the server.
  final _optimistic = <String, bool>{};
  String? _pending;

  Future<void> _flip(FirmToggle t, bool v) async {
    setState(() {
      _pending = t.key;
      _optimistic[t.key] = v;
    });
    try {
      await ref.read(osApiProvider).post<Object?>('/firm', {t.key: v});
      if (mounted) {
        AppToast.show(
          context,
          t.key == 'push_show_matter' ? 'Phone notifications updated. Recorded in the audit trail.' : 'Model governance updated. Recorded in the audit trail.',
          tone: ToastTone.success,
        );
      }
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() => _optimistic.remove(t.key));
      AppToast.show(context, 'Not changed. ${e.message}', tone: ToastTone.error);
    } finally {
      if (mounted) setState(() => _pending = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final me = ref.watch(meProvider);
    final rights = AdminRights(me?.role ?? Role.unknown);
    final india = ref.watch(siteProvider) == Site.india;
    final query = me == null || me.firm.isEmpty ? null : LiveRecordQuery('firms', me.firm);
    if (query != null) {
      // A newer firm record is the truth: drop what was shown ahead of it,
      // except a switch whose request is still on its way.
      ref.listen(liveRecordProvider(query), (prev, next) {
        final before = prev?.value?.data['updated'];
        final now = next.value?.data['updated'];
        if (next.value == null || before == now || _optimistic.isEmpty) return;
        setState(() => _optimistic.removeWhere((k, _) => k != _pending));
      });
    }
    final async = query == null ? null : ref.watch(liveRecordProvider(query));
    final record = async?.value;
    final firm = record == null ? null : FirmGovernance.fromRecord(record);
    bool value(String key) => _optimistic[key] ?? firm?.value(key) ?? false;

    final List<Widget> controls;
    if (firm == null && (async == null || !async.hasError)) {
      controls = const [SkeletonList(count: 4, padding: EdgeInsets.zero)];
    } else if (firm == null) {
      final e = async!.error;
      controls = [
        if (e is ApiError && e.isForbidden)
          const ErrorState.noAccess()
        else
          ErrorState(title: "Couldn't load the firm's controls", message: e is ApiError ? e.message : null, onRetry: () => ref.read(liveRefreshProvider.notifier).refreshAll()),
      ];
    } else {
      controls = [
        SettingsGroup(
          title: 'Firm controls',
          action: rights.canEditFirm ? null : const Pill(label: 'View only', icon: Icons.lock_outline),
          footer: firm.residencyNote.isEmpty ? null : firm.residencyNote,
          children: [
            for (final t in firmToggles(india: india))
              SwitchRow(
                title: t.label,
                subtitle: value(t.key) ? t.on : t.off,
                value: value(t.key),
                note: t.adminOnly && rights.canEditFirm && !rights.canEditPushPrivacy ? 'Administrators only' : null,
                onChanged: !rights.canEditFirm || (t.adminOnly && !rights.canEditPushPrivacy) || _pending == t.key ? null : (v) => _flip(t, v),
              ),
          ],
        ),
        SettingsGroup(
          title: 'Default execution policy',
          footer: 'Each ${terms.matter} can tighten this at opening. The C3 and C4 floors cannot be lowered. An unknown capability is treated as C4 and blocked.',
          children: [
            for (final r in riskClassRows)
              GroupBody(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text('C${r.cls}', style: text.mono.copyWith(fontSize: 12)),
                        Text(r.label, style: text.body.weight(500)),
                        _RulePill(firm.ruleFor(r.cls)),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(r.explain, style: text.meta.copyWith(height: 1.4)),
                    if (r.floor != null) ...[
                      const SizedBox(height: 4),
                      Text(r.floor!, style: text.meta.copyWith(fontSize: 12).weight(500)),
                    ],
                  ],
                ),
              ),
          ],
        ),
      ];
    }

    return SubPage(
      title: 'Model governance',
      onRefresh: () async => ref.read(liveRefreshProvider.notifier).refreshAll(),
      children: [
        Text(
          'Every model call passes one gateway: exact approved model ids, permitted regions, zero retention. Anything else is refused, never re-routed.',
          style: text.meta.copyWith(fontSize: 14, height: 1.45),
        ),
        const SizedBox(height: 16),
        ...controls,
        _ModelsInUse(value: value),
      ],
    );
  }
}

class _RulePill extends StatelessWidget {
  const _RulePill(this.rule);

  final ExecutionRule rule;

  @override
  Widget build(BuildContext context) => Pill(
    label: ruleLabel(rule),
    tone: switch (rule) {
      ExecutionRule.automatic => Tone.ok,
      ExecutionRule.approval => Tone.judgment,
      ExecutionRule.blocked => Tone.blocked,
      ExecutionRule.unknown => Tone.muted,
    },
  );
}

/// The models this site actually calls, from `GET /api/os/deployment`.
class _ModelsInUse extends StatelessWidget {
  const _ModelsInUse({required this.value});

  final bool Function(String key) value;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return ApiLoad<Map<String, dynamic>>(
      load: (api) => api.get<Map<String, dynamic>>('/deployment'),
      errorTitle: "Couldn't read where models run",
      builder: (context, d, _) {
        final rows = deployedModels(d);
        final active = rows.where((m) => m.running && (m.toggle == null || value(m.toggle!))).length;
        return SettingsGroup(
          title: 'Approved models',
          action: Text('$active of ${rows.length} active', style: text.meta),
          footer: 'No training on customer data.',
          children: [
            for (final m in rows)
              GroupBody(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(m.id, style: text.mono.copyWith(fontSize: 12.5).weight(500)),
                          Text(m.family, style: text.meta),
                          const SizedBox(height: 4),
                          Text(m.role, style: text.body.copyWith(height: 1.35)),
                          if (m.where.isNotEmpty) Text(m.where, style: text.meta.copyWith(color: status.mutedFg)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (m.toggle != null && !value(m.toggle!))
                      const Pill(label: 'Disabled')
                    else if (!m.running)
                      const Pill(label: 'Not running', tone: Tone.blocked)
                    else
                      const Pill(label: 'Active', tone: Tone.ok, icon: Icons.check_rounded),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}
