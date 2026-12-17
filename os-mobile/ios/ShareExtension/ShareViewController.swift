import UIKit
import UniformTypeIdentifiers

/// "CouncilGPT" in the share sheet (Files, Photos, Mail, Outlook...).
///
/// It only hands the files over: each one is copied into the app group's
/// `share/` folder, the list is written where `receive_sharing_intent` reads it
/// (key `ShareKey` in the group's defaults, same JSON as the plugin's own
/// controller), and CouncilGPT is opened with `ShareMedia-<app id>:share`. The
/// app checks each file, asks which matter it goes to, uploads it and deletes
/// the copy. Nothing here signs in or touches the network.
///
/// Why not the plugin's `RSIShareViewController`: it skips a file it reads as
/// text (a .txt, .csv, .html, .md or .json from Files arrives as a file URL,
/// not a string) without ever finishing, so the share sheet would hang on the
/// very files a matter takes. This controller asks for each item's file.
class ShareViewController: UIViewController {
  private var started = false

  /// `MAX_SOURCE_BYTES` (lib/os/file-types.ts, FileRule in the app). A bigger
  /// file is not copied at all; the app is told its name so it can say why.
  private let maxBytes = 50 * 1024 * 1024

  /// Every folder this share wrote, to take back if the app cannot be opened.
  private var folders: [URL] = []
  private let foldersLock = NSLock()

  private var groupId: String {
    (Bundle.main.object(forInfoDictionaryKey: "AppGroupId") as? String).flatMap { $0.isEmpty ? nil : $0 }
      ?? "group.\(hostBundleId)"
  }

  /// `com.councilgpt.app.ShareExtension` belongs to `com.councilgpt.app`.
  private var hostBundleId: String {
    let id = Bundle.main.bundleIdentifier ?? "com.councilgpt.app.ShareExtension"
    guard let dot = id.lastIndex(of: ".") else { return id }
    return String(id[..<dot])
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    guard !started else { return }
    started = true
    collect { [weak self] files in
      guard let self else { return }
      if files.isEmpty {
        self.discard()
        self.fail("CouncilGPT could not read what was shared. Try sharing the file itself.")
        return
      }
      self.save(files)
      if self.openHost() {
        self.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
      } else {
        // Nothing will pick the copies up: none stay behind.
        self.discard()
        self.fail("CouncilGPT could not be opened. Share again from the app you were in.")
      }
    }
  }

  // MARK: - Copying

  private func collect(_ done: @escaping ([[String: Any]]) -> Void) {
    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    guard
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupId)
    else {
      done([])
      return
    }
    let inbox = container.appendingPathComponent("share", isDirectory: true)
    let group = DispatchGroup()
    let lock = NSLock()
    var found: [(Int, [String: Any])] = []
    for (index, provider) in providers.enumerated() {
      group.enter()
      copy(provider, into: inbox) { entry in
        if let entry {
          lock.lock()
          found.append((index, entry))
          lock.unlock()
        }
        group.leave()
      }
    }
    group.notify(queue: .main) {
      done(found.sorted { $0.0 < $1.0 }.map { $0.1 })
    }
  }

  /// Copies one shared item into its own folder (two files may share a name).
  private func copy(_ provider: NSItemProvider, into inbox: URL, _ done: @escaping ([String: Any]?) -> Void) {
    let folder = inbox.appendingPathComponent(UUID().uuidString, isDirectory: true)
    let fileURL = UTType.fileURL.identifier
    if provider.hasItemConformingToTypeIdentifier(fileURL) {
      provider.loadItem(forTypeIdentifier: fileURL, options: nil) { [weak self] data, _ in
        guard let self, let url = (data as? URL) ?? (data as? Data).flatMap({ URL(dataRepresentation: $0, relativeTo: nil) }) else {
          done(nil)
          return
        }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        done(self.place(url, name: self.name(for: provider, file: url, type: nil), in: folder))
      }
      return
    }
    // Highest fidelity first, as the provider lists them: the PDF before a
    // picture of it, the original photo before a smaller copy.
    guard let type = provider.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: .data) == true }) else {
      done(nil)
      return
    }
    provider.loadFileRepresentation(forTypeIdentifier: type) { [weak self] url, _ in
      // The file exists only until this returns: copy it now.
      guard let self, let url else {
        done(nil)
        return
      }
      done(self.place(url, name: self.name(for: provider, file: url, type: UTType(type)), in: folder))
    }
  }

  /// The name the person saw (Mail and Photos give it as `suggestedName`),
  /// with its extension, which is what the app goes by.
  private func name(for provider: NSItemProvider, file: URL, type: UTType?) -> String {
    var name = provider.suggestedName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if name.isEmpty { name = file.lastPathComponent }
    if (name as NSString).pathExtension.isEmpty {
      let ext = file.pathExtension.isEmpty ? (type?.preferredFilenameExtension ?? "") : file.pathExtension
      if !ext.isEmpty { name += ".\(ext)" }
    }
    name = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
    return name.isEmpty ? "Shared file" : name
  }

  private func place(_ source: URL, name: String, in folder: URL) -> [String: Any]? {
    if let size = try? source.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > maxBytes {
      // Shared as text, which the plugin passes through as it is; the app turns
      // it into "<name> is larger than 50 MB".
      return ["path": "councilgpt-too-large:\(name)", "mimeType": "text/plain", "type": "text"]
    }
    let target = folder.appendingPathComponent(name)
    foldersLock.lock()
    folders.append(folder)
    foldersLock.unlock()
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try FileManager.default.copyItem(at: source, to: target)
    } catch {
      return nil
    }
    let type = UTType(filenameExtension: target.pathExtension)
    return [
      // The plugin expects a decoded file URL and strips the scheme itself.
      "path": target.absoluteString.removingPercentEncoding ?? target.absoluteString,
      "mimeType": type?.preferredMIMEType ?? "application/octet-stream",
      "type": type?.conforms(to: .image) == true ? "image" : "file",
    ]
  }

  // MARK: - Handing over

  private func save(_ files: [[String: Any]]) {
    guard let data = try? JSONSerialization.data(withJSONObject: files) else { return }
    let defaults = UserDefaults(suiteName: groupId)
    defaults?.set(data, forKey: "ShareKey")
    defaults?.removeObject(forKey: "ShareMessageKey")
    defaults?.synchronize()
  }

  /// Opens CouncilGPT. An extension may not call `UIApplication.open` directly;
  /// the app object is reached through the responder chain, as the plugin does.
  private func openHost() -> Bool {
    guard let url = URL(string: "ShareMedia-\(hostBundleId):share") else { return false }
    let selector = NSSelectorFromString("openURL:options:completionHandler:")
    var responder: UIResponder? = self
    while let current = responder {
      if let app = current as? UIApplication, app.responds(to: selector) {
        typealias Open = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, (@convention(block) (Bool) -> Void)?) -> Void
        let open = unsafeBitCast(app.method(for: selector), to: Open.self)
        open(app, selector, url as NSURL, NSDictionary(), nil)
        return true
      }
      responder = current.next
    }
    return false
  }

  private func discard() {
    foldersLock.lock()
    let written = folders
    foldersLock.unlock()
    for folder in written { try? FileManager.default.removeItem(at: folder) }
    let defaults = UserDefaults(suiteName: groupId)
    defaults?.removeObject(forKey: "ShareKey")
    defaults?.synchronize()
  }

  private func fail(_ message: String) {
    let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self] _ in
      self?.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
    })
    present(alert, animated: true)
  }
}
