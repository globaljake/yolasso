import AppKit

// The Orb style of the quick bar (0.8.8, concept B), beside the Spotlight bar: Settings > General > Style. The same bar, its page
// and its gestures; only where and how it shows differs. Two things of its own, both drawn by Core Animation, neither ever
// taking the keyboard or bringing the app forward:
//   OrbDot  a small dot at the bottom right of the main screen, at rest too: how it is (idle, working, needs you). Bigger while
//           the card is up, with the lasso on it; it swells with your voice, and wears a lock while you talk hands-free. A click on
//           it opens the card for typing, as a tap of the talk key does.
//   Glow    while you talk, the edges of every screen glow, wider the louder you are: one see-through window per screen, that
//           clicks go through. With Reduce Motion it stands still and is softer.
// The phone's colours (helpers/sync.js STATES).
enum Hue {
  static func rgb(_ hex: Int, _ a: CGFloat = 1) -> CGColor { CGColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a) }
  static let yellow = rgb(0xffc93c), red = rgb(0xff4d5a), blue = rgb(0x7aa2ff), purple = rgb(0xb18cff), green = rgb(0x3ecf8e), ink = rgb(0x15171e)
}
private var stillMotion: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

// Soft edges: four gradients, opaque at the screen's edge and clear `width` inside it. As a mask, what's under it shows only there.
private final class Edges: CALayer {
  private let sides = (0..<4).map { _ in CAGradientLayer() }
  override init() {
    super.init()
    for (i, g) in sides.enumerated() {
      g.colors = [CGColor(gray: 0, alpha: 1), CGColor(gray: 0, alpha: 0.45), CGColor(gray: 0, alpha: 0)]; g.locations = [0, 0.35, 1]
      g.startPoint = [CGPoint(x: 0.5, y: 1), CGPoint(x: 0.5, y: 0), CGPoint(x: 0, y: 0.5), CGPoint(x: 1, y: 0.5)][i]      // top, bottom, left, right: from the edge inward
      g.endPoint = CGPoint(x: 1 - g.startPoint.x, y: 1 - g.startPoint.y); addSublayer(g)
    }
  }
  override init(layer: Any) { super.init(layer: layer) }
  required init?(coder: NSCoder) { fatalError() }
  var width = 20.0 { didSet { layoutSublayers() } }
  override func layoutSublayers() {
    let b = bounds, w = min(width, b.width / 2, b.height / 2)
    sides[0].frame = CGRect(x: 0, y: b.maxY - w, width: b.width, height: w); sides[1].frame = CGRect(x: 0, y: 0, width: b.width, height: w)
    sides[2].frame = CGRect(x: 0, y: 0, width: w, height: b.height); sides[3].frame = CGRect(x: b.maxX - w, y: 0, width: w, height: b.height)
  }
}

@MainActor final class Glow {
  final class Window: NSWindow { override var canBecomeKey: Bool { false }; override var canBecomeMain: Bool { false } }
  // One screen's glow: the phone's five colours turning around its edges, and a warm haze and a cool one inside them.
  private struct Screen { let window: Window, band: Edges, spin: CAGradientLayer, warm: CALayer, warmEdges: Edges, cool: Edges, coolLayer: CALayer }
  private var all: [Screen] = []
  var windows: [Window] { all.map(\.window) }
  var screens = { NSScreen.screens.map(\.frame) }
  private(set) var on = false
  private var lv = 0.0, shownAt = 0
  var handsFree = false { didSet { if handsFree != oldValue { all.forEach(turn) } } }

  func show(_ yes: Bool) {
    guard yes != on else { return }
    on = yes; shownAt += 1; let n = shownAt
    if yes {
      lv = 0; build(); all.forEach { turn($0); draw($0) }
      for s in all { s.window.alphaValue = 0; s.window.orderFrontRegardless() }
      fade(to: 1, n)
    } else {
      fade(to: 0, n) { [weak self] in guard let self, n == self.shownAt else { return }; self.all.forEach { $0.window.orderOut(nil) } }
    }
  }
  // How loud you are, 0…1 (Ears): the glow follows it, quicker up than down. Not with Reduce Motion.
  func level(_ v: Float) {
    guard on, !stillMotion else { return }
    let v = Double(min(1, max(0, v))); lv += (v - lv) * (v > lv ? 0.55 : 0.18)
    all.forEach(draw)
  }

