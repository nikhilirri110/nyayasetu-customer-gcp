import Flutter
import UIKit

// The app's bottom bar on iOS 26 and later, drawn by UIKit so it is real
// Liquid Glass: a UITabBar with the four tabs and, at its trailing end, Lisa as
// a separate circular glass button (the place iOS 26 gives the search tab).
// Hosted by Dart's `NativeTabBar` (lib/app/native_tab_bar.dart) as a platform
// view at the bottom of the signed-in shell; screens pushed over the shell and
// Flutter sheets and dialogs are drawn above it by Flutter.
//
// Creation arguments and `update`:
//   {tabs: [{title, symbol, selectedSymbol}], selected: Int (-1 for none),
//    badges: [Int], lisaLabel, lisaHint, bottomInset: Double}
// Calls to Dart on the view's channel (`com.councilgpt.os/tab_bar/<id>`):
//   select(index), lisa, lisaLong
final class NativeTabBarFactory: NSObject, FlutterPlatformViewFactory {
  static let viewType = "com.councilgpt.os/tab_bar"

  private let messenger: FlutterBinaryMessenger

  init(messenger: FlutterBinaryMessenger) {
    self.messenger = messenger
    super.init()
  }

  func createArgsCodec() -> FlutterMessageCodec & NSObjectProtocol { FlutterStandardMessageCodec.sharedInstance() }

  func create(withFrame frame: CGRect, viewIdentifier viewId: Int64, arguments args: Any?) -> FlutterPlatformView {
    NativeTabBarView(frame: frame, viewId: viewId, args: args as? [String: Any] ?? [:], messenger: messenger)
  }
}

final class NativeTabBarView: NSObject, FlutterPlatformView, UITabBarDelegate {
  private let container: TabBarContainer
  private let channel: FlutterMethodChannel

  init(frame: CGRect, viewId: Int64, args: [String: Any], messenger: FlutterBinaryMessenger) {
    container = TabBarContainer(frame: frame)
    channel = FlutterMethodChannel(name: "\(NativeTabBarFactory.viewType)/\(viewId)", binaryMessenger: messenger)
    super.init()
    container.bar.delegate = self
    container.onLisa = { [weak self] in self?.channel.invokeMethod("lisa", arguments: nil) }
    container.onLisaLong = { [weak self] in self?.channel.invokeMethod("lisaLong", arguments: nil) }
    container.apply(args)
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self else { return result(nil) }
      if call.method == "update", let a = call.arguments as? [String: Any] {
        self.container.apply(a)
        result(nil)
      } else {
        result(FlutterMethodNotImplemented)
      }
    }
  }

  func view() -> UIView { container }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    guard let index = tabBar.items?.firstIndex(of: item) else { return }
    // Dart owns the selection: it answers with `update` (a tab that only
    // pushes a page, or the same tab tapped again, keeps its own state).
    channel.invokeMethod("select", arguments: index)
  }
}

/// The bar and the Lisa button, laid out over the bottom of the screen. Only
/// the bar and the button take touches; the clear rest of the view lets them
/// through to nothing (Flutter never sends a touch here that is not on them,
/// since the view's own frame is just the bar's strip).
final class TabBarContainer: UIView {
  let bar = UITabBar()
  /// Lisa's circle: the same glass as the bar (UIGlassEffect on iOS 26), with
  /// a plain button inside it carrying the mark.
  let lisaGlass: UIVisualEffectView
  let lisa = UIButton(type: .system)
  var onLisa: (() -> Void)?
  var onLisaLong: (() -> Void)?

  private var bottomInset: CGFloat = 0
  private var signature = ""

  /// Between the bar's capsule and Lisa's circle.
  static let gap: CGFloat = 8

  /// Clear room above the capsule, so its soft shadow is not cut off.
  static let shadowRoom: CGFloat = 6

  override init(frame: CGRect) {
    if #available(iOS 26.0, *) {
      let glass = UIGlassEffect(style: .regular)
      glass.isInteractive = true
      lisaGlass = UIVisualEffectView(effect: glass)
    } else {
      lisaGlass = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
    }
    super.init(frame: frame)
    backgroundColor = .clear
    // Nothing may draw outside the strip: Flutter draws its sheets and pages
    // over the strip's own rect only, so a glass shadow spilling above it
    // would show through them.
    clipsToBounds = true
    addSubview(bar)
    addSubview(lisaGlass)
    lisaGlass.clipsToBounds = true
    lisaGlass.contentView.addSubview(lisa)
    lisa.addAction(UIAction { [weak self] _ in
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      self?.onLisa?()
    }, for: .primaryActionTriggered)
    let long = UILongPressGestureRecognizer(target: self, action: #selector(longPress(_:)))
    lisa.addGestureRecognizer(long)
    lisa.showsLargeContentViewer = true
    lisa.addInteraction(UILargeContentViewerInteraction())
    refreshMark()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("not used") }

  @objc private func longPress(_ g: UILongPressGestureRecognizer) {
    guard g.state == .began else { return }
    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    onLisaLong?()
  }

