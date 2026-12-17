import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Opens this app's page in the phone's Settings (to allow the microphone or
/// notifications after saying no). The native side is the voice audio
/// channel, which both platforms register at launch. Tests replace it.
final openAppSettingsProvider = Provider<Future<void> Function()>((ref) => () async {
  try {
    await const MethodChannel('com.councilgpt.os/voice_audio').invokeMethod<void>('openSettings');
  } on PlatformException {
    // Nothing more the app can do; the copy says where to look.
  } on MissingPluginException {
    // No native side (tests).
  }
});