  private func fade(to a: Double, _ n: Int, then: (() -> Void)? = nil) {
    let began = ProcessInfo.processInfo.systemUptime, from = all.first?.window.alphaValue ?? 0, secs = a > 0 ? 0.35 : 0.3
    let t = Timer(timeInterval: 1 / 60, repeats: true) { [weak self] t in MainActor.assumeIsolated {
      guard let self, n == self.shownAt else { return t.invalidate() }
      let k = min(1, (ProcessInfo.processInfo.systemUptime - began) / secs)
      self.all.forEach { $0.window.alphaValue = from + (a - from) * k }
      if k >= 1 { t.invalidate(); then?() }
    } }
    RunLoop.main.add(t, forMode: .common)
  }
  // A window for each screen there is now; kept while the screens stay the same.
  private func build() {
    let frames = screens()
    guard frames != all.map(\.window.frame) else { return }
    all.forEach { $0.window.orderOut(nil) }
    all = frames.map { f in
      let w = Window(contentRect: f, styleMask: [.borderless], backing: .buffered, defer: false)
      w.isOpaque = false; w.backgroundColor = .clear; w.hasShadow = false; w.ignoresMouseEvents = true; w.isReleasedWhenClosed = false
      w.level = NSWindow.Level(rawValue: NSWindow.Level.popUpMenu.rawValue - 1)      // over the menu bar and the Dock, under the card
      w.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
      w.setFrame(f, display: false)
      let v = NSView(frame: NSRect(origin: .zero, size: f.size)); v.wantsLayer = true; w.contentView = v
      let root = v.layer!, b = root.bounds
      let cool = Edges(), coolLayer = CALayer(); coolLayer.frame = b; coolLayer.backgroundColor = Hue.rgb(0x7a78ff, 0.16); cool.frame = b; coolLayer.mask = cool; root.addSublayer(coolLayer)
      let warmEdges = Edges(), warm = CALayer(); warm.frame = b; warm.backgroundColor = Hue.rgb(0xffaa50); warmEdges.frame = b; warm.mask = warmEdges; root.addSublayer(warm)
      let band = Edges(), ring = CALayer(); ring.frame = b; band.frame = b; ring.mask = band; root.addSublayer(ring)
      let d = hypot(b.width, b.height), spin = CAGradientLayer(); spin.type = .conic
      spin.frame = CGRect(x: b.midX - d / 2, y: b.midY - d / 2, width: d, height: d); spin.startPoint = CGPoint(x: 0.5, y: 0.5); spin.endPoint = CGPoint(x: 0.5, y: 0)
      spin.colors = [Hue.yellow, Hue.red, Hue.purple, Hue.blue, Hue.green, Hue.yellow]; ring.addSublayer(spin)
      return Screen(window: w, band: band, spin: spin, warm: warm, warmEdges: warmEdges, cool: cool, coolLayer: coolLayer)
    }
  }
  // The colours go round once in 4 s, slower (9 s) hands-free, as in the concept; not at all with Reduce Motion.
  private func turn(_ s: Screen) {
    s.spin.removeAnimation(forKey: "turn")
    guard !stillMotion else { return }
    let a = CABasicAnimation(keyPath: "transform.rotation.z"); a.fromValue = 0; a.toValue = -2 * Double.pi; a.duration = handsFree ? 9 : 4; a.repeatCount = .infinity
    s.spin.add(a, forKey: "turn")
  }
  // The concept's numbers: the band 5 + 9 px wide with a 8 + 12 px blur, the warm haze 60 + 90 px at .22 + .3, the cool one 160 + 80 px.
  private func draw(_ s: Screen) {
    let v = stillMotion ? 0.2 : lv
    CATransaction.begin(); CATransaction.setAnimationDuration(0.08); CATransaction.setDisableActions(stillMotion)
    s.band.width = 22 + v * 34; s.band.opacity = Float(stillMotion ? 0.6 : 0.9)
    s.warmEdges.width = 60 + v * 90; s.warm.opacity = Float((stillMotion ? 0.15 : 0.22) + v * 0.3)
    s.cool.width = 160 + v * 80
    CATransaction.commit()
  }
}

