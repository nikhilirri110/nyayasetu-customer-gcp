import AVFoundation
import Flutter
import UIKit

// The microphone and speaker for a voice conversation with Lisa
// (lib/features/voice/audio_io.dart, channel com.councilgpt.os/voice_audio).
//
// One AVAudioEngine does both: the input node runs Apple's voice processing
// (echo cancellation, noise suppression, gain), and Lisa's voice plays from a
// player node on the same engine, so the echo canceller hears exactly what
// the speaker plays and removes it from the microphone, and her voice is not
// ducked the way a second, separate audio unit would be. The session is
// playAndRecord in voice-chat mode, out of the loudspeaker by default, with
// Bluetooth headsets allowed. The `audio` background mode keeps it running
// with the screen locked.
//
// Microphone audio goes to Dart as PCM16 16 kHz mono bytes on the event
// channel; Lisa's PCM16 24 kHz mono arrives through `play`. Control events
// (interruption, route change, no echo cancellation, failure) are maps on
// the same event channel.
//
// Everything here runs on the main thread except the input tap, which runs
// on the audio thread and only touches the converter under `converterLock`.
final class VoiceAudio: NSObject, FlutterStreamHandler {
  private let methods: FlutterMethodChannel
  private let events: FlutterEventChannel
  private var sink: FlutterEventSink?

  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var observers: [NSObjectProtocol] = []
  private var running = false

  /// The audio session was made active by `start`, so `stop` gives it back (also after a failed start).
  private var sessionActive = false

  private let converterLock = NSLock()
  private var converter: AVAudioConverter?

  private let micFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
  private let speechFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!

  init(messenger: FlutterBinaryMessenger) {
    methods = FlutterMethodChannel(name: "com.councilgpt.os/voice_audio", binaryMessenger: messenger)
    events = FlutterEventChannel(name: "com.councilgpt.os/voice_audio/events", binaryMessenger: messenger)
    super.init()
    methods.setMethodCallHandler { [weak self] call, result in self?.handle(call, result) }
    events.setStreamHandler(self)
  }

  func onListen(withArguments arguments: Any?, eventSink events: @escaping FlutterEventSink) -> FlutterError? {
    sink = events
    return nil
  }

  func onCancel(withArguments arguments: Any?) -> FlutterError? {
    sink = nil
    return nil
  }

  private func emit(_ value: Any) {
    if Thread.isMainThread {
      sink?(value)
    } else {
      DispatchQueue.main.async { [weak self] in self?.sink?(value) }
    }
  }

