import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/me.dart';
import '../../core/terms.dart';
import '../../data/models.dart' show Matter, Role;
import '../../ui/connectivity_banner.dart';
import '../../ui/list_row.dart';
import '../../ui/skeleton.dart';
import '../matters/matter_ui.dart' show matterRef;
import '../matters/shell_matters.dart';
import 'share_inbox.dart';

/// What the person chose for the files shared into the app.
sealed class ShareChoice {
  const ShareChoice();
}

/// Add them to this matter's documents.
class SendToMatter extends ShareChoice {
  const SendToMatter(this.matterId, this.matterName);

  final String matterId;
  final String matterName;
}

/// Start a new matter from them (Lisa reads them in intake).
class NewMatterFromFiles extends ShareChoice {
  const NewMatterFromFiles();
}

/// Lawyers and administrators open matters (as on the new-matter screen).
const _opensMatters = {Role.partner, Role.associate, Role.admin};

/// "Send to a matter": the files that arrived from the share sheet (those that
/// cannot go, with why), the person's open matters with the most recent
/// activity first, a search, and "New matter from these files". Completes with
/// the choice, or null when dismissed.
class MatterPickerSheet extends ConsumerStatefulWidget {
  const MatterPickerSheet({super.key});

  static Future<ShareChoice?> show(BuildContext context) => showModalBottomSheet<ShareChoice>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) => const MatterPickerSheet(),
  );

  @override
  ConsumerState<MatterPickerSheet> createState() => _MatterPickerSheetState();
}

class _MatterPickerSheetState extends ConsumerState<MatterPickerSheet> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode();
  var _keyboardWasUp = false;

  @override
  void initState() {
    super.initState();
    _searchFocus.addListener(() {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  void _choose(ShareChoice choice) => Navigator.of(context).pop(choice);

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final media = MediaQuery.of(context);
    final batch = ref.watch(shareInboxProvider);
    // Signed out meanwhile: what waited is gone.
    ref.listen(shareInboxProvider, (_, now) {
      if (now == null && mounted) Navigator.of(context).maybePop();
    });
    final files = batch?.files ?? const [];
    final rejected = batch?.rejected ?? const [];
    final canOpen = _opensMatters.contains(ref.watch(meProvider)?.role);
    // While searching (keyboard up) the file names fold away, so a small phone
    // still has room for the matters; the summary line stays.
    final keyboard = media.viewInsets.bottom > 0;
    // The keyboard was put away (swipe down, Done): the search lets go too, so
    // the file names come back.
    if (_keyboardWasUp && !keyboard && _searchFocus.hasFocus) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _searchFocus.unfocus();
      });
    }
    _keyboardWasUp = keyboard;
    final searching = _searchFocus.hasFocus || keyboard;

    return SizedBox(
      height: media.size.height * 0.85,
      child: Padding(
        padding: EdgeInsets.only(bottom: media.viewInsets.bottom),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const ConnectivityBanner(),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
              child: Semantics(header: true, child: Text('Send to a ${terms.matter}', style: text.title)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Text(_summary(files.length, rejected.length), style: text.meta),
            ),
            if (!searching || files.isEmpty) _FileList(files: [for (final f in files) f.name], rejected: rejected),
            if (files.isEmpty) ...[
              const Spacer(),
              Padding(
                padding: const EdgeInsets.all(16),
                child: SizedBox(
                  height: kDecisionButtonHeight,
                  child: FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Close')),
                ),
              ),
            ] else ...[
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                child: TextField(
                  key: const Key('share-search'),
                  controller: _search,
                  focusNode: _searchFocus,
                  onChanged: (_) => setState(() {}),
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(hintText: 'Search ${terms.matters}', prefixIcon: const Icon(Icons.search_rounded, size: 20)),
                ),
              ),
              Expanded(
                child: _MatterList(
                  query: _search.text,
                  newMatter: canOpen ? () => _choose(const NewMatterFromFiles()) : null,
                  onPick: (m) => _choose(SendToMatter(m.id, m.name)),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

String _summary(int ready, int refused) {
  String files(int n) => '$n ${n == 1 ? 'file' : 'files'}';
  if (ready == 0) return refused == 1 ? 'This file cannot be added to a ${terms.matter}.' : 'None of these files can be added to a ${terms.matter}.';
  final go = ready == 1 ? '1 file to add.' : '${files(ready)} to add.';
  return refused == 0 ? go : '$go ${files(refused)} cannot be added.';
}

/// The shared files, those that cannot go first, each with its reason.
class _FileList extends StatelessWidget {
  const _FileList({required this.files, required this.rejected});

  final List<String> files;
  final List<SharedRejection> rejected;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    Widget row(IconData icon, Color color, String name, String? reason) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ExcludeSemantics(child: Icon(icon, size: 18, color: color)),
          const SizedBox(width: 10),
          Expanded(
            child: reason == null
                ? Text(name, style: text.body, maxLines: 2, overflow: TextOverflow.ellipsis)
                : Text(reason, style: text.meta.copyWith(color: status.blocked)),
          ),
        ],
      ),
    );
    return ConstrainedBox(
      constraints: const BoxConstraints(maxHeight: 168),
      child: ListView(
        key: const Key('share-files'),
        shrinkWrap: true,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        children: [
          for (final r in rejected) row(Icons.block_rounded, status.blocked, r.name, r.reason),
          for (final f in files) row(Icons.description_outlined, status.mutedFg, f, null),
        ],
      ),
    );
  }
}

class _MatterList extends ConsumerWidget {
  const _MatterList({required this.query, required this.newMatter, required this.onPick});

  final String query;
  final VoidCallback? newMatter;
  final ValueChanged<Matter> onPick;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final shell = ref.watch(shellMattersProvider);
    final q = query.trim().toLowerCase();
    // Open matters, the most recent activity first (a matter with none last).
    final epoch = DateTime.fromMillisecondsSinceEpoch(0);
    final shown = [
      for (final m in shell.live)
        if (q.isEmpty || '${m.name} ${m.number}'.toLowerCase().contains(q)) m,
    ]..sort((a, b) => (b.lastActivity ?? epoch).compareTo(a.lastActivity ?? epoch));

    Widget note(String s) => Padding(padding: const EdgeInsets.all(16), child: Text(s, style: text.meta));

    return ListView(
      key: const Key('share-matters'),
      padding: EdgeInsets.zero,
      children: [
        // A search is for a matter: the matches come first, nothing above them.
        if (newMatter != null && q.isEmpty)
          ListRow(
            key: const Key('share-new-matter'),
            leading: Icon(Icons.create_new_folder_outlined, size: 22, color: Theme.of(context).colorScheme.primary),
            title: 'New ${terms.matter} from these files',
            subtitle: 'Lisa reads them and fills in the form. You check it.',
            chevron: true,
            onTap: newMatter,
          ),
        if (q.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
            child: Text('Recent ${terms.matters}'.toUpperCase(), style: text.section.copyWith(color: status.mutedFg)),
          ),
        if (shell.loading)
          const SkeletonList(count: 4)
        else if (shell.error != null && shell.live.isEmpty)
          note('Your ${terms.matters} could not be loaded. Check your connection and try again.')
        else if (shell.live.isEmpty)
          note('No open ${terms.matters}.')
        else if (shown.isEmpty)
          note('No ${terms.matters} match.')
        else
          for (final m in shown)
            ListRow(
              key: ValueKey('share-matter-${m.id}'),
              title: m.name,
              serifTitle: true,
              subtitle: m.number.isEmpty ? null : matterRef(m.number),
              chevron: true,
              onTap: () => onPick(m),
            ),
      ],
    );
  }
}
