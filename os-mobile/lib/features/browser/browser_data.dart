import 'package:flutter/material.dart' show IconData, Icons;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/pb/live.dart';
import '../../data/models.dart';
import '../../ui/tone.dart';

/// Lisa's browsers: the lawyer's own (for web work outside a matter) and one per
/// matter (its saved sign-ins shared by the matter team). One task at a time
/// runs in each. Reads come from `browser_tasks` as the signed-in lawyer; every
/// write goes through `/api/os/browser/*`, as on the web.

const _liveStatuses = '(status = "queued" || status = "running" || status = "waiting")';

final _recordId = RegExp(r'^[a-z0-9]{1,30}$');

/// A PocketBase id that is safe to put in a filter; anything else matches nothing.
String _safeId(String id) => _recordId.hasMatch(id) ? id : '-';

/// One browser's tasks, newest first: a matter's (anyone on its team sees them)
/// or, with no matter, the lawyer's own outside matters.
LiveQuery browserTasksQuery({String? matterId, required String userId}) => LiveQuery(
  'browser_tasks',
  filter: matterId != null ? 'matter = "${_safeId(matterId)}"' : 'user = "${_safeId(userId)}" && matter = ""',
  sort: '-created',
  perPage: 30,
);

/// Tasks Lisa is on in the lawyer's matters' browsers (the web Browser page's
/// "In your matters"). PocketBase rules keep it to matters they can see.
const matterBrowsersAtWorkQuery = LiveQuery(
  'browser_tasks',
  filter: 'matter != "" && $_liveStatuses',
  sort: '-created',
  perPage: 20,
);

/// How a task's status reads and the tone of its label.
Tone browserStatusTone(BrowserTaskStatus s) => switch (s) {
  BrowserTaskStatus.waiting => Tone.judgment,
  BrowserTaskStatus.failed => Tone.blocked,
  BrowserTaskStatus.queued || BrowserTaskStatus.running => Tone.run,
  BrowserTaskStatus.done => Tone.ok,
  BrowserTaskStatus.stopped || BrowserTaskStatus.unknown => Tone.muted,
};

IconData browserStatusIcon(BrowserTaskStatus s) => switch (s) {
  BrowserTaskStatus.waiting => Icons.front_hand_outlined,
  BrowserTaskStatus.failed => Icons.error_outline,
  BrowserTaskStatus.queued || BrowserTaskStatus.running => Icons.public,
  BrowserTaskStatus.done => Icons.check_circle_outline,
  BrowserTaskStatus.stopped || BrowserTaskStatus.unknown => Icons.stop_circle_outlined,
};

/// What the lawyer can tell Lisa about a task she is on.
enum BrowserControl {
  approve('approve'),
  deny('deny'),
  answer('answer'),
  resume('resume'),
  stop('stop');

  const BrowserControl(this.wire);

  final String wire;
}

/// The reply to a control: `ok` false with a message when Lisa could not act on it.
typedef ControlReply = ({bool ok, String? message});

/// The writes for Lisa's browser.
class BrowserApi {
  const BrowserApi(this._api);

  final OsApi _api;

  /// Gives Lisa a job. Returns the new task's id.
  Future<String> start({required String goal, String url = '', String? matterId}) async {
    final r = await _api.post<Map<String, dynamic>>('/browser/tasks', {'goal': goal.trim(), 'url': url.trim(), 'matter': matterId ?? ''});
    return '${r['task'] ?? ''}';
  }

  /// Approve or decline a click she stopped for, answer her question, tell her
  /// to carry on, or stop the task.
  Future<ControlReply> control(String taskId, BrowserControl action, {String? note}) async {
    final r = await _api.post<Map<String, dynamic>?>('/browser/tasks/${Uri.encodeComponent(taskId)}', {
      'action': action.wire,
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
    });
    final message = r?['message'];
    return (ok: r?['ok'] != false, message: message is String && message.trim().isNotEmpty ? message.trim() : null);
  }

  /// Closes the browser and erases its saved session (signed out of every site).
  Future<void> forget({String? matterId}) => _api.post<Object?>('/browser/forget', {'matter': matterId ?? ''});

  /// A one-minute pass for the live view of a browser.
  Future<({String url, String ticket})> ticket({String? matterId}) async {
    final r = await _api.post<Map<String, dynamic>>('/browser/ticket', {'matter': matterId ?? ''});
    return (url: '${r['url'] ?? ''}', ticket: '${r['ticket'] ?? ''}');
  }
}

final browserApiProvider = Provider<BrowserApi>((ref) => BrowserApi(ref.watch(osApiProvider)));

/// The live view's socket address: the server's `url` (absolute, or a path on
/// this site) with the ticket as `t`. A path on an `https` site is `wss`.
Uri browserSocketUri({required String siteBase, required String url, required String ticket}) {
  final given = Uri.parse(url.isEmpty ? '/browser/ws' : url);
  final Uri base;
  if (given.scheme == 'ws' || given.scheme == 'wss') {
    base = given;
  } else {
    final site = Uri.parse(siteBase);
    base = site.replace(scheme: site.scheme == 'https' ? 'wss' : 'ws', path: given.path, query: given.hasQuery ? given.query : null);
  }
  return base.replace(queryParameters: {...base.queryParameters, 't': ticket});
}
