import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app/app.dart';
import 'app/lifecycle_host.dart';
import 'core/pb/pb_client.dart';
import 'core/ui/adaptive/native_ui.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // What UIKit draws natively (the iOS 26 tab bar), before the first frame.
  await NativeUi.loadCapabilities();
  runApp(
    ProviderScope(
      overrides: await loadCoreOverrides(),
      child: const LifecycleHost(child: CouncilGptApp()),
    ),
  );
}
