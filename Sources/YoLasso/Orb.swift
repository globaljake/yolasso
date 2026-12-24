import AppKit

// The Orb style of the quick bar (0.8.8, concept B), beside the Spotlight bar: Settings > General > Style. The same bar, its page
// and its gestures; only where and how it shows differs. Two things of its own, both drawn by Core Animation, neither ever
// taking the keyboard or bringing the app forward:
//   OrbDot  a small dot at the bottom right of the main screen, always there: how it is (idle, working, needs you, talking) in
//           its colour and brightness only. Pointed at, it grows into the orb with the lasso on it; it wears a lock while you talk
//           hands-free. A click on it opens the card for typing, as a tap of the talk key does.
//   Glow    while you talk, a soft, faint black vignette at the edges of every screen that swells slowly with your voice (0.8.9's
//           "Soft breath", in black since 0.8.11; GlowLook has its numbers): one see-through window per screen, that clicks go
//           through. Hands-free, it is a little deeper and the darkness drifts slowly round. With Reduce Motion it stands still.
// The phone's colours (helpers/sync.js STATES).
enum Hue {
  static func rgb(_ hex: Int, _ a: CGFloat = 1) -> CGColor { CGColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a) }
  static let yellow = rgb(0xffc93c), red = rgb(0xff4d5a), blue = rgb(0x7aa2ff), purple = rgb(0xb18cff), green = rgb(0x3ecf8e), ink = rgb(0x15171e)
}
private var stillMotion: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
private var moreContrast: Bool { NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast }
private var lessTransparency: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency }

