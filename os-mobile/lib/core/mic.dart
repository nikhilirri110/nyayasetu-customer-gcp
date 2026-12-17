import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Who can use the phone's microphone in the app.
enum MicUser {
  /// A conversation with Lisa (lib/features/voice).
  voice,

  /// Dictation into a text field.
  dictation,

  /// A client call recorded into new-matter intake (M20).
  recording,

  /// Lisa listening to a conversation in the room (lib/features/listening).
  listening,
}

/// One user of the microphone at a time: a conversation with Lisa, a
/// dictation, a call recording or Lisa listening. Each asks with [claim] before it opens the
/// microphone and gives it back with [release]; while another holds it, the
/// claim is refused and [busyMessage] says, in plain words, what to finish first.
class MicOwner {
  MicUser? _holder;

  MicUser? get holder => _holder;

  /// True when [user] now holds the microphone (it may already have).
  bool claim(MicUser user) {
    if (_holder != null && _holder != user) return false;
    _holder = user;
    return true;
  }

  /// Gives the microphone back, if [user] holds it.
  void release(MicUser user) {
    if (_holder == user) _holder = null;
  }

  /// Why [user] cannot have the microphone right now, or null when it can.
  String? busyMessage(MicUser user) => _holder == null || _holder == user
      ? null
      : switch (_holder!) {
          MicUser.voice => 'End the conversation with Lisa first.',
          MicUser.dictation => 'Finish the dictation first.',
          MicUser.recording => 'Stop the call recording first.',
          MicUser.listening => 'Lisa is listening. Stop listening first.',
        };
}

final micOwnerProvider = Provider<MicOwner>((ref) => MicOwner());
