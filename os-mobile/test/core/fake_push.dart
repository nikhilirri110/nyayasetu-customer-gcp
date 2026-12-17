import 'dart:async';

import 'package:councilgpt_os/core/push/push_service.dart';

/// A phone's push system that the test drives.
class FakePushPlatform implements PushPlatform {
  FakePushPlatform({this.status = PushPermission.granted, this.currentToken = 'fcm-token-0001'});

  /// False: this build has no Firebase config.
  bool available = true;
  PushPermission status;

  /// What the system question answers.
  PushPermission answer = PushPermission.granted;
  String? currentToken;
  PushMessage? initial;

  int starts = 0;
  int permissionRequests = 0;
  int tokenDeletes = 0;

  final refreshes = StreamController<String>.broadcast();
  final foregroundNotices = StreamController<PushMessage>.broadcast();
  final openedNotices = StreamController<PushMessage>.broadcast();

  /// A new token, as FCM reports it.
  void rotate(String token) {
    currentToken = token;
    refreshes.add(token);
  }

  @override
  String get platform => 'ios';

  @override
  Future<bool> start() async {
    starts++;
    return available;
  }

  @override
  Future<PushPermission> permission() async => status;

  @override
  Future<PushPermission> requestPermission() async {
    permissionRequests++;
    status = answer;
    return answer;
  }

  @override
  Future<String?> token() async => currentToken;

  @override
  Future<void> deleteToken() async {
    tokenDeletes++;
    currentToken = null;
  }

  @override
  Stream<String> get tokenRefreshes => refreshes.stream;

  @override
  Stream<PushMessage> get foreground => foregroundNotices.stream;

  @override
  Stream<PushMessage> get opened => openedNotices.stream;

  @override
  Future<PushMessage?> initialMessage() async => initial;
}

PushMessage notice(String kind, {String record = 'r1', String? matter, String? link, String? title}) => PushMessage(
  title: title ??
      switch (kind) {
        'approval' => 'An approval needs you',
        'lisa_reply' => 'Lisa has answered',
        _ => 'Something needs you',
      },
  body: 'Open CouncilGPT to see it',
  data: {'kind': kind, 'record': record, 'matter': ?matter, 'link': ?link},
);