// Soft edges: four gradients, `alphas` at `locations` from the screen's edge to `width` inside it. As a mask, what's under it shows
// only there. The default is a soft inset glow, as CSS's `inset 0 0 blur spread` draws it with the spread about half the blur.
private final class Edges: CALayer {
  private let sides = (0..<4).map { _ in CAGradientLayer() }
  init(alphas: [Double] = GlowLook.falloff, locations: [Double] = GlowLook.falloffAt) {
    super.init()
    for (i, g) in sides.enumerated() {
      g.colors = alphas.map { CGColor(gray: 0, alpha: $0) }; g.locations = locations.map { NSNumber(value: $0) }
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

// The glow's look, all in one place to tune. 0.8.9 is Jake's pick "C · Soft breath": one soft, faint band that swells slowly with
// your voice. 0.8.11 keeps its shape and motion and makes it black: a vignette that darkens the edges, on light and dark
// wallpapers alike. Widths in points; "level" is how loud you are, 0…1, after smoothing.
enum GlowLook {
  static let color = Hue.rgb(0x000000)                    // black (0.8.9–0.8.10: coral rgb(255,140,120))
  static let width = 22.0, widthVoice = 0.15              // the band, as CSS's blur (spread ≈ width / 2.2); it widens 15 % at full voice
  static let opacity = 0.3, opacityRange = 0.5            // opacity = 0.3 × (1 − 0.5 + 0.5 × level): 0.15 at silence, 0.3 at full voice
  static let smoothing = 0.2                              // seconds (a time constant): 8 % a frame at 60 fps, both ways; ~600 ms to settle
  static let fadeIn = 0.2, fadeOut = 0.3                  // the whole glow in and out, eased
  static let stillOpacity = 0.18                          // with Reduce Motion: a static faint vignette at this, no voice, no motion
  static let contrast = 1.4                               // with Increase Contrast: × this, so it still reads over dark screens (0.42 at full voice)
  // With Reduce Transparency the hands-free haze, a second see-through layer, isn't drawn: the band alone.
  // Hands-free: the band breathes 75–100 % over `breath` s, and a wider, deeper darkness inside it, a little heavier on one side,
  // drifts round the edge once in `drift` s. No colour.
  static let haze = Hue.rgb(0x000000), hazeOpacity = 0.6, hazeWidth = 1.6      // black, × the band's opacity; × its width
  static let hazeSides = [1, 0.75, 0.5, 0.75, 1.0]                              // round the edge: deepest on one side, half on the other
  static let breath = 10.0, drift = 20.0
  // How an inset glow fades from the edge: CSS's blurred spread, sampled. The mask is 1.5 × the band's width so the tail fits.
  static let falloff = [0.82, 0.67, 0.5, 0.33, 0.14, 0], falloffAt = [0, 0.15, 0.3, 0.45, 0.67, 1]
  static let hazeFalloff = [0.5, 0.3, 0.16, 0.06, 0], hazeFalloffAt = [0, 0.17, 0.33, 0.55, 1]      // spread 0: half at the very edge
}

@MainActor final class Glow {
  final class Window: NSWindow { override var canBecomeKey: Bool { false }; override var canBecomeMain: Bool { false } }
  // One screen's glow: the band, and the hands-free haze (a turning darkness, masked to the edges).
  private struct Screen { let window: Window, ring: CALayer, band: Edges, hazeLayer: CALayer, haze: Edges, spin: CAGradientLayer }
  private var all: [Screen] = []
  var windows: [Window] { all.map(\.window) }
  var screens = { NSScreen.screens.map(\.frame) }
  private(set) var on = false
  private var lv = 0.0, heardAt = 0.0, shownAt = 0
  var handsFree = false { didSet { if handsFree != oldValue { all.forEach { turn($0); draw($0) } } } }
  // Screens plugged in, unplugged or rescaled while you talk: a window for each screen as it is now. Reduce Motion, Increase
  // Contrast or Reduce Transparency changed: drawn again as they say. (NotificationCenter keeps these as long as the app runs.)
  init() {
    NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
      MainActor.assumeIsolated { self?.rescreen() }
    }
    NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
      MainActor.assumeIsolated { guard let self, self.on else { return }; self.all.forEach { self.turn($0); self.draw($0) } }
    }
  }
  func rescreen() {
    guard on, screens() != all.map(\.window.frame) else { return }
    build(); all.forEach { turn($0); draw($0); $0.window.alphaValue = 1; $0.window.orderFrontRegardless() }
  }

  func show(_ yes: Bool) {
    guard yes != on else { return }
    on = yes; shownAt += 1; let n = shownAt
    if yes {
      // Again while it's still fading out: from where it is, not from nothing (no blink).
      let back = all.contains { $0.window.isVisible && $0.window.alphaValue > 0 }
      if !back { lv = 0 }; heardAt = 0; build(); all.forEach { turn($0); draw($0, still: true) }      // from silence, no flare
      for s in all { if !s.window.isVisible { s.window.alphaValue = 0 }; s.window.orderFrontRegardless() }
      fade(to: 1, n)
    } else {
      fade(to: 0, n) { [weak self] in guard let self, n == self.shownAt else { return }; self.all.forEach { $0.window.orderOut(nil) } }
    }
  }
  // How loud you are, 0…1 (Ears, about 20 times a second): the glow eases toward it slowly, so it breathes. Not with Reduce Motion.
  func level(_ v: Float) {
    guard on, !stillMotion else { return }
    let now = ProcessInfo.processInfo.systemUptime, dt = heardAt == 0 ? 0.05 : min(0.2, max(0, now - heardAt)); heardAt = now
    lv += (Double(min(1, max(0, v))) - lv) * (1 - exp(-dt / GlowLook.smoothing))
    all.forEach { draw($0, over: dt) }
  }

  private func fade(to a: Double, _ n: Int, then: (() -> Void)? = nil) {
    let began = ProcessInfo.processInfo.systemUptime, from = all.first?.window.alphaValue ?? 0, secs = a > 0 ? GlowLook.fadeIn : GlowLook.fadeOut
    let t = Timer(timeInterval: 1 / 60, repeats: true) { [weak self] t in MainActor.assumeIsolated {
      guard let self, n == self.shownAt else { return t.invalidate() }
      let k = min(1, (ProcessInfo.processInfo.systemUptime - began) / secs), e = k * k * (3 - 2 * k)      // eased, no jump
      self.all.forEach { $0.window.alphaValue = from + (a - from) * e }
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
      w.canHide = false      // "Hide Others" mid-talk leaves it: it goes when you stop talking
      w.level = NSWindow.Level(rawValue: NSWindow.Level.popUpMenu.rawValue - 1)      // over the menu bar and the Dock, under the card
      w.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
      w.setFrame(f, display: false)
      let v = NSView(frame: NSRect(origin: .zero, size: f.size)); v.wantsLayer = true; w.contentView = v
      let root = v.layer!, b = root.bounds
      let haze = Edges(alphas: GlowLook.hazeFalloff, locations: GlowLook.hazeFalloffAt), hazeLayer = CALayer(); hazeLayer.frame = b; haze.frame = b; hazeLayer.mask = haze; root.addSublayer(hazeLayer)
      let d = hypot(b.width, b.height), spin = CAGradientLayer(); spin.type = .conic      // the haze's darkness, deeper on one side, turning
      spin.frame = CGRect(x: b.midX - d / 2, y: b.midY - d / 2, width: d, height: d); spin.startPoint = CGPoint(x: 0.5, y: 0.5); spin.endPoint = CGPoint(x: 0.5, y: 0)
      spin.colors = GlowLook.hazeSides.map { GlowLook.haze.copy(alpha: $0)! }; hazeLayer.addSublayer(spin)
      let band = Edges(), ring = CALayer(); ring.frame = b; ring.backgroundColor = GlowLook.color; band.frame = b; ring.mask = band; root.addSublayer(ring)
      return Screen(window: w, ring: ring, band: band, hazeLayer: hazeLayer, haze: haze, spin: spin)
    }
  }
  // Hands-free: the band breathes and the haze drifts round; neither with Reduce Motion (the haze then stands still).
  private func turn(_ s: Screen) {
    s.spin.removeAnimation(forKey: "turn"); s.ring.removeAnimation(forKey: "breath")
    guard handsFree, !stillMotion else { return }
    let at = (s.spin.presentation()?.value(forKeyPath: "transform.rotation.z") as? Double) ?? 0
    let a = CABasicAnimation(keyPath: "transform.rotation.z"); a.fromValue = at; a.toValue = at - 2 * Double.pi; a.duration = GlowLook.drift; a.repeatCount = .infinity
    s.spin.add(a, forKey: "turn")
    let b = CABasicAnimation(keyPath: "opacity"); b.fromValue = 1; b.toValue = 0.75; b.duration = GlowLook.breath / 2; b.autoreverses = true; b.repeatCount = .infinity
    b.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut); s.ring.add(b, forKey: "breath")
  }
  // GlowLook's numbers at the voice's level now, eased over the time to the next level; with Reduce Motion, static.
  private func draw(_ s: Screen, over dt: Double = 0, still: Bool = false) {
    typealias L = GlowLook
    let v = stillMotion ? 0 : lv, w = L.width * (1 + L.widthVoice * v)
    let a = (stillMotion ? L.stillOpacity : L.opacity * (1 - L.opacityRange + L.opacityRange * v)) * (moreContrast ? L.contrast : 1)
    CATransaction.begin(); CATransaction.setDisableActions(still || stillMotion || dt == 0)
    CATransaction.setAnimationDuration(dt); CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(name: .linear))
    s.band.width = w * 1.5; s.band.opacity = Float(a)
    s.haze.width = w * L.hazeWidth * 1.5; s.hazeLayer.opacity = handsFree && !lessTransparency ? Float(a * L.hazeOpacity) : 0
    CATransaction.commit()
  }
}