  func apply(_ args: [String: Any]) {
    bottomInset = CGFloat((args["bottomInset"] as? NSNumber)?.doubleValue ?? 0)
    let tabs = args["tabs"] as? [[String: Any]] ?? []
    // Rebuild the items only when the tabs themselves change (the fourth tab
    // follows the firm's switches); otherwise keep them, so the selection
    // animates.
    let sig = tabs.map { "\($0["title"] ?? "")|\($0["symbol"] ?? "")" }.joined(separator: ",")
    if sig != signature {
      signature = sig
      bar.items = tabs.enumerated().map { i, t in
        let item = UITabBarItem(
          title: t["title"] as? String,
          image: UIImage(systemName: t["symbol"] as? String ?? "circle"),
          selectedImage: UIImage(systemName: t["selectedSymbol"] as? String ?? t["symbol"] as? String ?? "circle"))
        item.tag = i
        return item
      }
    }
    let badges = args["badges"] as? [NSNumber] ?? []
    for (i, item) in (bar.items ?? []).enumerated() {
      let n = i < badges.count ? badges[i].intValue : 0
      item.badgeValue = n > 0 ? (n > 99 ? "99+" : "\(n)") : nil
      item.accessibilityValue = n > 0 ? "\(n) waiting" : nil
    }
    let selected = (args["selected"] as? NSNumber)?.intValue ?? -1
    let items = bar.items ?? []
    bar.selectedItem = selected >= 0 && selected < items.count ? items[selected] : nil
    if let tint = NativeUi.tint(args) { bar.tintColor = tint }
    lisa.accessibilityLabel = args["lisaLabel"] as? String ?? "Ask Lisa"
    lisa.accessibilityHint = args["lisaHint"] as? String
    lisa.largeContentTitle = lisa.accessibilityLabel
    lisa.largeContentImage = lisa.image(for: .normal)
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // The bar fills the strip and lays out its own glass capsule over the
    // home indicator from its safe area, as UIKit's tab bar does at the
    // bottom of a screen. Lisa's circle is as tall as that capsule, keeps
    // the capsule's margin from the screen's edge, and sits a small gap
    // after it (Apple's search-tab layout).
    let top = TabBarContainer.shadowRoom
    bar.frame = CGRect(x: 0, y: top, width: bounds.width - 90, height: bounds.height - top)
    bar.layoutIfNeeded()
    guard let platter = TabBarContainer.platterFrame(in: bar) else {
      lisaGlass.isHidden = true
      bar.frame = bounds.inset(by: UIEdgeInsets(top: top, left: 0, bottom: 0, right: 0))
      return
    }
    lisaGlass.isHidden = false
    let d = platter.height
    let margin = platter.minX
    let circleX = bounds.width - margin - d
    let barWidth = circleX - TabBarContainer.gap + margin
    if abs(bar.frame.width - barWidth) > 0.5 {
      bar.frame = CGRect(x: 0, y: top, width: barWidth, height: bounds.height - top)
      bar.layoutIfNeeded()
    }
    let p = TabBarContainer.platterFrame(in: bar) ?? platter
    lisaGlass.frame = CGRect(x: circleX, y: top + p.minY, width: d, height: d)
    lisaGlass.layer.cornerRadius = d / 2
    if #available(iOS 26.0, *) { lisaGlass.cornerConfiguration = .capsule() }
    lisa.frame = lisaGlass.bounds
  }

  /// The tab bar's own glass capsule: the widest subview drawn inside it
  /// that is at least a row tall.
  static func platterFrame(in bar: UITabBar) -> CGRect? {
    let candidates = bar.subviews.filter { $0.frame.width > bar.bounds.width * 0.5 && $0.frame.height >= 44 && $0.frame.height < bar.bounds.height + 1 }
    return candidates.min { $0.frame.height < $1.frame.height }?.frame
  }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if previous?.userInterfaceStyle != traitCollection.userInterfaceStyle { refreshMark() }
  }

  /// Lisa's mark (lib/ui/lisa_mark.dart): the broken L in the label colour and
  /// the brass diamond.
  private func refreshMark() {
    let dark = traitCollection.userInterfaceStyle == .dark
    let size = CGSize(width: 30, height: 30)
    let ink = UIColor.label.resolvedColor(with: traitCollection).withAlphaComponent(0.9)
    let accent = dark ? UIColor(red: 0xEB / 255, green: 0xB3 / 255, blue: 0x53 / 255, alpha: 1)
      : UIColor(red: 0xC8 / 255, green: 0x80 / 255, blue: 0x0D / 255, alpha: 1)
    let image = UIGraphicsImageRenderer(size: size).image { ctx in
      let c = ctx.cgContext
      c.scaleBy(x: size.width / 100, y: size.height / 100)
      c.translateBy(x: 50, y: 50)
      c.scaleBy(x: 1.12, y: 1.12)
      c.translateBy(x: -51, y: -49.5)
      ink.setFill()
      c.fill(CGRect(x: 30, y: 13, width: 13, height: 35))
      c.fill(CGRect(x: 30, y: 73, width: 43, height: 13))
      accent.setFill()
      c.move(to: CGPoint(x: 36.5, y: 52))
      c.addLine(to: CGPoint(x: 44, y: 59.5))
      c.addLine(to: CGPoint(x: 36.5, y: 67))
      c.addLine(to: CGPoint(x: 29, y: 59.5))
      c.closePath()
      c.fillPath()
    }.withRenderingMode(.alwaysOriginal)
    lisa.setImage(image, for: .normal)
    lisa.largeContentImage = image
  }
}
