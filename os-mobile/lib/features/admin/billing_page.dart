import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/format.dart';
import '../../ui/list_row.dart';
import '../../ui/pill.dart';
import '../../ui/tone.dart';
import '../../app/theme/spacing.dart';
import '../settings/settings_common.dart';

/// "$1,250.00" or "₹4,999.00".
String money(Object? amount, Object? currency) {
  final n = amount is num ? amount : num.tryParse('$amount') ?? 0;
  final c = '${currency ?? ''}'.toUpperCase();
  final symbol = switch (c) {
    'USD' || '' => r'$',
    'INR' => '₹',
    'EUR' => '€',
    'GBP' => '£',
    _ => '$c ',
  };
  final fixed = n.toStringAsFixed(2);
  final whole = fixed.split('.').first.replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  return '$symbol$whole.${fixed.split('.').last}';
}

String _day(Object? s) => shortDate('${s ?? ''}');

const _status = {
  'active': ('Active', Tone.ok),
  'trialing': ('Trial', Tone.run),
  'past_due': ('Payment overdue', Tone.judgment),
  'unpaid': ('Unpaid', Tone.blocked),
  'canceled': ('Cancelled', Tone.muted),
  'incomplete': ('Waiting for first payment', Tone.judgment),
  'paused': ('Paused', Tone.blocked),
};

const _invoice = {
  'paid': ('Paid', Tone.ok),
  'open': ('Due', Tone.run),
  'void': ('Void', Tone.muted),
  'uncollectible': ('Unpaid', Tone.blocked),
};

/// Billing (admins only): the plan, what is due next, invoices, and the Stripe
/// portal (`POST /api/os/billing/portal`) opened in the phone's browser.
class BillingPage extends ConsumerStatefulWidget {
  const BillingPage({super.key});

  @override
  ConsumerState<BillingPage> createState() => _BillingPageState();
}

class _BillingPageState extends ConsumerState<BillingPage> {
  final _load = GlobalKey<ApiLoadState<Map<String, dynamic>>>();
  var _opening = false;

  Future<void> _portal() async {
    setState(() => _opening = true);
    try {
      final r = await ref.read(osApiProvider).post<Map<String, dynamic>>('/billing/portal', null);
      if (mounted) await openExternal(context, ref, '${r['url'] ?? ''}');
    } on ApiError catch (e) {
      if (mounted) showApiError(context, e, fallback: 'Could not open billing.');
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SubPage(
      title: 'Billing',
      onRefresh: () async => _load.currentState?.reload(),
      children: [
        ApiLoad<Map<String, dynamic>>(
          key: _load,
          load: (api) => api.get<Map<String, dynamic>>('/billing'),
          errorTitle: "Couldn't load billing",
          builder: (context, data, _) => _BillingBody(data: data, opening: _opening, onPortal: _portal),
        ),
      ],
    );
  }
}

class _BillingBody extends ConsumerWidget {
  const _BillingBody({required this.data, required this.opening, required this.onPortal});

  final Map<String, dynamic> data;
  final bool opening;
  final VoidCallback onPortal;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final b = (data['billing'] as Map?) ?? const {};
    final trialEnds = '${b['trial_ends'] ?? ''}';
    final enabled = data['enabled'] == true;
    final manual = data['mode'] == 'manual';
    final (label, tone) = _status[b['status']] ?? ('Not billed yet', Tone.muted);
    final invoices = (data['invoices'] as List? ?? const []).whereType<Map>().toList();
    final payments = (data['payments'] as List? ?? const []).whereType<Map>().toList();
    final seats = data['seats'] ?? 0;
    final stripeLive = '${b['status'] ?? ''}'.isNotEmpty && !const ['canceled', 'incomplete_expired'].contains(b['status']);
    final showStripe = manual ? enabled && (stripeLive || invoices.any((i) => i['status'] == 'open')) : enabled;

