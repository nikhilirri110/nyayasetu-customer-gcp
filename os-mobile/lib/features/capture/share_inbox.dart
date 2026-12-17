import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:receive_sharing_intent/receive_sharing_intent.dart';

import '../../app/root_navigator.dart';
import '../../app/routes.dart';
import '../../core/api/api_client.dart' show UploadFile;
import '../../core/files/file_rules.dart';
import '../../core/files/temp_files.dart';
import '../../core/pb/pb_client.dart';
import '../../core/terms.dart';
import '../../core/ui/adaptive/adaptive.dart';
import '../../ui/toast.dart';
import '../auth/auth_controller.dart';
import '../documents/upload_controller.dart';
import '../new_matter/intake_controller.dart' show IntakeState, intakeProvider;
import '../new_matter/new_matter_controller.dart' show newMatterProvider;
import '../new_matter/new_matter_view.dart' show newMatterDirty;
import 'matter_picker_sheet.dart';

/// Something another app handed over through the share sheet (or, on Android,
/// a share intent): a file on this phone, or text and links, which are not.
@immutable
class SharedItem {
  const SharedItem.file(this.path) : isFile = true;
  const SharedItem.text(this.path) : isFile = false;

  /// The file's path; for text, the text itself.
  final String path;
  final bool isFile;
}

/// A shared file that cannot go into a matter, with the reason in plain words
/// that name it (the file rules' own wording).
@immutable
class SharedRejection {
  const SharedRejection(this.name, this.reason);

  final String name;
  final String reason;
}

/// What arrived, checked: the files that can go (each a copy the app owns,
/// which goes once it is uploaded) and those that cannot, with why.
@immutable
class ShareBatch {
  const ShareBatch({this.files = const [], this.rejected = const []});

  final List<UploadFile> files;
  final List<SharedRejection> rejected;

  bool get isEmpty => files.isEmpty && rejected.isEmpty;

  ShareBatch merge(ShareBatch other) => ShareBatch(files: [...files, ...other.files], rejected: [...rejected, ...other.rejected]);
}

/// Where shares come from. The real one is `receive_sharing_intent`; tests give a fake.
abstract interface class ShareSource {
  /// What the app was opened with, if it was not running.
  Future<List<SharedItem>> initial();

  /// What arrives while it runs.
  Stream<List<SharedItem>> get updates;

  /// Tells the plugin the initial share has been taken.
  Future<void> reset();
}

class PluginShareSource implements ShareSource {
  /// Only iPhone and Android have a share sheet; anywhere else (tests, a
  /// desktop build) nothing ever arrives.
  bool get _supported => !kIsWeb && (Platform.isIOS || Platform.isAndroid);

  static List<SharedItem> _items(List<SharedMediaFile> media) => [
    for (final m in media)
      if (m.type == SharedMediaType.text || m.type == SharedMediaType.url) SharedItem.text(m.path) else SharedItem.file(m.path),
  ];

  @override
  Future<List<SharedItem>> initial() async => _supported ? _items(await ReceiveSharingIntent.instance.getInitialMedia()) : const [];

  @override
  Stream<List<SharedItem>> get updates => _supported ? ReceiveSharingIntent.instance.getMediaStream().map(_items) : const Stream.empty();

  /// On iPhone the extension's list of what it shared also goes from the app
  /// group (AppDelegate.swift, `ShareInbox`); Android keeps no such list.
  static const _inbox = MethodChannel('com.councilgpt.os/share_inbox');

  @override
  Future<void> reset() async {
    if (!_supported) return;
    await ReceiveSharingIntent.instance.reset();
    if (Platform.isIOS) {
      try {
        await _inbox.invokeMethod<void>('clear');
      } on PlatformException {
        // Nothing to clear.
      } on MissingPluginException {
        // An older build without the channel.
      }
    }
  }
}

final shareSourceProvider = Provider<ShareSource>((ref) => PluginShareSource());

