import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/lifecycle.dart';
import 'offline_banner.dart';

/// [OfflineBanner] driven by the phone's connection. Put it above a screen's
/// list so cached data reads as cached.
class ConnectivityBanner extends ConsumerWidget {
  const ConnectivityBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return OfflineBanner(visible: ref.watch(connectivityProvider) == Connection.offline);
  }
}
