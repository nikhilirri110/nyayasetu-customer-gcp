import 'package:flutter/material.dart';

import '../../app/routes.dart';
import '../../app/screen_frame.dart';
import '../../ui/connectivity_banner.dart';
import '../../ui/segmented_tabs.dart';
import 'clauses_tab.dart';
import 'documents_tab.dart';
import 'memory_tab.dart';
import 'playbooks_tab.dart';
import 'search_tab.dart';

/// The firm Library: the firm's approved positions, language and standards.
/// Playbooks, clauses, templates and precedents, firm memory, and one search.
class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key});

  static const tabs = [
    TabSpec(id: 'playbooks', label: 'Playbooks'),
    TabSpec(id: 'clauses', label: 'Clauses'),
    TabSpec(id: 'templates', label: 'Templates'),
    TabSpec(id: 'memory', label: 'Memory'),
    TabSpec(id: 'search', label: 'Search'),
  ];

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  var _tab = 'playbooks';

  @override
  Widget build(BuildContext context) {
    final body = switch (_tab) {
      'clauses' => const ClausesTab(),
      'templates' => const DocumentsTab(),
      'memory' => const MemoryTab(),
      'search' => const SearchTab(),
      _ => const PlaybooksTab(),
    };
    return DetailScreen(
      title: 'Library',
      fallback: AppRoutes.today,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ConnectivityBanner(),
          SegmentedTabs(tabs: LibraryScreen.tabs, visible: LibraryScreen.tabs.length, current: _tab, onSelect: (id) => setState(() => _tab = id)),
          Expanded(child: KeyedSubtree(key: ValueKey(_tab), child: body)),
        ],
      ),
    );
  }
}
