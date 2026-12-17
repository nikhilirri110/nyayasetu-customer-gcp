package com.councilgpt.os

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// local_auth (the app lock) needs a FragmentActivity.
class MainActivity : FlutterFragmentActivity() {
    // Android takes the recent-apps picture as the activity stops. Marking the
    // window secure from the moment it pauses until it resumes makes that
    // picture blank, so no matter, client or email shows in the switcher.
    // (The flag does not touch screenshots taken while the app is in use.)
    override fun onPause() {
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    // Lisa voice's microphone and speaker (VoiceAudio.kt), registered with the engine.
    private var voiceAudio: VoiceAudio? = null

    override fun onDestroy() {
        voiceAudio?.stop()
        super.onDestroy()
    }

    // Dart's PlatformRecordingKeepAlive starts and stops RecordingService
    // around a call recorded into new-matter intake (and stops it while the
    // recording is paused). On Android 13+ the service's notification needs
    // POST_NOTIFICATIONS: it is asked for first, and the service starts
    // whatever the answer (without it the notification only shows in the
    // task manager, and recording still works).
    private var pendingStart: MethodChannel.Result? = null
    private var pendingOwner: String? = null

    // Who asks for the service: Dart sends {owner: 'recording' | 'listening'}.
    private fun ownerOf(arguments: Any?): String {
        val owner = (arguments as? Map<*, *>)?.get("owner") as? String
        return if (owner == RecordingService.OWNER_LISTENING) RecordingService.OWNER_LISTENING else RecordingService.OWNER_RECORDING
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        voiceAudio = VoiceAudio(applicationContext, flutterEngine.dartExecutor.binaryMessenger)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.councilgpt.os/recording").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "start" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                            pendingStart == null
                        ) {
                            pendingStart = result
                            pendingOwner = ownerOf(call.arguments)
                            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATIONS_REQUEST)
                        } else {
                            RecordingService.start(applicationContext, ownerOf(call.arguments))
                            result.success(null)
                        }
                    }
                    "stop" -> {
                        // Stopped (or the screen went away) while the notification
                        // question is still up: the start it was asked for is
                        // dropped, so the answer does not start the service after.
                        pendingStart?.success(null)
                        pendingStart = null
                        pendingOwner = null
                        RecordingService.stop(applicationContext, ownerOf(call.arguments))
                        result.success(null)
                    }
                    // After Stop: the last pieces of a listened conversation are
                    // still being sent (Dart's listening outbox). The service
                    // stays in the foreground as "sending" until they are in.
                    "startSending" -> {
                        RecordingService.start(applicationContext, RecordingService.OWNER_SENDING)
                        result.success(null)
                    }
                    "stopSending" -> {
                        RecordingService.stop(applicationContext, RecordingService.OWNER_SENDING)
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            } catch (e: Exception) {
                result.error("recording_service", e.message, null)
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != NOTIFICATIONS_REQUEST) return
        val result = pendingStart ?: return
        val owner = pendingOwner ?: RecordingService.OWNER_RECORDING
        pendingStart = null
        pendingOwner = null
        try {
            RecordingService.start(applicationContext, owner)
            result.success(null)
        } catch (e: Exception) {
            result.error("recording_service", e.message, null)
        }
    }

    companion object {
        private const val NOTIFICATIONS_REQUEST = 4108
    }
}