/// The iPhone share extension leaves each file in the app group container
/// (`.../Shared/AppGroup/<id>/share/<uuid>/<name>`); nothing else may be
/// deleted from where a share points (on Android it can be the person's own
/// Downloads folder).
bool _inShareContainer(String path) => path.contains('/Shared/AppGroup/') && path.contains('/share/');

const shareFolderPrefix = '${downloadFolderPrefix}share_';

/// What the iPhone extension hands over, as text, for a file it would not copy
/// because it is over 50 MB: `councilgpt-too-large:<name>`.
final tooLargeMarker = RegExp(r'councilgpt-too-large:(.+)$');

/// Files shared into CouncilGPT that wait for the person to say which matter
/// they go to. Each file is checked against the file rules the moment it
/// arrives (type, empty, over 50 MB), so the sheet can list what cannot go and
/// why; the ones that can are copied into the app's temporary folder and the
/// share extension's copy is deleted. Signing out deletes whatever still waits.
class ShareInbox extends Notifier<ShareBatch?> {
  var _stamp = 0;

  @override
  ShareBatch? build() {
    final source = ref.watch(shareSourceProvider);
    Future<void> take(List<SharedItem> items) async {
      try {
        await receive(items);
        // The plugin keeps the last share in memory; it is ours now.
        await source.reset();
      } catch (_) {
        // The plugin is not there.
      }
    }

    final sub = source.updates.listen((items) => unawaited(take(items)), onError: (_) {});
    ref.onDispose(sub.cancel);
    unawaited(() async {
      try {
        await take(await source.initial());
      } catch (_) {
        // Nothing shared, or the plugin is not there.
      }
    }());
    // Privileged documents never wait across a sign-out.
    ref.listen(authStateProvider, (before, now) {
      if (before != null && now == null) unawaited(discard());
    });
    return null;
  }

  /// What waits now, by item, so a share delivered twice while it waits (on a
  /// cold start the plugin can hand it over as the initial one and on its
  /// stream) is checked once. Emptied when what waits is taken or dropped: the
  /// same path shared again later (Android copies a share to the same cache
  /// name each time) is a new share.
  final _seen = <String>{};

  /// Checks [items] and adds them to what waits.
  Future<void> receive(List<SharedItem> items) async {
    // Marked before anything is awaited: the two deliveries can overlap.
    final fresh = [
      for (final i in items)
        if (_seen.add('${i.isFile}:${i.path}')) i,
    ];
    if (fresh.isEmpty) return;
    final batch = await check(fresh);
    // Nothing waits for these, or they could not be read at all (the
    // originals are kept): the same items shared again are a new share.
    if (batch.files.isEmpty || _unreadable) {
      for (final i in fresh) {
        _seen.remove('${i.isFile}:${i.path}');
      }
    }
    if (batch.isEmpty) return;
    // Even with nothing to send, the reasons are shown: a share never vanishes in silence.
    state = state == null ? batch : state!.merge(batch);
  }

  /// The last [check] could not reach the app's temporary folder.
  var _unreadable = false;

