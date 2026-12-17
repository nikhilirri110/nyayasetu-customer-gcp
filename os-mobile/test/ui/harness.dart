import 'package:councilgpt_os/app/theme/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Wraps [child] in the app theme so widgets can read their tokens.
Widget themed(
  Widget child, {
  double textScale = 1,
  bool dark = false,
  bool disableAnimations = false,
  bool scaffold = true,
}) {
  return MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: dark ? AppTheme.dark() : AppTheme.light(),
    builder: (context, app) => MediaQuery(
      data: MediaQuery.of(context)
          .copyWith(textScaler: TextScaler.linear(textScale), disableAnimations: disableAnimations),
      child: app!,
    ),
    home: scaffold ? Scaffold(body: Center(child: child)) : child,
  );
}

/// A phone-sized window, restored after the test.
void usePhone(WidgetTester tester, {double width = 390, double height = 844}) {
  tester.view.physicalSize = Size(width, height);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}
