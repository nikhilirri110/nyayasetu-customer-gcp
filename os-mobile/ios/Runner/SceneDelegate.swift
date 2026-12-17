import Flutter
import UIKit

class SceneDelegate: FlutterSceneDelegate {
  // The app switcher takes its picture when the scene stops being active. A
  // blur laid over the window at that moment is what the picture shows, so no
  // matter, client or email is readable there. Flutter draws its own cover too
  // (lib/app/lock_gate.dart); this one is the one the snapshot is sure to catch.
  private var privacyCover: UIVisualEffectView?

  override func sceneWillResignActive(_ scene: UIScene) {
    if let window = (scene as? UIWindowScene)?.windows.first(where: { $0.isKeyWindow }) ?? window, privacyCover == nil {
      let cover = UIVisualEffectView(effect: UIBlurEffect(style: .systemThickMaterial))
      cover.frame = window.bounds
      cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      window.addSubview(cover)
      privacyCover = cover
    }
    super.sceneWillResignActive(scene)
  }

  override func sceneDidBecomeActive(_ scene: UIScene) {
    privacyCover?.removeFromSuperview()
    privacyCover = nil
    super.sceneDidBecomeActive(scene)
  }
}
