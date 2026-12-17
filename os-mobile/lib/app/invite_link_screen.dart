import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/auth_controller.dart';
import 'routes.dart';

/// `/invite/:code`: hands the link to the sign-in controller, then goes where
/// that leads. The controller decides what an invitation may do (it never
/// disturbs a signed-in person), so this screen only shows a moment of waiting.
class InviteLinkScreen extends ConsumerStatefulWidget {
  const InviteLinkScreen({super.key, required this.code, this.at});

  final String code;

  /// The site address the link named, when it came as a web link.
  final String? at;

  @override
  ConsumerState<InviteLinkScreen> createState() => _InviteLinkScreenState();
}

class _InviteLinkScreenState extends ConsumerState<InviteLinkScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _open());
  }

  Future<void> _open() async {
    final at = widget.at;
    final link = at == null ? widget.code : 'https://$at/m/invite/${widget.code}';
    final result = await ref.read(authControllerProvider.notifier).openInviteLink(link);
    if (!mounted) return;
    // Opened: the form is on the sign-in screen. Waiting for a sign-out: the
    // sheet that asks for it shows over the tabs. Anything else is said on
    // whichever of the two the router puts them on.
    context.go(result == InviteOpen.opened || result == InviteOpen.deferred ? AppRoutes.signIn : AppRoutes.today);
  }

  @override
  Widget build(BuildContext context) {
    return const Scaffold(body: Center(child: CircularProgressIndicator()));
  }
}
