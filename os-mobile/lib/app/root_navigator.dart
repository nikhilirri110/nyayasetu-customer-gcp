import 'package:flutter/material.dart';

/// The navigator that sits above the tab bar. Screens that open over everything
/// (a document viewer, a sign-in prompt) and have no `BuildContext` of their own
/// push onto it.
final rootNavigatorKey = GlobalKey<NavigatorState>(debugLabel: 'root');