  private func handle(_ call: FlutterMethodCall, _ result: @escaping FlutterResult) {
    switch call.method {
    case "start":
      do {
        try start()
        result(nil)
      } catch {
        stop()
        result(FlutterError(code: "voice_audio", message: error.localizedDescription, details: nil))
      }
    case "play":
      if let data = call.arguments as? FlutterStandardTypedData { play(data.data) }
      result(nil)
    case "flush":
      flush()
      result(nil)
    case "speaker":
      setSpeaker((call.arguments as? Bool) ?? true)
      result(nil)
    case "stop":
      stop()
      result(nil)
    case "openSettings":
      if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  // MARK: - Starting and stopping

  private func start() throws {
    if running { return }
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetooth])
    try session.setActive(true)
    sessionActive = true

    let engine = AVAudioEngine()
    let input = engine.inputNode
    do {
      try input.setVoiceProcessingEnabled(true)
    } catch {
      // Without it the microphone hears Lisa on the loudspeaker: Dart suggests headphones.
      emit(["type": "noEchoCancellation"])
    }
    if #available(iOS 17.0, *) {
      // Other apps' audio (music) dips only a little while Lisa listens.
      input.voiceProcessingOtherAudioDuckingConfiguration = AVAudioVoiceProcessingOtherAudioDuckingConfiguration(
        enableAdvancedDucking: false, duckingLevel: .min)
    }
    let player = AVAudioPlayerNode()
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: speechFormat)
    self.engine = engine
    self.player = player

    try installTap(on: engine)
    engine.prepare()
    try engine.start()
    player.play()
    running = true
    observe(session, engine)
    emit(["type": "route", "route": currentRoute()])
  }

  /// (Re)installs the microphone tap for the input's current format: it
  /// changes when a Bluetooth headset (HFP, 8 or 16 kHz) comes or goes.
  private func installTap(on engine: AVAudioEngine) throws {
    let input = engine.inputNode
    input.removeTap(onBus: 0)
    let hardware = input.outputFormat(forBus: 0)
    guard hardware.sampleRate > 0, hardware.channelCount > 0, let fresh = AVAudioConverter(from: hardware, to: micFormat) else {
      throw NSError(domain: "voice_audio", code: 1, userInfo: [NSLocalizedDescriptionKey: "No microphone input."])
    }
    converterLock.lock()
    converter = fresh
    converterLock.unlock()
    input.installTap(onBus: 0, bufferSize: 2048, format: hardware) { [weak self] buffer, _ in
      self?.capture(buffer)
    }
  }

  private func stop() {
    for o in observers { NotificationCenter.default.removeObserver(o) }
    observers.removeAll()
    if let engine = engine {
      engine.inputNode.removeTap(onBus: 0)
      if engine.isRunning { player?.stop() }
      engine.stop()
    }
    engine = nil
    player = nil
    converterLock.lock()
    converter = nil
    converterLock.unlock()
    if sessionActive {
      try? AVAudioSession.sharedInstance().overrideOutputAudioPort(.none)
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    sessionActive = false
    running = false
  }

  private func observe(_ session: AVAudioSession, _ engine: AVAudioEngine) {
    let center = NotificationCenter.default
    // A phone call, Siri or another app took the audio (the engine is already
    // stopped): Dart ends the conversation and calls stop.
    observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: .main) { [weak self] note in
      guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
      self?.emit(["type": "interrupted"])
    })
    observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: .main) { [weak self] _ in
      guard let self = self else { return }
      self.emit(["type": "route", "route": self.currentRoute()])
    })
    // A headset coming or going reconfigures the engine and stops it: a new
    // tap for the new input format, then start again.
    observers.append(center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
      guard let self = self, self.running, let engine = self.engine else { return }
      do {
        try self.installTap(on: engine)
        engine.prepare()
        try engine.start()
        self.player?.play()
        self.emit(["type": "route", "route": self.currentRoute()])
      } catch {
        self.emit(["type": "failed", "message": error.localizedDescription])
      }
    })
    observers.append(center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: .main) { [weak self] _ in
      self?.emit(["type": "failed", "message": "The phone's audio restarted."])
    })
  }

  // MARK: - Microphone (audio thread)

  private func capture(_ buffer: AVAudioPCMBuffer) {
    converterLock.lock()
    defer { converterLock.unlock() }
    // A tap for an older input format can still deliver a buffer or two.
    guard let converter = converter, converter.inputFormat == buffer.format else { return }
    let ratio = micFormat.sampleRate / buffer.format.sampleRate
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
    guard let out = AVAudioPCMBuffer(pcmFormat: micFormat, frameCapacity: capacity) else { return }
    var fed = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if fed {
        status.pointee = .noDataNow
        return nil
      }
      fed = true
      status.pointee = .haveData
      return buffer
    }
    guard error == nil, out.frameLength > 0, let channel = out.int16ChannelData else { return }
    let data = Data(bytes: channel[0], count: Int(out.frameLength) * MemoryLayout<Int16>.size)
    emit(FlutterStandardTypedData(bytes: data))
  }

  // MARK: - Lisa's voice

  /// A player node may only play while its engine runs (otherwise AVFoundation
  /// raises an Objective-C exception): after an interruption it does not.
  private var playable: AVAudioPlayerNode? {
    guard running, let engine = engine, engine.isRunning else { return nil }
    return player
  }

  private func play(_ data: Data) {
    guard let player = playable else { return }
    let samples = data.count / MemoryLayout<Int16>.size
    guard samples > 0, let buffer = AVAudioPCMBuffer(pcmFormat: speechFormat, frameCapacity: AVAudioFrameCount(samples)),
          let out = buffer.floatChannelData?[0] else { return }
    buffer.frameLength = AVAudioFrameCount(samples)
    data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
      for i in 0..<samples {
        let v = raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self)
        out[i] = Float(Int16(littleEndian: v)) / 32768
      }
    }
    player.scheduleBuffer(buffer, completionHandler: nil)
    if !player.isPlaying { player.play() }
  }

  /// The lawyer spoke over Lisa: drop everything queued.
  private func flush() {
    guard let player = playable else { return }
    player.stop()
    player.play()
  }

  /// Loudspeaker or earpiece. "Default to speaker" has to go for the earpiece
  /// to be used at all; a Bluetooth headset or headphones still win while connected.
  private func setSpeaker(_ on: Bool) {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playAndRecord, mode: .voiceChat, options: on ? [.defaultToSpeaker, .allowBluetooth] : [.allowBluetooth])
    try? session.overrideOutputAudioPort(on ? .speaker : .none)
    emit(["type": "route", "route": currentRoute()])
  }

  private func currentRoute() -> String {
    switch AVAudioSession.sharedInstance().currentRoute.outputs.first?.portType {
    case .builtInSpeaker?: return "speaker"
    case .builtInReceiver?: return "receiver"
    case .bluetoothHFP?, .bluetoothA2DP?, .bluetoothLE?: return "bluetooth"
    case .headphones?, .usbAudio?, .carAudio?: return "headphones"
    default: return "unknown"
    }
  }
}
