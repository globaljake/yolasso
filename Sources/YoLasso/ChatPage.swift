import Foundation

// The chat's page keeps current the way the iPhone app's does: helpers/web-bundle.mjs fetches a newer signed bundle from
// yolasso.app/phone into Application Support/Yo Lasso/web, checks its signature and every file, and the page server serves it
// from the next page load. At start (after a minute) and every 3 hours; nothing is asked or shown.
@MainActor enum ChatPage {
  static let every: TimeInterval = 3 * 3600
  private static var timer: Timer?, running: Run?
  static func start() {
    DispatchQueue.main.asyncAfter(deadline: .now() + 60) { MainActor.assumeIsolated { check() } }
    timer = Timer.scheduledTimer(withTimeInterval: every, repeats: true) { _ in MainActor.assumeIsolated { check() } }
  }
  static func check() {
    guard running == nil else { return }
    running = Run(Paths.node, [Paths.helper("web-bundle.mjs")], line: { log("chat page: \($0)") }) { _ in running = nil }
  }
}