  /// Turns shared items into files that can go and reasons for those that cannot.
  @visibleForTesting
  Future<ShareBatch> check(List<SharedItem> items) async {
    final files = <UploadFile>[];
    final rejected = <SharedRejection>[];
    Directory? temp;
    try {
      temp = await ref.read(tempDirectoryProvider)();
    } catch (_) {
      temp = null;
    }
    _unreadable = temp == null;
    for (final item in items) {
      if (!item.isFile) {
        final tooLarge = tooLargeMarker.matchAsPrefix(item.path);
        if (tooLarge != null) {
          // The extension did not copy it (see ShareViewController.swift).
          final name = tooLarge.group(1)!;
          rejected.add(SharedRejection(name, '$name is larger than 50 MB'));
        } else {
          rejected.add(SharedRejection('Text', 'Text and links cannot be added to a ${terms.matter}. Share the file itself.'));
        }
        continue;
      }
      final original = File(item.path);
      final name = original.uri.pathSegments.where((s) => s.isNotEmpty).lastOrNull ?? 'Shared file';
      final unreadable = SharedRejection(name, '$name could not be read. Try sharing it again.');
      if (temp == null) {
        // Nowhere to copy it to: the original stays, so sharing it again works.
        rejected.add(unreadable);
        continue;
      }
      // One file going wrong never loses the others, nor leaves its copy behind.
      try {
        int? size;
        try {
          size = await original.length();
        } on FileSystemException {
          size = null;
        }
        final reason = size == null ? unreadable.reason : FileRule.check(name, size);
        if (reason == null) {
          // One folder per file: two shared files may have the same name.
          final folder = Directory('${temp.path}/$shareFolderPrefix${DateTime.now().microsecondsSinceEpoch}_${_stamp++}');
          try {
            await folder.create(recursive: true);
            final copy = await original.copy('${folder.path}/$name');
            files.add(UploadFile(name: name, path: copy.path));
          } catch (_) {
            try {
              if (await folder.exists()) await folder.delete(recursive: true);
            } catch (_) {}
            rejected.add(unreadable);
          }
        } else {
          rejected.add(SharedRejection(name, reason));
        }
      } catch (_) {
        rejected.add(unreadable);
      }
      await _deleteOriginal(item.path);
    }
    return ShareBatch(files: files, rejected: rejected);
  }

  /// Hands what waits to whoever uploads it (the copies are theirs to delete now).
  ShareBatch? take() {
    final batch = state;
    state = null;
    _seen.clear();
    return batch;
  }

  /// Drops what waits and deletes the copies.
  Future<void> discard() async {
    final batch = take();
    if (batch == null) return;
    final roots = await ref.read(scratchRootsProvider)();
    for (final f in batch.files) {
      if (f.path != null) await deleteScratchCopy(f.path!, roots);
    }
  }

  Future<void> _deleteOriginal(String path) async {
    try {
      if (_inShareContainer(path)) {
        final file = File(path);
        if (await file.exists()) await file.delete();
        final folder = file.parent;
        if (await folder.exists() && await folder.list().isEmpty) await folder.delete();
      } else {
        // Android copies a shared document into the app's cache first.
        await deleteScratchCopy(path, await ref.read(scratchRootsProvider)());
      }
    } catch (_) {
      // Already gone; nothing else to do.
    }
  }
}

final shareInboxProvider = NotifierProvider<ShareInbox, ShareBatch?>(ShareInbox.new);

