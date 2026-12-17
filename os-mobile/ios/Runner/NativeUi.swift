import Flutter
import UIKit

// Native iOS presentation for Dart's adaptive layer (lib/core/ui/adaptive/,
// channel com.councilgpt.os/native_ui). Flutter draws every pixel itself, so
// nothing it draws gets the system look (Liquid Glass on iOS 26 and later).
// What UIKit presents does: a pull-down menu, an action sheet, an alert and a
// date or time picker. Dart sends the labels and the tapped element's rect (in
// Flutter logical pixels, which are points in the Flutter view); the choice
// comes back in the call's result, exactly once, also when it is dismissed.
//
// Methods:
//   menu         {rect, title?, items, tint?}            -> item id or nil
//   actionSheet  {rect, title?, message?, items, cancelLabel, tint?} -> item id or nil
//   alert        {title, message?, confirmLabel, cancelLabel, destructive, tint?} -> Bool
//   datePicker   {rect, mode: date|time|dateAndTime, initial, min?, max?, title?,
//                 doneLabel, cancelLabel, tint?}         -> {year, month, day, hour, minute} or nil
//   reduceTransparency                                   -> Bool (Settings > Accessibility)
//   nativeTabBar                                         -> Bool (iOS 26: the UIKit tab bar is used)
// An item is {id, title, symbol?, subtitle?, destructive?, checked?, disabled?}.
// A tint is {light, dark} as ARGB ints.
//
// The menu opens from the Flutter tap with no platform view: a clear UIButton
// carrying the UIMenu is laid over the tapped element for as long as the menu
// is up, and `performPrimaryAction()` opens it (spike 1 in the research note).
// If the menu does not appear (an iOS that does not open primary-action menus
// from code), the same items come up as an action sheet from the same rect.
//
// The presenter is found through the foreground window scene, never the
// deprecated `UIApplication.keyWindow`, and every sheet, popover and menu has a
// source rect, which iPad requires.
final class NativeUi: NSObject {
  static let channelName = "com.councilgpt.os/native_ui"

  private let channel: FlutterMethodChannel
  /// Presentations in flight, kept alive until they report back.
  private var live: [ObjectIdentifier: AnyObject] = [:]

