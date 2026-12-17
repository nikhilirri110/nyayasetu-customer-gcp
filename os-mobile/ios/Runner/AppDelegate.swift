import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    ShareInbox.sweep()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    registerFileProtection(engineBridge.pluginRegistry)
    ShareInbox.register(engineBridge.pluginRegistry)
    BackgroundSend.register(engineBridge.pluginRegistry)
    // Lisa voice's microphone and speaker (VoiceAudio.swift).
    if let messenger = engineBridge.pluginRegistry.registrar(forPlugin: "VoiceAudio")?.messenger() {
      voiceAudio = VoiceAudio(messenger: messenger)
    }
    // Native menus, action sheets, alerts and date pickers (NativeUi.swift).
    if let messenger = engineBridge.pluginRegistry.registrar(forPlugin: "NativeUi")?.messenger() {
      nativeUi = NativeUi(messenger: messenger)
    }
    // The iOS 26 tab bar with Lisa's glass button (NativeTabBar.swift).
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "NativeTabBar") {
      registrar.register(NativeTabBarFactory(messenger: registrar.messenger()), withId: NativeTabBarFactory.viewType)
    }
  }

  private var voiceAudio: VoiceAudio?
  private var nativeUi: NativeUi?

  // Dart's QueryCache asks for each cache file and folder to be protected:
  // readable once the phone has been unlocked after a restart, and kept out of
  // iCloud and device backups.
  private func registerFileProtection(_ registry: FlutterPluginRegistry) {
    guard let messenger = registry.registrar(forPlugin: "FileProtection")?.messenger() else { return }
    let channel = FlutterMethodChannel(name: "com.councilgpt.os/file_protection", binaryMessenger: messenger)
    channel.setMethodCallHandler { call, result in
      guard call.method == "protect", let path = call.arguments as? String else {
        result(FlutterMethodNotImplemented)
        return
      }
      // Two independent steps: one failing must not hide that the other worked.
      var protected = true
      var excluded = true
      do {
        try FileManager.default.setAttributes(
          [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
          ofItemAtPath: path)
      } catch {
        protected = false
      }
      do {
        var url = URL(fileURLWithPath: path)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try url.setResourceValues(values)
      } catch {
        excluded = false
      }
      result(["protected": protected, "excludedFromBackup": excluded])
    }
  }
}

/// Extra time in the background to finish sending a recording after Stop
/// (Dart's listening outbox, `com.councilgpt.os/background_task`). While Lisa
/// listens the `audio` background mode keeps the app running; once the
/// microphone closes, iOS would suspend it within seconds, so `begin` asks for
/// a background task (about 30 seconds) and `end` gives it back when the last
/// piece and the final call are done. If the time runs out, the task ends and
/// the outbox carries on when the app next runs (it is kept on disk).
enum BackgroundSend {
  private static var task: UIBackgroundTaskIdentifier = .invalid

  static func register(_ registry: FlutterPluginRegistry) {
    guard let messenger = registry.registrar(forPlugin: "BackgroundSend")?.messenger() else { return }
    let channel = FlutterMethodChannel(name: "com.councilgpt.os/background_task", binaryMessenger: messenger)
    channel.setMethodCallHandler { call, result in
      switch call.method {
      case "begin":
        begin()
        result(nil)
      case "end":
        end()
        result(nil)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
  }

  private static func begin() {
    guard task == .invalid else { return }
    task = UIApplication.shared.beginBackgroundTask(withName: "Send recording") {
      // Out of time: give it back now, or iOS ends the app.
      end()
    }
  }

  private static func end() {
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}

/// What the share extension leaves in the app group (`share/<uuid>/<file>`
/// and the list under `ShareKey`). The app copies each file out and deletes
/// it as soon as it arrives; this catches what never arrived (the app was not
/// opened, or was closed first), so no privileged document stays there.
enum ShareInbox {
  /// `AppGroupId` in Info.plist (from the `CUSTOM_GROUP_ID` build setting), as
  /// receive_sharing_intent reads it.
  static var groupId: String {
    (Bundle.main.object(forInfoDictionaryKey: "AppGroupId") as? String).flatMap { $0.isEmpty ? nil : $0 }
      ?? "group.\(Bundle.main.bundleIdentifier ?? "com.councilgpt.app")"
  }

  /// On every launch: share folders older than ten minutes go. Newer ones may
  /// belong to the share that is opening the app right now.
  static func sweep() {
    DispatchQueue.global(qos: .utility).async {
      let fm = FileManager.default
      guard let inbox = fm.containerURL(forSecurityApplicationGroupIdentifier: groupId)?
        .appendingPathComponent("share", isDirectory: true),
        let entries = try? fm.contentsOfDirectory(at: inbox, includingPropertiesForKeys: [.creationDateKey, .contentModificationDateKey])
      else { return }
      let cutoff = Date().addingTimeInterval(-10 * 60)
      for entry in entries {
        let values = try? entry.resourceValues(forKeys: [.creationDateKey, .contentModificationDateKey])
        let when = values?.contentModificationDate ?? values?.creationDate ?? .distantPast
        if when < cutoff { try? fm.removeItem(at: entry) }
      }
      // `ShareKey` is deliberately left alone here. This runs on a background
      // queue at launch and cannot know whether the plugin has read the list yet:
      // on a cold start from the share sheet the list is the fresh share's, read
      // only when the scene connects. Dart clears it (`clear` below) right after
      // taking what the plugin read, on every launch and after every share, so a
      // stale list never outlives the next launch and a fresh one is never lost.
    }
  }

  /// `clear`: Dart has taken the share; the list of what was shared goes too.
  static func register(_ registry: FlutterPluginRegistry) {
    guard let messenger = registry.registrar(forPlugin: "ShareInbox")?.messenger() else { return }
    let channel = FlutterMethodChannel(name: "com.councilgpt.os/share_inbox", binaryMessenger: messenger)
    channel.setMethodCallHandler { call, result in
      guard call.method == "clear" else {
        result(FlutterMethodNotImplemented)
        return
      }
      let defaults = UserDefaults(suiteName: groupId)
      defaults?.removeObject(forKey: "ShareKey")
      defaults?.removeObject(forKey: "ShareMessageKey")
      result(nil)
    }
  }
}