// The dot at the bottom right. Its window is small and never takes the keyboard; a click on the dot comes to `click`.
@MainActor final class OrbDot {
  final class Panel: NSPanel { override var canBecomeKey: Bool { false }; override var canBecomeMain: Bool { false } }
  private final class Ball: NSView {
    var click: () -> Void = {}, hovered: (Bool) -> Void = { _ in }, radius: () -> Double = { 7 }
    override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
    override func updateTrackingAreas() { trackingAreas.forEach(removeTrackingArea); addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self)) }
    override func mouseEntered(with _: NSEvent) { hovered(true) }
    override func mouseExited(with _: NSEvent) { hovered(false) }
    func has(_ p: NSPoint) -> Bool { hypot(p.x - bounds.midX, p.y - bounds.midY) <= max(radius(), 10) + 4 }
    override func hitTest(_ p: NSPoint) -> NSView? { has(convert(p, from: superview)) ? self : nil }
    override func mouseDown(with _: NSEvent) {}
    override func mouseUp(with e: NSEvent) { if has(convert(e.locationInWindow, from: nil)) { click() } }
    override func accessibilityPerformPress() -> Bool { click(); return true }
  }
  let panel = Panel(contentRect: NSRect(x: 0, y: 0, width: OrbDot.box, height: OrbDot.box), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
  static let box = 104.0, margin = 20.0, big = 52.0      // the window; the dot's room from the screen's corner; its size while the card is up
  var click: () -> Void = {}
  var corner = { NSScreen.screens.first?.visibleFrame ?? .zero }      // where it sits: the bottom right of this
  private let view = Ball(frame: NSRect(x: 0, y: 0, width: OrbDot.box, height: OrbDot.box))
  private let ball = CALayer(), shine = CAGradientLayer(), mark = CALayer(), lock = CALayer()
  private var hover = false, lv = 0.0
  private(set) var size = 14.0
  // idle | working | needs; up: the card is on the screen; live: you're talking; locked: hands-free.
  var status = "idle" { didSet { if status != oldValue { draw() } } }
  var up = false { didSet { if up != oldValue { draw() } } }
  var live = false { didSet { if live != oldValue { if !live { lv = 0 }; draw() } } }
  var locked = false { didSet { if locked != oldValue { draw() } } }
  var tip = "" { didSet { view.toolTip = tip; view.setAccessibilityHelp(tip) } }
  var visible: Bool { panel.isVisible }

  init() {
    panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = false; panel.isReleasedWhenClosed = false
    panel.hidesOnDeactivate = false; panel.becomesKeyOnlyIfNeeded = true; panel.allowsToolTipsWhenApplicationIsInactive = true
    panel.level = .popUpMenu; panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
    view.wantsLayer = true; panel.contentView = view
    view.setAccessibilityElement(true); view.setAccessibilityRole(.button); view.setAccessibilityLabel("Yo Lasso")
    view.click = { [weak self] in self?.click() }; view.hovered = { [weak self] on in self?.hover = on; self?.draw() }; view.radius = { [weak self] in (self?.size ?? 14) / 2 }
    let root = view.layer!
    ball.shadowColor = .black; ball.shadowOpacity = 0.4; ball.shadowRadius = 5; ball.shadowOffset = CGSize(width: 0, height: -2); root.addSublayer(ball)
    shine.type = .radial; shine.startPoint = CGPoint(x: 0.35, y: 0.7); shine.endPoint = CGPoint(x: 0.85, y: 0.15); shine.colors = [CGColor(gray: 1, alpha: 0.4), CGColor(gray: 1, alpha: 0)]; shine.masksToBounds = true; ball.addSublayer(shine)
    // The lasso on it, in ink: the menu-bar icon, which is a template (its shape in black).
    if let img = Bundle.main.url(forResource: "menubar", withExtension: "png").flatMap(NSImage.init(contentsOf:))?.cgImage(forProposedRect: nil, context: nil, hints: nil) {
      let m = CALayer(); m.contents = img; m.contentsGravity = .resizeAspect; m.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
      mark.backgroundColor = Hue.ink; mark.mask = m; ball.addSublayer(mark)
    }
    // The lock, as in the bar's hands-free chip: on a dark disc with a yellow ring, at the dot's top right.
    lock.backgroundColor = Hue.ink; lock.borderColor = Hue.yellow; lock.borderWidth = 2; lock.cornerRadius = 10; lock.bounds = CGRect(x: 0, y: 0, width: 20, height: 20)
    let shape = CAShapeLayer(), p = CGMutablePath(), k = 10.0 / 12, o = 5.0      // the bar's 12-unit lock, 10 px, in the middle of 20
    p.addRoundedRect(in: CGRect(x: o + 2 * k, y: o + (12 - 11) * k, width: 8 * k, height: 5.8 * k), cornerWidth: 1.3 * k, cornerHeight: 1.3 * k)
    shape.path = p; shape.fillColor = Hue.yellow
    let arc = CAShapeLayer(), a = CGMutablePath(); a.move(to: CGPoint(x: o + 3.8 * k, y: o + 6.6 * k)); a.addLine(to: CGPoint(x: o + 3.8 * k, y: o + 8.1 * k)); a.addArc(center: CGPoint(x: o + 6 * k, y: o + 8.1 * k), radius: 2.2 * k, startAngle: .pi, endAngle: 0, clockwise: true); a.addLine(to: CGPoint(x: o + 8.2 * k, y: o + 6.6 * k))
    arc.path = a; arc.strokeColor = Hue.yellow; arc.fillColor = nil; arc.lineWidth = 1.4 * k; lock.addSublayer(shape); lock.addSublayer(arc); root.addSublayer(lock)
    draw()
  }

  func show(_ yes: Bool) { if yes { place(); panel.orderFrontRegardless() } else { panel.orderOut(nil) } }
  func place() {
    let v = corner(), b = OrbDot.box, m = OrbDot.margin + OrbDot.big / 2      // the dot's middle: as far from the corner as the big dot's
    panel.setFrame(NSRect(x: v.maxX - m - b / 2, y: v.minY + m - b / 2, width: b, height: b), display: false)
  }
  // Swells with your voice while you talk.
  func level(_ v: Float) {
    guard live, !stillMotion else { return }
    let v = Double(min(1, max(0, v))); lv += (v - lv) * (v > lv ? 0.55 : 0.2); draw(quick: true)
  }
  // The concept's sizes: 14 px at rest (55 %, all of it when you point at it), 40 while an agent works or needs you, 52 with the card up.
  private func draw(quick: Bool = false) {
    let busy = status != "idle"
    size = up || live ? OrbDot.big : busy ? 40 : hover ? 18 : 14
    let color = live ? (locked ? Hue.yellow : Hue.red) : status == "working" ? Hue.blue : Hue.yellow
    let scale = live ? 1 + lv * 0.18 : 1
    CATransaction.begin(); CATransaction.setAnimationDuration(quick ? 0.06 : 0.3); CATransaction.setDisableActions(stillMotion && !quick)
    if !quick { CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(controlPoints: 0.2, 1.3, 0.4, 1)) }
    let c = CGPoint(x: OrbDot.box / 2, y: OrbDot.box / 2)
    ball.bounds = CGRect(x: 0, y: 0, width: size, height: size); ball.position = c; ball.cornerRadius = size / 2; ball.backgroundColor = color
    ball.opacity = up || live || busy || hover ? 1 : 0.55
    ball.transform = CATransform3DMakeScale(scale, scale, 1)
    ball.shadowColor = live ? color : .black; ball.shadowOpacity = live ? 0.9 : 0.4; ball.shadowRadius = live ? 10 + lv * 15 : 5
    shine.frame = ball.bounds; shine.cornerRadius = size / 2
    let g = size >= 40 ? size / 2 : 0
    mark.frame = CGRect(x: (size - g) / 2, y: (size - g) / 2, width: g, height: g); mark.mask?.frame = mark.bounds; mark.opacity = g > 0 ? 1 : 0
    lock.position = CGPoint(x: c.x + size / 2 * 0.72 + 2, y: c.y + size / 2 * 0.72 + 2); lock.opacity = live && locked ? 1 : 0
    CATransaction.commit()
    view.setAccessibilityValue(live ? (locked ? "Listening, hands-free" : "Listening") : ["working": "Working", "needs": "Needs you"][status] ?? "Ready")
  }
}