// The dot at the bottom right. Its window is small and never takes the keyboard; a click on the dot comes to `click`.
@MainActor final class OrbDot {
  final class Panel: NSPanel { override var canBecomeKey: Bool { false }; override var canBecomeMain: Bool { false } }
  private final class Ball: NSView {
    var click: () -> Void = {}, hovered: (Bool) -> Void = { _ in }, radius: () -> Double = { 7 }
    override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
    override func updateTrackingAreas() { trackingAreas.forEach(removeTrackingArea); addTrackingArea(NSTrackingArea(rect: NSRect(x: bounds.midX - 32, y: bounds.midY - 32, width: 64, height: 64), options: [.mouseEnteredAndExited, .mouseMoved, .activeAlways], owner: self)) }      // round the orb it grows into
    // On it: it grows into the orb, with a pointing hand, also while you're in another app (Cursor: Bar.swift), set again as the mouse
    // moves since that app sets its own. On it means where a click counts: the small dot and a little round it, then the whole orb.
    private var on = false
    private func point(_ e: NSEvent?) {
      let now = e.map { has(convert($0.locationInWindow, from: nil)) } ?? false
      if now != on { on = now; hovered(now); if !now { Cursor.set(.arrow) } }
      if now { Cursor.set(.pointingHand) }
    }
    override func mouseEntered(with e: NSEvent) { point(e) }
    override func mouseMoved(with e: NSEvent) { point(e) }
    override func mouseExited(with _: NSEvent) { point(nil) }
    func has(_ p: NSPoint) -> Bool { hypot(p.x - bounds.midX, p.y - bounds.midY) <= max(radius(), 10) + 4 }
    override func hitTest(_ p: NSPoint) -> NSView? { has(convert(p, from: superview)) ? self : nil }
    override func mouseDown(with _: NSEvent) {}
    override func mouseUp(with e: NSEvent) { if has(convert(e.locationInWindow, from: nil)) { click() } }
    override func accessibilityPerformPress() -> Bool { click(); return true }
  }
  let panel = Panel(contentRect: NSRect(x: 0, y: 0, width: OrbDot.box, height: OrbDot.box), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
  static let box = 104.0, margin = 20.0, big = 52.0      // the window; the dot's room from the screen's corner; where its middle sits (the playground's: as for a 52 px dot)
  var click: () -> Void = {}
  var corner = { NSScreen.screens.first?.visibleFrame ?? .zero }      // where it sits: the bottom right of this
  private let view = Ball(frame: NSRect(x: 0, y: 0, width: OrbDot.box, height: OrbDot.box))
  private let ball = CALayer(), shine = CAGradientLayer(), mark = CALayer(), lock = CALayer()
  private var hover = false, lv = 0.0, heardAt = 0.0
  private(set) var size = 14.0
  var wearsLasso: Bool { mark.opacity > 0 }      // only on the orb it grows into when you point at it
  func point(_ on: Bool) { hover = on; draw() }      // for the checks: as the mouse coming onto it
  // idle | working | needs; up: the card is on the screen; live: you're talking; locked: hands-free.
  var status = "idle" { didSet { if status != oldValue { draw() } } }
  var up = false { didSet { if up != oldValue { draw() } } }
  var live = false { didSet { if live != oldValue { if !live { lv = 0; heardAt = 0 }; draw() } } }
  var locked = false { didSet { if locked != oldValue { draw() } } }
  var tip = "" { didSet { view.toolTip = tip; view.setAccessibilityHelp(tip) } }
  var visible: Bool { panel.isVisible }

  init() {
    panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = false; panel.isReleasedWhenClosed = false
    panel.hidesOnDeactivate = false; panel.becomesKeyOnlyIfNeeded = true; panel.allowsToolTipsWhenApplicationIsInactive = true
    panel.level = .popUpMenu; panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
    panel.canHide = false      // as the glow: "Hide Others" leaves the dot
    view.wantsLayer = true; panel.contentView = view
    view.setAccessibilityElement(true); view.setAccessibilityRole(.button); view.setAccessibilityLabel("Yo Lasso")
    view.click = { [weak self] in self?.click() }; view.hovered = { [weak self] on in self?.hover = on; self?.draw() }; view.radius = { [weak self] in (self?.size ?? 14) / 2 }
    let root = view.layer!
    ball.shadowColor = .black; ball.shadowOpacity = 0.4; ball.shadowRadius = 5; ball.shadowOffset = CGSize(width: 0, height: -2); root.addSublayer(ball)
    shine.type = .radial; shine.startPoint = CGPoint(x: 0.35, y: 0.7); shine.endPoint = CGPoint(x: 0.923, y: 0.127);      // the playground's: from 35 % 30 %, gone at 60 % of the way to the far corner
    shine.colors = [CGColor(gray: 1, alpha: 0.4), CGColor(gray: 1, alpha: 0)]; shine.masksToBounds = true; ball.addSublayer(shine)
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
  // Glows brighter with your voice while you talk; it doesn't grow.
  func level(_ v: Float) {
    guard live, !stillMotion else { return }
    let now = ProcessInfo.processInfo.systemUptime, dt = heardAt == 0 ? 0.05 : min(0.2, max(0, now - heardAt)); heardAt = now
    lv += (Double(min(1, max(0, v))) - lv) * (1 - exp(-dt / GlowLook.smoothing)); draw(quick: true)      // as slowly as the glow
  }
  // The playground's small dot (0.8.13): 14 px, whatever is going on: an agent working, the card up, your voice. Only its colour and
  // brightness change: 55 % when all is quiet, whole otherwise; blue while it works, yellow when it needs you; red while you hold the
  // key, yellow hands-free, with a glow of that colour that grows with your voice. The one time it grows: when you point at it, in
  // 150 ms, into the orb a click opens, 52 px with the lasso on it, and back when you leave.
  private var wasHover = false
  private func draw(quick: Bool = false) {
    let busy = status != "idle", morph = hover != wasHover; wasHover = hover
    size = hover ? OrbDot.big : 14
    let color = live ? (locked ? Hue.yellow : Hue.red) : status == "working" ? Hue.blue : Hue.yellow
    let scale = 1.0
    CATransaction.begin(); CATransaction.setAnimationDuration(quick ? 0.06 : morph ? 0.15 : 0.3); CATransaction.setDisableActions(stillMotion && !quick)
    if !quick { CATransaction.setAnimationTimingFunction(morph ? CAMediaTimingFunction(name: .easeOut) : CAMediaTimingFunction(controlPoints: 0.2, 1.3, 0.4, 1)) }
    let c = CGPoint(x: OrbDot.box / 2, y: OrbDot.box / 2)
    ball.bounds = CGRect(x: 0, y: 0, width: size, height: size); ball.position = c; ball.cornerRadius = size / 2; ball.backgroundColor = color
    ball.opacity = up || live || busy || hover ? 1 : 0.55
    ball.transform = CATransform3DMakeScale(scale, scale, 1)
    ball.shadowColor = live ? color : .black; ball.shadowOpacity = live ? 0.9 : 0.4; ball.shadowRadius = live ? (10 + lv * 15) / 2 : 5      // a layer's radius is half a CSS blur: the playground's 10 + 15 × voice px
    shine.frame = ball.bounds; shine.cornerRadius = size / 2
    let g = hover ? size / 2 : 0      // the lasso, on the orb only
    mark.frame = CGRect(x: (size - g) / 2, y: (size - g) / 2, width: g, height: g); mark.mask?.frame = mark.bounds; mark.opacity = g > 0 ? 1 : 0
    let o = (size / 2 * 0.72 + 2) * scale      // the lock at the dot's top right, as in the playground
    lock.position = CGPoint(x: c.x + o, y: c.y + o); lock.transform = CATransform3DMakeScale(scale, scale, 1); lock.opacity = live && locked ? 1 : 0
    CATransaction.commit()
    view.setAccessibilityValue(live ? (locked ? "Listening, hands-free" : "Listening") : ["working": "Working", "needs": "Needs you"][status] ?? "Ready")
  }
}
