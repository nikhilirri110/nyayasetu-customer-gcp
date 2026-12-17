import 'package:flutter/material.dart';

import '../lisa_thread/lisa_thread.dart';

/// The Lisa tab: the matter's conversation with her.
class LisaTab extends StatelessWidget {
  const LisaTab({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context) => LisaThread(matterId: matterId);
}
