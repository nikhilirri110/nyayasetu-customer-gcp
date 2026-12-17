package com.councilgpt.os

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executor
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

// The microphone and speaker for a voice conversation with Lisa
// (lib/features/voice/audio_io.dart, channel com.councilgpt.os/voice_audio).
//
// Communication mode with audio focus held for the whole conversation: the
// microphone uses the voice-communication source with the platform's echo
// canceller and noise suppressor, and Lisa's voice plays as voice
// communication, so the phone's echo cancellation knows it is the far end and
// removes it from what the microphone hears. A connected headset is used
// first, otherwise the loudspeaker. A foreground service of type microphone
// (RecordingService, owner "voice") keeps the conversation going with the
// screen locked.
//
// Microphone audio goes to Dart as PCM16 16 kHz mono byte arrays on the event
// channel; Lisa's PCM16 24 kHz mono arrives through `play`. Control events
// (interruption, route, failure) are maps on the same event channel.
class VoiceAudio(private val context: Context, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler, EventChannel.StreamHandler {
    private val main = Handler(Looper.getMainLooper())
    private val mainExecutor = Executor { main.post(it) }
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var sink: EventChannel.EventSink? = null

    // What start() took, each released on its own (also after a start that failed half way).
    private var record: AudioRecord? = null
    private var track: AudioTrack? = null
    private var echo: AcousticEchoCanceler? = null
    private var noise: NoiseSuppressor? = null
    private var reader: Thread? = null
    private var writer: Thread? = null
    private var focusHeld = false
    private var focus: AudioFocusRequest? = null
    private var savedMode: Int? = null
    private var scoStarted = false
    private var devicesWatched = false
    private var serviceStarted = false
    private var commListener: Any? = null

    @Volatile private var running = false

    /** The lawyer's choice when no headset is connected. */
    private var speakerWanted = true

    /** Lisa's speech waiting to play, each chunk with the flush generation it arrived in. */
    private val speech = LinkedBlockingQueue<Pair<Int, ByteArray>>()

    /** Bumped by flush: a chunk taken before it is never written after it. */
    @Volatile private var flushGeneration = 0
    private val trackLock = Any()

    private val attributes: AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    // A phone call or another app took the audio: Dart ends the conversation and lets go.
    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            emit(mapOf("type" to "interrupted"))
        }
    }

    // A headset connected or went away: route to it (or back to the speaker or earpiece) and say so.
    private val deviceCallback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) = reroute()
        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) = reroute()
    }

    init {
        MethodChannel(messenger, "com.councilgpt.os/voice_audio").setMethodCallHandler(this)
        EventChannel(messenger, "com.councilgpt.os/voice_audio/events").setStreamHandler(this)
    }

    override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
        sink = events
    }

    override fun onCancel(arguments: Any?) {
        sink = null
    }

    private fun emit(value: Any) {
        if (Looper.myLooper() == Looper.getMainLooper()) sink?.success(value) else main.post { sink?.success(value) }
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        try {
            when (call.method) {
                "start" -> { start(); result.success(null) }
                "play" -> { if (running) (call.arguments as? ByteArray)?.let { speech.offer(flushGeneration to it) }; result.success(null) }
                "flush" -> { flush(); result.success(null) }
                "speaker" -> { speakerWanted = call.arguments as? Boolean ?: true; reroute(); result.success(null) }
                "stop" -> { stop(); result.success(null) }
                "openSettings" -> {
                    context.startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        } catch (e: Exception) {
            result.error("voice_audio", e.message ?: "Audio failed", null)
        }
    }

    // The record plugin asked for RECORD_AUDIO before Dart calls start.
    @SuppressLint("MissingPermission")
    private fun start() {
        if (running) return
        try {
            requestFocus()
            savedMode = audio.mode
            audio.mode = AudioManager.MODE_IN_COMMUNICATION
            speakerWanted = true
            watchDevices()
            reroute()

            val inMin = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            val rec = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, 16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(inMin, FRAME_BYTES) * 2)
            record = rec
            if (rec.state != AudioRecord.STATE_INITIALIZED) throw IllegalStateException("The microphone could not start.")
            if (AcousticEchoCanceler.isAvailable()) echo = AcousticEchoCanceler.create(rec.audioSessionId)?.apply { enabled = true }
            if (NoiseSuppressor.isAvailable()) noise = NoiseSuppressor.create(rec.audioSessionId)?.apply { enabled = true }

            val outMin = AudioTrack.getMinBufferSize(24000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
            track = AudioTrack.Builder()
                .setAudioAttributes(attributes)
                .setAudioFormat(AudioFormat.Builder().setSampleRate(24000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setBufferSizeInBytes(maxOf(outMin, 9600))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()

            speech.clear()
            rec.startRecording()
            track?.play()
            running = true
            reader = Thread({ readMicrophone(rec) }, "lisa-voice-mic").apply { start() }
            writer = Thread({ writeSpeech() }, "lisa-voice-speaker").apply { start() }
            try {
                RecordingService.start(context, RecordingService.OWNER_VOICE)
                serviceStarted = true
            } catch (_: Exception) {
                // The conversation still works while the app is open.
            }
            emit(mapOf("type" to "route", "route" to currentRoute()))
        } catch (e: Exception) {
            stop()
            throw e
        }
    }

    private fun requestFocus() {
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attributes)
                .setOnAudioFocusChangeListener(focusListener, main)
                .build()
            focus = request
            audio.requestAudioFocus(request)
        } else {
            @Suppress("DEPRECATION")
            audio.requestAudioFocus(focusListener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        }
        if (granted != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) throw IllegalStateException("Another app is using the microphone.")
        focusHeld = true
    }

    private fun watchDevices() {
        audio.registerAudioDeviceCallback(deviceCallback, main)
        devicesWatched = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val listener = AudioManager.OnCommunicationDeviceChangedListener { emit(mapOf("type" to "route", "route" to currentRoute())) }
            audio.addOnCommunicationDeviceChangedListener(mainExecutor, listener)
            commListener = listener
        }
    }

    private fun readMicrophone(rec: AudioRecord) {
        val buf = ByteArray(FRAME_BYTES)
        while (running) {
            val n = rec.read(buf, 0, buf.size)
            if (n > 0) {
                emit(buf.copyOf(n))
            } else if (n < 0) {
                if (running) emit(mapOf("type" to "failed", "message" to "The microphone stopped."))
                break
            }
        }
    }

    // Written in 20 ms slices, each checked against flush, so nothing queued before a flush plays after it.
    // Each chunk carries the generation it was queued in (taken when it arrives, not before the wait for
    // it), so the first chunk after a flush plays and a chunk from before it never does.
    private fun writeSpeech() {
        while (running) {
            val (generation, chunk) = try { speech.poll(200, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) { null } ?: continue
            if (generation != flushGeneration) continue
            var at = 0
            while (at < chunk.size && running) {
                val n = minOf(SLICE_BYTES, chunk.size - at)
                synchronized(trackLock) {
                    if (generation != flushGeneration) return@synchronized
                    track?.write(chunk, at, n)
                }
                if (generation != flushGeneration) break
                at += n
            }
        }
    }

    /** The lawyer spoke over Lisa: drop everything queued. */
    private fun flush() {
        synchronized(trackLock) {
            flushGeneration++
            speech.clear()
            track?.let {
                it.pause()
                it.flush()
                it.play()
            }
        }
    }

    /** A connected headset if there is one, otherwise the speaker or earpiece as the lawyer chose. */
    private fun reroute() {
        if (savedMode == null) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val devices = audio.availableCommunicationDevices
            val headset = devices.firstOrNull { it.type in HEADSETS }
            val target = headset
                ?: devices.firstOrNull { it.type == if (speakerWanted) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
            target?.let { audio.setCommunicationDevice(it) }
            // The device listener only speaks when the device changes; with a headset in, choosing
            // the speaker changes nothing, so the route is said here too and the label stays true.
            emit(mapOf("type" to "route", "route" to currentRoute()))
        } else {
            val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            val bluetooth = outputs.any { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
            val wired = outputs.any { it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || it.type == AudioDeviceInfo.TYPE_USB_HEADSET }
            @Suppress("DEPRECATION")
            if (bluetooth) {
                if (!scoStarted) {
                    audio.startBluetoothSco()
                    scoStarted = true
                }
                audio.isBluetoothScoOn = true
                audio.isSpeakerphoneOn = false
            } else {
                if (scoStarted) {
                    audio.isBluetoothScoOn = false
                    audio.stopBluetoothSco()
                    scoStarted = false
                }
                audio.isSpeakerphoneOn = speakerWanted && !wired
            }
            emit(mapOf("type" to "route", "route" to currentRoute()))
        }
    }

    private fun currentRoute(): String {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audio.communicationDevice?.type
        } else {
            @Suppress("DEPRECATION")
            when {
                audio.isBluetoothScoOn -> AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                audio.isWiredHeadsetOn -> AudioDeviceInfo.TYPE_WIRED_HEADSET
                audio.isSpeakerphoneOn -> AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                else -> AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
            }
        }
        return when (type) {
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "receiver"
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET -> "bluetooth"
            AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> "headphones"
            else -> "unknown"
        }
    }

    /** Gives back everything start() took, whatever got that far. Safe to call twice. */
    fun stop() {
        running = false
        reader?.let { it.interrupt(); it.join(500) }
        writer?.let { it.interrupt(); it.join(500) }
        reader = null
        writer = null
        record?.let {
            try { it.stop() } catch (_: Exception) {}
            it.release()
        }
        record = null
        synchronized(trackLock) {
            track?.let {
                try { it.stop() } catch (_: Exception) {}
                it.release()
            }
            track = null
        }
        echo?.release()
        echo = null
        noise?.release()
        noise = null
        speech.clear()
        if (devicesWatched) {
            audio.unregisterAudioDeviceCallback(deviceCallback)
            devicesWatched = false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (commListener as? AudioManager.OnCommunicationDeviceChangedListener)?.let { audio.removeOnCommunicationDeviceChangedListener(it) }
            commListener = null
        }
        savedMode?.let { mode ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audio.clearCommunicationDevice()
            } else {
                @Suppress("DEPRECATION")
                if (scoStarted) {
                    audio.isBluetoothScoOn = false
                    audio.stopBluetoothSco()
                }
                @Suppress("DEPRECATION")
                audio.isSpeakerphoneOn = false
            }
            scoStarted = false
            audio.mode = mode
        }
        savedMode = null
        if (focusHeld) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focus?.let { audio.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                audio.abandonAudioFocus(focusListener)
            }
            focusHeld = false
        }
        focus = null
        if (serviceStarted) {
            try {
                RecordingService.stop(context, RecordingService.OWNER_VOICE)
            } catch (_: Exception) {}
            serviceStarted = false
        }
    }

    companion object {
        /** 100 ms of 16 kHz mono PCM16. */
        private const val FRAME_BYTES = 3200

        /** 20 ms of 24 kHz mono PCM16. */
        private const val SLICE_BYTES = 960

        private val HEADSETS = setOf(
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
            AudioDeviceInfo.TYPE_BLE_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_USB_HEADSET,
        )
    }
}
