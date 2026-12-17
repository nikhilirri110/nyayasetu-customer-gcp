import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/pickers.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../ui/error_state.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import 'library_data.dart';

/// A page opened from the Library: back, a title, the body.
class LibraryPage extends StatelessWidget {
  const LibraryPage({super.key, required this.title, required this.child, this.actions = const []});

  final String title;
  final Widget child;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final ios = Theme.of(context).platform == TargetPlatform.iOS;
    return Scaffold(
      appBar: AppBar(
        centerTitle: ios,
        title: Text(title, style: text.title.copyWith(fontSize: 18), maxLines: 1, overflow: TextOverflow.ellipsis),
        leading: IconButton(
          tooltip: 'Back',
          icon: Icon(ios ? Icons.arrow_back_ios_new_rounded : Icons.arrow_back_rounded, size: ios ? 20 : 24),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        actions: actions,
      ),
      body: SafeArea(top: false, child: child),
    );
  }
}

/// Opens [page] over the Library.
Future<T?> pushLibraryPage<T>(BuildContext context, Widget page) => Navigator.of(context).push<T>(MaterialPageRoute<T>(builder: (_) => page));

/// The loading and error states of a live list, or [data] once it has arrived.
Widget liveBody<T>(AsyncValue<T> value, {required Widget Function(T data) data, required String what, required VoidCallback onRetry}) {
  if (value.hasValue) return data(value.value as T);
  if (value.hasError) {
    final err = value.error;
    if (err is ApiError && err.isForbidden) return const ErrorState.noAccess();
    return ErrorState(title: "Couldn't load $what", message: err is ApiError ? err.message : null, onRetry: onRetry);
  }
  return const SkeletonList(count: 4);
}

/// Copies [text] and says so.
Future<void> copyToClipboard(BuildContext context, String text, String label) async {
  await Clipboard.setData(ClipboardData(text: text));
  if (context.mounted) AppToast.show(context, label, tone: ToastTone.success);
}

/// Asks before deleting [what] from the firm library.
Future<bool> confirmDelete(BuildContext context, String what) async {
  final yes = await showAdaptiveConfirm(
    context,
    title: 'Delete "$what"?',
    body: 'It is removed from the firm library for everyone. This cannot be undone.',
    confirmLabel: 'Delete',
    destructive: true,
    fallback: () => showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: Text('Delete "$what"?'),
        content: const Text('It is removed from the firm library for everyone. This cannot be undone.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(d).pop(false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.of(d).pop(true), child: const Text('Delete')),
        ],
      ),
    ),
  );
  return yes == true;
}

/// Shows an action's failure in plain words.
void showFailure(BuildContext context, Object e, {String prefix = 'Not done.'}) {
  if (!context.mounted) return;
  AppToast.show(context, e is ApiError ? '$prefix ${e.message}' : '$prefix Try again.', tone: ToastTone.error);
}

/// Files picked for the library: the ones that may go, and why the others may not.
typedef PickedLibraryFiles = ({List<UploadFile> ok, List<String> problems});

/// Lets the person pick files from Files and sorts them by the library's rules,
/// before anything is sent. Null when they cancelled or the picker failed (it
/// says why).
Future<PickedLibraryFiles?> pickLibraryFiles(BuildContext context, WidgetRef ref) async {
  try {
    final files = await ref.read(pickersProvider).files();
    if (files.isEmpty) return null;
    final ok = <UploadFile>[];
    final problems = <String>[];
    for (final f in files) {
      final problem = libraryFileProblem(f.name, f.bytes?.length ?? fileBytes(f.path));
      if (problem == null) {
        ok.add(f);
      } else {
        problems.add(problem);
      }
    }
    return (ok: ok, problems: problems);
  } on PickerFailure catch (e) {
    if (context.mounted) AppToast.show(context, e.message, tone: ToastTone.error);
    return null;
  }
}

/// A small heading for a group of rows, with an optional count.
class GroupTitle extends StatelessWidget {
  const GroupTitle(this.title, {super.key, this.count, this.trailing});

  final String title;
  final int? count;
  final String? trailing;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 20, 16, 8),
      child: Row(
        children: [
          Flexible(child: Semantics(header: true, child: Text(title.toUpperCase(), style: text.section))),
          if (count != null) ...[const SizedBox(width: 6), Text('$count', style: text.mono.copyWith(fontSize: 12, color: status.mutedFg))],
          if (trailing != null) ...[const Spacer(), Flexible(child: Text(trailing!, style: text.meta.copyWith(fontSize: 12.5), textAlign: TextAlign.end))],
        ],
      ),
    );
  }
}
