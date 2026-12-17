package com.councilgpt.os

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

// Keeps the microphone available while a call is recorded into new-matter
// intake, or while Lisa listens to a meeting, with the screen locked or the
// app in the background. Android stops background apps from hearing the
// microphone unless a foreground service of type microphone is running, and
// that service must show a notification. The recording itself is done by the
// record plugin; this service only keeps the app allowed to do it.
//
// After Stop on a listened conversation the last pieces may still be on their
// way to the server: the service then stays in the foreground as "sending"
// (type dataSync) until Dart's listening outbox says they are in, with a
// partial wake lock so the phone does not sleep in the middle of an upload.
//
// Started and stopped from Dart over the com.councilgpt.os/recording channel
// (MainActivity).
class RecordingService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = buildNotification()
        val held = synchronized(owners) { owners.toSet() }
        val microphone = held.any { it != OWNER_SENDING }
        val sending = OWNER_SENDING in held
        // The microphone service type exists from Android 11 (API 30); dataSync from 10 (API 29).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            var type = 0
            if (microphone) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            if (sending || !microphone) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            startForeground(NOTIFICATION_ID, notification, type)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        holdWakeLock(held.isNotEmpty())
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        holdWakeLock(false)
        super.onDestroy()
    }

    private var wakeLock: PowerManager.WakeLock? = null

    // The CPU stays awake while something is held: the 15-second cuts and the
    // uploads keep running with the screen off. Bounded, in case nothing ever
    // releases it.
    private fun holdWakeLock(on: Boolean) {
        if (on) {
            if (wakeLock?.isHeld == true) return
            val power = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CouncilGPT:recording").apply {
                setReferenceCounted(false)
                acquire(WAKE_LOCK_MAX_MS)
            }
        } else {
            wakeLock?.let { if (it.isHeld) it.release() }
            wakeLock = null
        }
    }

    private fun buildNotification(): Notification {
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        val held = synchronized(owners) { owners.toSet() }
        // The most pressing use of the microphone names the notification; sending only when nothing records.
        val kind = when {
            OWNER_RECORDING in held -> Kind.RECORDING
            OWNER_LISTENING in held -> Kind.LISTENING
            OWNER_VOICE in held -> Kind.VOICE
            else -> Kind.SENDING
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(kind.channel) == null) {
                manager.createNotificationChannel(
                    NotificationChannel(kind.channel, kind.channelName, NotificationManager.IMPORTANCE_LOW).apply {
                        description = kind.channelDescription
                    }
                )
            }
            Notification.Builder(this, kind.channel)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        // Generic words only: no client or matter on the lock screen.
        return builder
            .setContentTitle(kind.title)
            .setContentText(kind.text)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setContentIntent(open)
            .build()
    }

    private enum class Kind(val channel: String, val channelName: String, val channelDescription: String, val title: String, val text: String) {
        RECORDING(
            CHANNEL_ID, "Call recording", "Shown while CouncilGPT records a call for a new matter",
            "Recording a call", "CouncilGPT is recording for a new matter. Open the app to stop."
        ),
        LISTENING(
            LISTENING_CHANNEL_ID, "Lisa listening", "Shown while Lisa listens to a meeting",
            "Lisa is listening", "CouncilGPT is recording your meeting. Open the app to stop."
        ),
        VOICE(
            VOICE_CHANNEL_ID, "Talking with Lisa", "Shown while you talk with Lisa",
            "Talking with Lisa", "CouncilGPT is using the microphone for your conversation with Lisa. Open the app to end it."
        ),
        SENDING(
            SENDING_CHANNEL_ID, "Sending recordings", "Shown while a recording is sent to Lisa",
            "Sending your recording", "CouncilGPT is sending the rest of your recording to Lisa."
        )
    }

    companion object {
        private const val CHANNEL_ID = "call_recording"
        private const val NOTIFICATION_ID = 4107
        private const val VOICE_CHANNEL_ID = "lisa_voice"
        private const val LISTENING_CHANNEL_ID = "lisa_listening"
        private const val SENDING_CHANNEL_ID = "recording_sending"
        private const val WAKE_LOCK_MAX_MS = 3L * 60 * 60 * 1000

        /** Who needs the service: a call recorded into intake, Lisa listening, a conversation with Lisa (VoiceAudio.kt), or a recording still being sent. */
        const val OWNER_RECORDING = "recording"
        const val OWNER_LISTENING = "listening"
        const val OWNER_VOICE = "voice"
        const val OWNER_SENDING = "sending"

        // The service runs while anyone holds it, so one owner stopping never ends another's keep-alive.
        private val owners = mutableSetOf<String>()

        fun start(context: Context, owner: String = OWNER_RECORDING) {
            synchronized(owners) { owners.add(owner) }
            launch(context)
        }

        fun stop(context: Context, owner: String = OWNER_RECORDING) {
            val left = synchronized(owners) {
                owners.remove(owner)
                owners.isNotEmpty()
            }
            // Someone still needs it: refresh the notification (and type) for them instead.
            if (left) launch(context) else context.stopService(Intent(context, RecordingService::class.java))
        }

        private fun launch(context: Context) {
            val intent = Intent(context, RecordingService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (e: IllegalStateException) {
                // Android 12+ refuses a foreground start from the background (a
                // refresh after the app went away): the running service keeps its
                // current notification and type, which is enough.
            }
        }
    }
}
