import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'auth_controller.dart';
import 'auth_widgets.dart';

/// The recovery codes, shown once. The person is already signed in; this screen
/// stays up until they confirm they have kept the codes.
class RecoveryCodesScreen extends ConsumerStatefulWidget {
  const RecoveryCodesScreen({super.key});

  @override
  ConsumerState<RecoveryCodesScreen> createState() => _RecoveryCodesScreenState();
}

class _RecoveryCodesScreenState extends ConsumerState<RecoveryCodesScreen> {
  var _saved = false;

  @override
  Widget build(BuildContext context) {
    final codes = ref.watch(authControllerProvider.select((f) => f.recoveryCodes));
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    // Two columns, unless the text is large enough that a code would wrap.
    final oneColumn = MediaQuery.textScalerOf(context).scale(15) / 15 > 1.3;
    return AuthFrame(
      children: [
        const AuthHeadline('Save your recovery codes'),
        AuthLead(Text(
          'If you lose your phone, each code gets you in once. You will not see them again. Keep them in a password manager or on paper.',
          style: text.body.copyWith(color: status.mutedFg),
        )),
        const SizedBox(height: 24),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
          decoration: BoxDecoration(
            color: status.paper,
            border: Border.all(color: status.border),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Wrap(
            runSpacing: 10,
            children: [
              for (final c in codes)
                FractionallySizedBox(
                  widthFactor: oneColumn ? 1 : 0.5,
                  child: SelectableText(c, style: text.mono.copyWith(fontSize: 15)),
                ),
            ],
          ),
        ),
        const SizedBox(height: Space.stack),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: codes.join('\n')));
              if (context.mounted) AppToast.show(context, 'Recovery codes copied', tone: ToastTone.success);
            },
            icon: const Icon(Icons.copy_rounded, size: 16),
            label: const Text('Copy all'),
          ),
        ),
        const SizedBox(height: 4),
        MergeSemantics(
          child: InkWell(
            onTap: () => setState(() => _saved = !_saved),
            borderRadius: BorderRadius.circular(8),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: kMinTouchTarget),
              child: Row(
                children: [
                  Checkbox(value: _saved, onChanged: (v) => setState(() => _saved = v ?? false)),
                  Expanded(child: Text('I saved them', style: text.body)),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 16),
        AuthButton(
          label: 'Continue',
          onPressed: _saved ? ref.read(authControllerProvider.notifier).finishRecoveryCodes : null,
        ),
      ],
    );
  }
}
