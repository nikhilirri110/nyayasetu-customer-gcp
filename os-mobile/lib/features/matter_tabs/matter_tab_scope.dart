import 'package:flutter/widgets.dart';

typedef SelectMatterTab = void Function(String tab, {String? issue, String? doc, String? view});

/// Lets a tab send the person to another tab of the same matter (Overview's
/// "Needs your judgment" opens that issue in Issues) without the screen around
/// it being rebuilt.
class MatterTabScope extends InheritedWidget {
  const MatterTabScope({super.key, required this.select, required super.child});

  final SelectMatterTab select;

  /// Switches tab. Does nothing when there is no matter screen around [context]
  /// (a tab shown on its own).
  static void go(BuildContext context, String tab, {String? issue, String? doc, String? view}) {
    context.getInheritedWidgetOfExactType<MatterTabScope>()?.select(tab, issue: issue, doc: doc, view: view);
  }

  @override
  bool updateShouldNotify(MatterTabScope old) => false;
}
