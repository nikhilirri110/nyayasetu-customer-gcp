import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/screen_frame.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/me.dart';
import '../../data/models.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../settings/settings_common.dart';
import 'admin_data.dart';
import 'audit_page.dart';
import 'billing_page.dart';
import 'compliance_page.dart';
import 'data_page.dart';
import 'evaluations_page.dart';
import 'governance_page.dart';
import 'intake_page.dart';
import 'people_page.dart';

/// Admin: the firm's governance and trust center, as on the web. Everyone can
/// open it; what each part lets them change follows their role (firm controls
/// and compliance for admins and partners, people for account admins), and
/// Billing and Data are listed for admins only.
class AdminScreen extends ConsumerWidget {
  const AdminScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final me = ref.watch(meProvider);
    final firm = ref.watch(firmProvider);
    final rights = AdminRights(me?.role ?? Role.unknown);
    final bottom = MediaQuery.paddingOf(context).bottom;

    Widget row(String title, String subtitle, IconData icon, Widget page) => ListRow(
      title: title,
      subtitle: subtitle,
      leading: Icon(icon, size: 22, color: status.mutedFg),
      chevron: true,
      divider: false,
      onTap: () => pushPage<void>(context, page),
    );

    return DetailScreen(
      title: 'Admin',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          Expanded(
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 32),
              children: [
                Text('Governance and trust', style: text.display.copyWith(fontSize: 26), textScaler: headlineScaler(context)),
                if (firm != null) Text(firm.name, style: text.meta.copyWith(fontSize: 14)),
                const SizedBox(height: 8),
                if (!rights.canEditFirm)
                  const Align(alignment: Alignment.centerLeft, child: Pill(label: 'View only', icon: Icons.lock_outline)),
                const SizedBox(height: 16),
                SettingsGroup(
                  title: 'Firm',
                  children: [
                    row('Model governance and policies', 'Firm controls, models in use, execution policy', Icons.tune, const GovernancePage()),
                    row('Compliance readiness', 'Go-live controls from the firm workbook', Icons.fact_check_outlined, const CompliancePage()),
                    row('Firm intake', 'Provisioning answers', Icons.assignment_outlined, const IntakePage()),
                  ],
                ),
                SettingsGroup(
                  title: 'Trust',
                  children: [
                    row('Audit and integrity', 'Hash chain check and recent firm events', Icons.verified_outlined, const AuditPage()),
                    row('Evaluations', 'Benchmark runs per dataset and model', Icons.science_outlined, const EvaluationsPage()),
                  ],
                ),
                SettingsGroup(
                  title: 'People',
                  children: [row('People', 'Accounts, roles and open links', Icons.group_outlined, const PeoplePage())],
                ),
                if (rights.seesBilling || rights.seesData)
                  SettingsGroup(
                    title: 'Administrators',
                    children: [
                      if (rights.seesBilling) row('Billing', 'Plan, invoices and payment details', Icons.receipt_long_outlined, const BillingPage()),
                      if (rights.seesData) row('Data exports', 'Export the whole firm', Icons.archive_outlined, const DataPage()),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