    Widget fact(String label, String value, [String? hint]) => Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: text.meta),
          Text(value, style: text.title.copyWith(fontSize: 18)),
          if (hint != null && hint.isNotEmpty) Text(hint, style: text.meta.copyWith(fontSize: 12)),
        ],
      ),
    );

    final manage = Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ActionButton(label: 'Manage billing', icon: Icons.open_in_new_rounded, busy: opening, onPressed: onPortal),
          const SizedBox(height: 6),
          Text('Payment method, billing email, address and tax ID, on Stripe, in your browser.', style: text.meta),
        ],
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!manual && b['status'] == 'past_due')
          const FormError('A payment is overdue. Your firm keeps access while it is settled; pay the open invoice below or update the payment method.'),
        const SizedBox(height: 8),
        SettingsGroup(
          children: [
            GroupBody(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text('${data['plan'] ?? ''} plan', style: text.title.copyWith(fontSize: 18)),
                      if (manual) const Pill(label: 'Invoiced by CouncilGPT', tone: Tone.primary) else Pill(label: label, tone: tone),
                      if ('${b['cancel_at'] ?? ''}'.isNotEmpty) Pill(label: 'Ends ${_day(b['cancel_at'])}', tone: Tone.judgment),
                    ],
                  ),
                  const SizedBox(height: 14),
                  if (manual) ...[
                    fact('Price', (data['manual'] as Map?)?['price_monthly'] is num && ((data['manual'] as Map)['price_monthly'] as num) > 0 ? money((data['manual'] as Map)['price_monthly'], (data['manual'] as Map)['currency']) : 'No charge', 'a month · $seats seats'),
                    fact('Paid through', _day((data['manual'] as Map?)?['paid_through']).isEmpty ? 'Not recorded' : _day((data['manual'] as Map?)?['paid_through'])),
                    fact('Payment', 'Directly to CouncilGPT', 'Bank transfer, UPI or as agreed'),
                    Text('For invoices, payment details or changes to your plan or seats, contact CouncilGPT.', style: text.meta),
                  ] else if (!enabled)
                    Text('Billing for your firm has not been set up yet. CouncilGPT will set it up with you; invoices will then appear here.', style: text.body)
                  else ...[
                    fact('Price', money(b['amount'], b['currency']), 'a month · $seats seats'),
                    fact(trialEnds.isNotEmpty ? 'Trial ends' : 'Renews', _day(trialEnds.isNotEmpty ? trialEnds : b['period_end'])),
                    fact('Next invoice', b['upcoming'] is Map ? money((b['upcoming'] as Map)['amount'], (b['upcoming'] as Map)['currency']) : 'None', b['upcoming'] is Map ? _day((b['upcoming'] as Map)['at']) : null),
                    fact('Payment', '${b['paymentMethod'] ?? ''}'.isNotEmpty ? '${b['paymentMethod']}' : (b['collection'] == 'send_invoice' ? 'By invoice' : 'None on file')),
                    manage,
                  ],
                ],
              ),
            ),
          ],
        ),
        if (manual && showStripe)
          SettingsGroup(
            title: 'Stripe subscription',
            footer: 'Your earlier Stripe subscription may still issue invoices. Contact CouncilGPT if anything here looks wrong.',
            children: [GroupBody(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Pill(label: label, tone: tone), const SizedBox(height: Space.x3), manage]))],
          ),
        if (showStripe)
          SettingsGroup(
            title: 'Invoices',
            children: [
              if (invoices.isEmpty)
                GroupBody(child: Text('None yet. Your first invoice appears here when it is issued.', style: text.meta))
              else
                for (final i in invoices)
                  Builder(builder: (context) {
                    final (l, t) = _invoice[i['status']] ?? ('${i['status']}', Tone.muted);
                    final url = '${i['hosted_url'] ?? ''}';
                    return ListRow(
                      title: '${i['number'] ?? ''}'.isEmpty ? 'Invoice' : '${i['number']}',
                      subtitle: [money(i['total'], i['currency']), i['status'] == 'paid' ? 'Paid ${_day(i['paid_at'])}' : 'Due ${_day(i['due_at'])}'].join(' · '),
                      divider: false,
                      trailing: Pill(label: l, tone: t),
                      chevron: url.isNotEmpty,
                      onTap: url.isEmpty ? null : () => openExternal(context, ref, url),
                    );
                  }),
            ],
          ),
        if (payments.isNotEmpty || manual)
          SettingsGroup(
            title: 'Payments received',
            children: [
              if (payments.isEmpty)
                GroupBody(child: Text('None recorded yet.', style: text.meta))
              else
                for (final p in payments)
                  ListRow(
                    title: money(p['amount'], p['currency']),
                    subtitle: [
                      _day(p['received_at']),
                      '${p['methodLabel'] ?? ''}',
                      if ('${p['period_start'] ?? ''}'.isNotEmpty) 'covers ${_day(p['period_start'])} to ${_day(p['period_end'])}',
                    ].where((s) => s.isNotEmpty).join(' · '),
                    divider: false,
                    leading: Icon(Icons.payments_outlined, size: 20, color: status.mutedFg),
                  ),
            ],
          ),
      ],
    );
  }
}