  init(messenger: FlutterBinaryMessenger) {
    channel = FlutterMethodChannel(name: NativeUi.channelName, binaryMessenger: messenger)
    super.init()
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self else { return result(FlutterMethodNotImplemented) }
      self.handle(call, result)
    }
  }

  private func handle(_ call: FlutterMethodCall, _ result: @escaping FlutterResult) {
    let args = call.arguments as? [String: Any] ?? [:]
    switch call.method {
    case "available":
      result(true)
    case "reduceTransparency":
      result(UIAccessibility.isReduceTransparencyEnabled)
    case "nativeTabBar":
      // The UIKit tab bar (NativeTabBar.swift) is Liquid Glass only on iOS 26.
      if #available(iOS 26.0, *) { result(true) } else { result(false) }
    case "menu":
      presentMenu(args, Once(result))
    case "actionSheet":
      presentActionSheet(args, Once(result))
    case "alert":
      presentAlert(args, Once(result))
    case "datePicker":
      presentDatePicker(args, Once(result))
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  // MARK: Where to present

  /// The window of the scene in front: the one the person is looking at.
  private static func window() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene = scenes.first { $0.activationState == .foregroundActive }
      ?? scenes.first { $0.activationState == .foregroundInactive }
      ?? scenes.first
    return scene?.windows.first { $0.isKeyWindow } ?? scene?.windows.first
  }

  /// The Flutter view's controller: rects from Dart are in its view's points.
  private static func flutterController() -> UIViewController? {
    window()?.rootViewController
  }

  /// The controller on top, to present from.
  private static func presenter() -> UIViewController? {
    var top = flutterController()
    while let next = top?.presentedViewController, !next.isBeingDismissed {
      top = next
    }
    return top
  }

  private static func rect(_ args: [String: Any], in view: UIView) -> CGRect {
    guard let r = args["rect"] as? [String: Any] else {
      return CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
    }
    func n(_ k: String) -> CGFloat { CGFloat((r[k] as? NSNumber)?.doubleValue ?? 0) }
    let rect = CGRect(x: n("x"), y: n("y"), width: max(n("w"), 1), height: max(n("h"), 1))
    // Off the view (a stale rect) would put a popover nowhere: fall back to the middle.
    return view.bounds.intersects(rect) ? rect : CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
  }

  static func tint(_ args: [String: Any]) -> UIColor? {
    guard let t = args["tint"] as? [String: Any],
      let light = (t["light"] as? NSNumber)?.uint32Value,
      let dark = (t["dark"] as? NSNumber)?.uint32Value
    else { return nil }
    func color(_ argb: UInt32) -> UIColor {
      UIColor(
        red: CGFloat((argb >> 16) & 0xFF) / 255,
        green: CGFloat((argb >> 8) & 0xFF) / 255,
        blue: CGFloat(argb & 0xFF) / 255,
        alpha: CGFloat((argb >> 24) & 0xFF) / 255)
    }
    return UIColor { $0.userInterfaceStyle == .dark ? color(dark) : color(light) }
  }

  private func keep(_ object: AnyObject) { live[ObjectIdentifier(object)] = object }
  private func release(_ object: AnyObject) { live[ObjectIdentifier(object)] = nil }

  // MARK: Menu

  private struct Item {
    let id: String
    let title: String
    let symbol: String?
    let subtitle: String?
    let destructive: Bool
    let checked: Bool
    let disabled: Bool

    static func list(_ args: [String: Any]) -> [Item] {
      (args["items"] as? [[String: Any]] ?? []).compactMap { m in
        guard let id = m["id"] as? String, let title = m["title"] as? String else { return nil }
        return Item(
          id: id, title: title,
          symbol: (m["symbol"] as? String).flatMap { $0.isEmpty ? nil : $0 },
          subtitle: (m["subtitle"] as? String).flatMap { $0.isEmpty ? nil : $0 },
          destructive: m["destructive"] as? Bool ?? false,
          checked: m["checked"] as? Bool ?? false,
          disabled: m["disabled"] as? Bool ?? false)
      }
    }
  }

  private static func uiMenu(title: String?, items: [Item], pick: @escaping (String) -> Void) -> UIMenu {
    let actions: [UIMenuElement] = items.map { item in
      var attributes: UIMenuElement.Attributes = []
      if item.destructive { attributes.insert(.destructive) }
      if item.disabled { attributes.insert(.disabled) }
      let action = UIAction(
        title: item.title,
        image: item.symbol.flatMap { UIImage(systemName: $0) },
        attributes: attributes,
        state: item.checked ? .on : .off
      ) { _ in pick(item.id) }
      action.subtitle = item.subtitle
      return action
    }
    // A destructive item sits in its own group at the end, as the system menus do.
    let plain = zip(items, actions).filter { !$0.0.destructive }.map { $0.1 }
    let destructive = zip(items, actions).filter { $0.0.destructive }.map { $0.1 }
    var children: [UIMenuElement] = plain
    if !destructive.isEmpty && !plain.isEmpty {
      children = [UIMenu(title: "", options: .displayInline, children: plain),
                  UIMenu(title: "", options: .displayInline, children: destructive)]
    } else if plain.isEmpty {
      children = destructive
    }
    return UIMenu(title: title ?? "", children: children)
  }

  private func presentMenu(_ args: [String: Any], _ done: Once) {
    guard let host = NativeUi.flutterController(), let view = host.view else { return done(nil) }
    // A sheet or alert of ours already up: the menu would open under it. Before
    // iOS 17.4 a primary-action menu cannot be opened from code at all.
    guard host.presentedViewController == nil, #available(iOS 17.4, *) else {
      return presentActionSheet(args, done)
    }
    let items = Item.list(args)
    let rect = NativeUi.rect(args, in: view)
    let anchor = MenuAnchorButton(frame: rect)
    anchor.backgroundColor = .clear
    anchor.isAccessibilityElement = false
    if let tint = NativeUi.tint(args) { anchor.tintColor = tint }
    anchor.menu = NativeUi.uiMenu(title: args["title"] as? String, items: items) { id in done(id) }
    anchor.showsMenuAsPrimaryAction = true
    view.addSubview(anchor)
    keep(anchor)

    var shown = false
    anchor.onShow = { shown = true }
    anchor.onEnd = { [weak self, weak anchor] in
      // The picked action's handler runs around the end of the dismissal; give
      // it a moment so a pick is never reported as a dismissal.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
        done(nil)
        if let anchor {
          anchor.removeFromSuperview()
          self?.release(anchor)
        }
      }
    }
    anchor.performPrimaryAction()
    // Spike 1: does UIKit open a primary-action menu from code? If nothing has
    // appeared shortly after, it did not: use an action sheet from the same rect.
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self, weak anchor] in
      guard let self, let anchor, !shown, !done.finished else { return }
      anchor.removeFromSuperview()
      self.release(anchor)
      self.presentActionSheet(args, done)
    }
  }

  // MARK: Action sheet

  private func presentActionSheet(_ args: [String: Any], _ done: Once) {
    guard let presenter = NativeUi.presenter(), let source = NativeUi.flutterController()?.view else { return done(nil) }
    let title = (args["title"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    let message = (args["message"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    let sheet = UIAlertController(title: title, message: message, preferredStyle: .actionSheet)
    for item in Item.list(args) {
      let action = UIAlertAction(title: item.title, style: item.destructive ? .destructive : .default) { _ in done(item.id) }
      action.isEnabled = !item.disabled
      sheet.addAction(action)
    }
    sheet.addAction(UIAlertAction(title: args["cancelLabel"] as? String ?? "Cancel", style: .cancel) { _ in done(nil) })
    if let tint = NativeUi.tint(args) { sheet.view.tintColor = tint }
    let watcher = DismissWatcher { done(nil) }
    keep(watcher)
    done.onFinish { [weak self] in self?.release(watcher) }
    if let popover = sheet.popoverPresentationController {
      popover.sourceView = source
      popover.sourceRect = NativeUi.rect(args, in: source)
      popover.delegate = watcher
    }
    presenter.present(sheet, animated: true)
  }

  // MARK: Alert

  private func presentAlert(_ args: [String: Any], _ done: Once) {
    guard let presenter = NativeUi.presenter() else { return done(false) }
    let message = (args["message"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    let alert = UIAlertController(title: args["title"] as? String, message: message, preferredStyle: .alert)
    let destructive = args["destructive"] as? Bool ?? false
    alert.addAction(UIAlertAction(title: args["cancelLabel"] as? String ?? "Cancel", style: .cancel) { _ in done(false) })
    let confirm = UIAlertAction(title: args["confirmLabel"] as? String ?? "OK", style: destructive ? .destructive : .default) { _ in done(true) }
    alert.addAction(confirm)
    if !destructive { alert.preferredAction = confirm }
    if let tint = NativeUi.tint(args) { alert.view.tintColor = tint }
    presenter.present(alert, animated: true)
  }

  // MARK: Date and time

  private func presentDatePicker(_ args: [String: Any], _ done: Once) {
    guard let presenter = NativeUi.presenter(), let source = NativeUi.flutterController()?.view else { return done(nil) }
    let mode: UIDatePicker.Mode = switch args["mode"] as? String {
    case "time": .time
    case "dateAndTime": .dateAndTime
    default: .date
    }
    func date(_ key: String) -> Date? {
      guard let c = args[key] as? [String: Any] else { return nil }
      var parts = DateComponents()
      parts.year = (c["year"] as? NSNumber)?.intValue
      parts.month = (c["month"] as? NSNumber)?.intValue
      parts.day = (c["day"] as? NSNumber)?.intValue
      parts.hour = (c["hour"] as? NSNumber)?.intValue ?? 0
      parts.minute = (c["minute"] as? NSNumber)?.intValue ?? 0
      return Calendar.current.date(from: parts)
    }
    let picker = DatePickerController(
      mode: mode,
      initial: date("initial") ?? Date(),
      min: date("min"),
      max: date("max"),
      title: args["title"] as? String,
      doneLabel: args["doneLabel"] as? String ?? "Done",
      cancelLabel: args["cancelLabel"] as? String ?? "Cancel",
      tint: NativeUi.tint(args))
    let nav = UINavigationController(rootViewController: picker)
    let watcher = DismissWatcher { done(nil) }
    keep(watcher)
    done.onFinish { [weak self] in self?.release(watcher) }
    picker.onFinish = { [weak nav] picked in
      if let picked {
        let c = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: picked)
        done(["year": c.year ?? 0, "month": c.month ?? 1, "day": c.day ?? 1, "hour": c.hour ?? 0, "minute": c.minute ?? 0])
      } else {
        done(nil)
      }
      nav?.dismiss(animated: true)
    }
    let size = picker.fittingSize()
    if presenter.traitCollection.horizontalSizeClass == .regular {
      nav.modalPresentationStyle = .popover
      nav.preferredContentSize = size
      nav.popoverPresentationController?.sourceView = source
      nav.popoverPresentationController?.sourceRect = NativeUi.rect(args, in: source)
      nav.popoverPresentationController?.delegate = watcher
    } else {
      nav.modalPresentationStyle = .pageSheet
      if let sheet = nav.sheetPresentationController {
        let height = size.height
        sheet.detents = [.custom(identifier: .init("picker")) { context in min(height, context.maximumDetentValue) }]
        sheet.prefersGrabberVisible = false
        sheet.prefersEdgeAttachedInCompactHeight = true
      }
      nav.presentationController?.delegate = watcher
    }
    presenter.present(nav, animated: true)
  }
}

/// Completes a Flutter result once; later calls are ignored.
final class Once {
  private let result: FlutterResult
  private(set) var finished = false
  private var after: [() -> Void] = []

  init(_ result: @escaping FlutterResult) { self.result = result }

  func callAsFunction(_ value: Any?) {
    guard !finished else { return }
    finished = true
    result(value)
    after.forEach { $0() }
    after = []
  }

  func onFinish(_ f: @escaping () -> Void) { finished ? f() : after.append(f) }
}

/// Reports a sheet or popover dismissed by a swipe or a tap outside it.
private final class DismissWatcher: NSObject, UIPopoverPresentationControllerDelegate, UIAdaptivePresentationControllerDelegate {
  private let dismissed: () -> Void
  init(_ dismissed: @escaping () -> Void) { self.dismissed = dismissed }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { dismissed() }

  // A popover stays a popover on iPhone too when asked for one.
  func adaptivePresentationStyle(for controller: UIPresentationController, traitCollection: UITraitCollection) -> UIModalPresentationStyle {
    controller.presentedViewController is UIAlertController ? .none : controller.presentationStyle
  }
}

/// The invisible button a menu opens from, laid over the Flutter element.
final class MenuAnchorButton: UIButton {
  var onShow: (() -> Void)?
  var onEnd: (() -> Void)?

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willDisplayMenuFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willDisplayMenuFor: configuration, animator: animator)
    onShow?()
  }

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willEndFor configuration: UIContextMenuConfiguration,
    animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
    if let animator {
      animator.addCompletion { [weak self] in self?.onEnd?() }
    } else {
      onEnd?()
    }
  }
}

/// A date or time picker with Cancel and Done, sized to its content: an inline
/// calendar for a date, wheels for a time.
final class DatePickerController: UIViewController {
  var onFinish: ((Date?) -> Void)?

  private let picker = UIDatePicker()
  private let pickerTitle: String?
  private let doneLabel: String
  private let cancelLabel: String
  private let tint: UIColor?

  init(mode: UIDatePicker.Mode, initial: Date, min: Date?, max: Date?, title: String?, doneLabel: String, cancelLabel: String, tint: UIColor?) {
    pickerTitle = title
    self.doneLabel = doneLabel
    self.cancelLabel = cancelLabel
    self.tint = tint
    super.init(nibName: nil, bundle: nil)
    picker.datePickerMode = mode
    picker.preferredDatePickerStyle = mode == .time ? .wheels : .inline
    picker.minimumDate = min
    picker.maximumDate = max
    picker.date = initial
    if let tint { picker.tintColor = tint }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("not used") }

  override func viewDidLoad() {
    super.viewDidLoad()
    // On iOS 26 a partial-height sheet is glass; an opaque background would hide it.
    if #available(iOS 26.0, *) {
      view.backgroundColor = .clear
    } else {
      view.backgroundColor = .systemBackground
    }
    navigationItem.title = pickerTitle
    navigationItem.leftBarButtonItem = UIBarButtonItem(title: cancelLabel, style: .plain, target: self, action: #selector(cancel))
    let done = UIBarButtonItem(title: doneLabel, style: .done, target: self, action: #selector(finish))
    if #available(iOS 26.0, *) { done.style = .prominent }
    // Done in the brand colour, as the calendar's selected day is; Cancel stays plain.
    done.tintColor = tint
    navigationItem.rightBarButtonItem = done
    picker.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(picker)
    NSLayoutConstraint.activate([
      picker.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 4),
      picker.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
      picker.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -12),
    ])
  }

  /// The sheet's height: the picker, the bar above it and room below.
  func fittingSize() -> CGSize {
    let width: CGFloat = 375
    let fit = picker.systemLayoutSizeFitting(
      CGSize(width: width - 24, height: UIView.layoutFittingCompressedSize.height),
      withHorizontalFittingPriority: .required,
      verticalFittingPriority: .fittingSizeLevel)
    return CGSize(width: width, height: fit.height + 56 + 24)
  }

  @objc private func cancel() { onFinish?(nil) }
  @objc private func finish() { onFinish?(picker.date) }
}