/// Shows the "Send to a matter" sheet when files are shared into the app, as
/// soon as someone is signed in (a share that arrives on the sign-in screen
/// waits). Wrap the app in it.
class ShareInboxHost extends ConsumerStatefulWidget {
  const ShareInboxHost({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<ShareInboxHost> createState() => _ShareInboxHostState();
}

class _ShareInboxHostState extends ConsumerState<ShareInboxHost> {
  var _showing = false;

  bool get _ready => ref.read(authStateProvider) != null && ref.read(authControllerProvider).stage != AuthStage.recoveryCodes;

  /// Frames waited for the navigator to exist before giving up until the next change.
  var _waits = 0;

  void _maybeShow() {
    if (_showing || ref.read(shareInboxProvider) == null) return;
    // The navigator exists only after the first frame.
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted || _showing || !_ready || ref.read(shareInboxProvider) == null) return;
      final context = rootNavigatorKey.currentContext;
      if (context == null || !context.mounted) {
        // Not on screen yet (a cold start from the share sheet): try next frame.
        if (_waits++ < 120) {
          _maybeShow();
          WidgetsBinding.instance.scheduleFrame();
        } else {
          // Given up for now; the next change (a share, a sign-in) tries afresh.
          _waits = 0;
        }
        return;
      }
      _waits = 0;
      // Up until the choice has been acted on, including the question about a
      // draft in progress, so a second share joins this one instead of stacking a sheet.
      _showing = true;
      try {
        final choice = await MatterPickerSheet.show(context);
        if (!mounted) return;
        await _act(choice);
      } finally {
        _showing = false;
      }
      // Something shared meanwhile, or the files still wait (draft kept).
      if (mounted) _maybeShow();
    });
  }

  Future<void> _act(ShareChoice? choice) async {
    final inbox = ref.read(shareInboxProvider.notifier);
    if (choice == null || ref.read(shareInboxProvider)?.files.isEmpty != false) {
      await inbox.discard();
      return;
    }
    final navigator = rootNavigatorKey.currentContext;
    // No app on screen to send them from: they keep waiting, and are offered again.
    if (navigator == null || !navigator.mounted) return;
    final router = GoRouter.of(navigator);
    switch (choice) {
      case NewMatterFromFiles():
        if (ref.exists(newMatterProvider)) {
          // A new matter is already open. Its draft goes only if the lawyer says
          // so; otherwise the files wait and the sheet comes back.
          final intake = ref.exists(intakeProvider) ? ref.read(intakeProvider) : const IntakeState();
          if (newMatterDirty(ref.read(newMatterProvider), intake) && !await _confirmReplaceDraft(navigator)) return;
          if (!mounted) return;
          router.go(AppRoutes.matters);
          // The old form (and its copies, and any recording) is let go first, so
          // the new one starts blank.
          for (var i = 0; i < 30 && ref.exists(newMatterProvider); i++) {
            await WidgetsBinding.instance.endOfFrame;
          }
        }
        final files = inbox.take()?.files ?? const [];
        if (files.isEmpty) return;
        // Lisa reads them in intake and fills the form; the lawyer opens the matter.
        unawaited(router.push(AppRoutes.newMatter, extra: files));
      case SendToMatter(:final matterId, :final matterName):
        final files = inbox.take()!.files;
        // The Documents tab shows each file's progress (and why one did not go).
        openPath(router, AppRoutes.matter(matterId, tab: 'documents'));
        // Not awaited: the next share need not wait for this upload.
        unawaited(_upload(matterId, matterName, files));
    }
  }

  Future<void> _upload(String matterId, String matterName, List<UploadFile> files) async {
    final created = await ref.read(uploadControllerProvider.notifier).upload(matterId, files);
    final context = rootNavigatorKey.currentContext;
    if (created.isNotEmpty && context != null && context.mounted) {
      final n = created.length;
      AppToast.show(context, '$n ${n == 1 ? 'document' : 'documents'} added to $matterName.', tone: ToastTone.success);
    }
  }

  Future<bool> _confirmReplaceDraft(BuildContext context) async {
    final ok = await showAdaptiveConfirm(
      context,
      title: 'Discard the draft in progress?',
      body: 'A new ${terms.matter} is open with details entered. Starting one from these files discards that draft. Keep it to send the files to a ${terms.matter} instead.',
      confirmLabel: 'Discard and start new',
      cancelLabel: 'Keep the draft',
      destructive: true,
      fallback: () => showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: const Text('Discard the draft in progress?'),
          content: Text(
            'A new ${terms.matter} is open with details entered. Starting one from these files discards that draft. Keep it to send the files to a ${terms.matter} instead.',
          ),
          actions: [
            TextButton(key: const Key('share-keep-draft'), onPressed: () => Navigator.of(dialog).pop(false), child: const Text('Keep the draft')),
            TextButton(key: const Key('share-discard-draft'), onPressed: () => Navigator.of(dialog).pop(true), child: const Text('Discard and start new')),
          ],
        ),
      ),
    );
    return ok;
  }

  @override
  Widget build(BuildContext context) {
    ref.watch(shareInboxProvider);
    ref.listen(shareInboxProvider, (_, _) => _maybeShow());
    ref.listen(authStateProvider, (_, _) => _maybeShow());
    ref.listen(authControllerProvider.select((f) => f.stage == AuthStage.recoveryCodes), (_, _) => _maybeShow());
    return widget.child;
  }
}
