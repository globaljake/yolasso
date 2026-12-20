import AppKit
import WebKit

private final class Panel: NSPanel { override var canBecomeKey: Bool { true } }
private final class Page: WKWebView { override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true } }

// The floating bar: one window, made once and kept hidden, showing Resources/bar.html. It never takes the keyboard from
// your app, except when opened for typing.
@MainActor final class Bar: NSObject, WKScriptMessageHandler {
  var message: ([String: Any]) -> Void = { _ in }, swipedAway: () -> Void = {}
  private(set) var visible = false
  var hasKeyboard: Bool { panel.isKeyWindow }
  private let panel: NSPanel, page: WKWebView
  private var height = 46.0, swipe: Swipe?

  private let width = 460.0, margin = 12.0
  private let pad = 24.0      // clear space around the card for its shadow (same number in bar.html)

  override init() {
    panel = Panel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    let conf = WKWebViewConfiguration()
    page = Page(frame: .zero, configuration: conf)
    super.init()
    conf.userContentController.add(self, name: "voice")
    page.setValue(false, forKey: "drawsBackground")
    panel.contentView = page
    panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = false
    panel.hidesOnDeactivate = false; panel.becomesKeyOnlyIfNeeded = true; panel.isReleasedWhenClosed = false
    panel.level = .popUpMenu
    panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary]
    let first = ["compact": Settings.compact, "hint": "Hold \(Settings.key.title) to talk"] as [String: Any]
    let html = (try? String(contentsOf: Bundle.main.url(forResource: "bar", withExtension: "html")!, encoding: .utf8)) ?? ""
    page.loadHTMLString(html.replacingOccurrences(of: "__INIT__", with: Bar.json(first)), baseURL: nil)
    place()
  }

  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let b = m.body as? [String: Any] else { return }
    func num(_ k: String, _ d: [String: Any]? = nil) -> Double { ((d ?? b)[k] as? NSNumber)?.doubleValue ?? 0 }
    if b["h"] != nil { height = num("h"); place() }
    if let d = b["drag"] as? [String: Any] { panel.setFrameOrigin(.init(x: panel.frame.minX + num("dx", d), y: panel.frame.minY - num("dy", d))) }
    if b["dragEnd"] != nil { Settings.pos = CGPoint(x: panel.frame.minX + pad, y: top - panel.frame.maxY + pad) }
    switch b["swipe"] as? String {
    case "move": moveSwipe(.init(x: num("x"), y: num("y")))
    case "out": endSwipe(out: .init(x: num("vx"), y: num("vy")))
    case "back": endSwipe(out: nil)
    default: break
    }
    message(b)
  }

  // ---- calling the page ----

  static func json(_ v: Any) -> String {
    (try? JSONSerialization.data(withJSONObject: v, options: [.fragmentsAllowed])).map { String(decoding: $0, as: UTF8.self) } ?? "null"
  }
  func ui(_ fn: String, _ arg: Any? = nil) { page.evaluateJavaScript("ui.\(fn)(\(arg.map(Bar.json) ?? ""))") }
  func value(_ got: @escaping (String) -> Void) { page.evaluateJavaScript("ui.value()") { v, _ in got(v as? String ?? "") } }
  func picture(_ got: @escaping (NSImage?) -> Void) { page.takeSnapshot(with: nil) { i, _ in got(i) } }

  // ---- where it is ----

  private var top: Double { Double(NSScreen.screens.first?.frame.maxY ?? 0) }   // screen heights count up from the bottom; ours count down
  private func place() {
    guard swipe == nil, let screen = NSScreen.screens.first else { return }   // mid-swipe it is off its spot; it lands at the new size
    let h = min(max(44, height), 620), v = screen.visibleFrame
    let p = Settings.pos ?? CGPoint(x: v.maxX - width - margin, y: top - v.maxY + margin)
    panel.setFrame(.init(x: p.x - pad, y: top - p.y - h - pad, width: width + 2 * pad, height: h + 2 * pad), display: true)
  }
  func show() { cancelSwipe(); panel.alphaValue = 1; panel.orderFrontRegardless(); visible = true }
  func hide() { panel.orderOut(nil); visible = false }
  func takeKeyboard() { panel.makeKeyAndOrderFront(nil); panel.makeFirstResponder(page) }
  // Hiding the window for an instant hands the keyboard back to the app you were in.
  func giveKeyboardBack() { if panel.isKeyWindow { panel.orderOut(nil); if visible { panel.orderFrontRegardless() } } }
  var mouseOver: Bool { panel.frame.insetBy(dx: pad, dy: pad).contains(NSEvent.mouseLocation) }

  // ---- two-finger swipe: the window follows the fingers, then flies off at their speed or springs back ----

  private struct Swipe { var home: CGPoint, by = CGPoint.zero, timer: Timer? = nil, leaving = false }

  private func move(_ d: CGPoint, _ alpha: Double) {
    guard let s = swipe else { return }
    swipe?.by = d
    panel.setFrameOrigin(.init(x: s.home.x + d.x, y: s.home.y - d.y)); panel.alphaValue = alpha
  }
  private func moveSwipe(_ d: CGPoint) {
    if swipe == nil { guard visible else { return }; swipe = Swipe(home: panel.frame.origin) }
    guard swipe?.leaving == false else { return }
    swipe?.timer?.invalidate(); swipe?.timer = nil
    move(d, 1 - hypot(d.x, d.y) / 300)
  }
  private func endSwipe(out v: CGPoint?) {
    if swipe == nil { guard visible, v != nil else { return }; swipe = Swipe(home: panel.frame.origin) }
    guard let s = swipe, !s.leaving else { return }
    s.timer?.invalidate(); swipe?.leaving = v != nil
    let from = s.by, alpha = panel.alphaValue, began = ProcessInfo.processInfo.systemUptime
    var secs = 0.18, speed = CGPoint.zero
    if let v {   // px per ms -> px per second, within limits so it is never sluggish or a blink
      let was = max(0.01, hypot(v.x, v.y)), now = min(max(was, 0.8), 3.5) * 1000
      speed = .init(x: v.x / was * now, y: v.y / was * now); secs = min(0.34, max(0.16, 340 / now))
    }
    let timer = Timer(timeInterval: 1 / 120, repeats: true) { [weak self] _ in MainActor.assumeIsolated {
      guard let self else { return }
      let t = min(ProcessInfo.processInfo.systemUptime - began, secs), k = t / secs
      if v != nil { self.move(.init(x: from.x + speed.x * t, y: from.y + speed.y * t), alpha * (1 - k)) }
      else { let e = pow(1 - k, 3); self.move(.init(x: from.x * e, y: from.y * e), 1 - (1 - alpha) * e) }
      guard k >= 1 else { return }
      if v != nil { self.swipedAway() }
      self.cancelSwipe()
    } }
    RunLoop.main.add(timer, forMode: .common); swipe?.timer = timer
  }
  private func cancelSwipe() {
    guard let s = swipe else { return }
    s.timer?.invalidate(); swipe = nil; panel.alphaValue = 1; place()
  }
}
