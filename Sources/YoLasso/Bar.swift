import AppKit
import ImageIO
import WebKit

// The bar moves with the mouse from wherever you press on it, also in another app: here and not in the page, so it's never
// behind. A press that ends where it began is a click, and goes on to what's there. Neither takes the keyboard. Only on an open
// conversation the page is asked first (`asks`): on its words you select. Meanwhile the bar waits, and then catches up.
private final class Panel: NSPanel {
  static let still = 3.0      // px: less is a click
  var mouse = { NSEvent.mouseLocation }, grabs: (NSPoint) -> Bool = { _ in false }, dropped: (NSPoint, Bool) -> Void = { _, _ in }
  var grab: (from: CGPoint, corner: CGPoint, moved: Bool, sure: Bool)?, allowed = false      // corner: the window's top left one
  var drags = true      // the Orb's card stays by its dot
  var asks: (NSPoint) -> Bool = { _ in false }, copy: () -> Bool = { false }
  // lent: it only has the keyboard for ⌘C. Any other key gives it back; so does another window taking it.
  var lent: () -> Bool = { false }, giveBack: () -> Void = {}, resigned: () -> Void = {}
  override func resignKey() { super.resignKey(); resigned() }
  override var canBecomeKey: Bool { allowed }
  override func sendEvent(_ e: NSEvent) {
    switch e.type {
    case .leftMouseDown: allowed = isKeyWindow; grab = grabs(e.locationInWindow) ? (mouse(), .init(x: frame.minX, y: frame.maxY), false, !asks(e.locationInWindow)) : nil
    case .rightMouseDown: allowed = isKeyWindow
    case .leftMouseDragged:
      guard let g = grab, g.sure, drags else { break }
      let m = mouse(), d = CGPoint(x: m.x - g.from.x, y: m.y - g.from.y)
      if hypot(d.x, d.y) > Panel.still { grab?.moved = true }
      return setFrameTopLeftPoint(.init(x: g.corner.x + d.x, y: g.corner.y + d.y))
    case .leftMouseUp:
      guard let g = grab else { break }
      grab = nil
      // After a drag the button comes up somewhere else, so nothing is clicked.
      let up = g.moved ? NSEvent.mouseEvent(with: .leftMouseUp, location: .init(x: -999, y: -999), modifierFlags: [], timestamp: e.timestamp, windowNumber: windowNumber, context: nil, eventNumber: e.eventNumber, clickCount: 0, pressure: 0) : e
      super.sendEvent(up ?? e); return dropped(e.locationInWindow, g.moved)
    case .scrollWheel where grab != nil: return      // a finger that slips while you drag isn't a swipe
    case .keyDown where lent() && !(e.modifierFlags.intersection([.command, .shift, .option, .control]) == .command && e.charactersIgnoringModifiers == "c"): return giveBack()
    default: break
    }
    super.sendEvent(e)
  }
  override func performKeyEquivalent(with e: NSEvent) -> Bool {
    if e.modifierFlags.intersection([.command, .shift, .option, .control]) == .command, e.charactersIgnoringModifiers == "c", copy() { return true }
    return super.performKeyEquivalent(with: e)
  }
}
// The cursor, also while you're in another app: macOS normally leaves that to the app you're in, and takes this one's only when asked so.
enum Cursor {      // the Orb's dot uses it too
  static let allowed: Void = {
    typealias Main = @convention(c) () -> Int32; typealias Set = @convention(c) (Int32, Int32, CFString, CFTypeRef) -> Int32
    let all = UnsafeMutableRawPointer(bitPattern: -2)      // RTLD_DEFAULT
    if let m = dlsym(all, "CGSMainConnectionID"), let s = dlsym(all, "CGSSetConnectionProperty") { let me = unsafeBitCast(m, to: Main.self)(); _ = unsafeBitCast(s, to: Set.self)(me, me, "SetsCursorInBackground" as CFString, kCFBooleanTrue) }
  }()
  static func set(_ c: NSCursor) { _ = allowed; c.set() }
}
// The lasso and the x, both round, which the page only draws. A view of its own has a tooltip and a name for VoiceOver in any app, and a
// click on it doesn't take the keyboard.
private final class Spot: NSView {
  var click: () -> Void = {}
  var name = "" { didSet { toolTip = name; setAccessibilityLabel(name) } }
  convenience init(_ frame: NSRect, _ name: String, _ click: @escaping () -> Void) {
    self.init(frame: frame); self.click = click; defer { self.name = name }
    setAccessibilityElement(true); setAccessibilityRole(.button)
  }
  override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
  override func mouseDown(with _: NSEvent) {}
  func has(_ p: NSPoint) -> Bool { let q = convert(p, from: nil); return hypot(q.x - bounds.midX, q.y - bounds.midY) <= bounds.width / 2 }      // p: in the window
  override func hitTest(_ p: NSPoint) -> NSView? { !isHidden && has(superview?.convert(p, to: nil) ?? p) ? self : nil }
  override func mouseUp(with e: NSEvent) { if e.clickCount < 2, has(e.locationInWindow) { click() } }      // a double click is one click
  override func accessibilityPerformPress() -> Bool { click(); return true }
}
// Files dragged onto it are the bar's (Drop), not the web page's: that would open them in itself. Other drags, words, go on to it.
private final class Page: WKWebView {
  var over: (Bool) -> Void = { _ in }, take: (NSDraggingInfo) -> Void = { _ in }
  override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
  override func draggingEntered(_ s: NSDraggingInfo) -> NSDragOperation { guard Drop.has(s) else { return super.draggingEntered(s) }; over(true); return .copy }
  override func draggingUpdated(_ s: NSDraggingInfo) -> NSDragOperation { Drop.has(s) ? .copy : super.draggingUpdated(s) }
  override func draggingExited(_ s: NSDraggingInfo?) { over(false); super.draggingExited(s) }
  override func performDragOperation(_ s: NSDraggingInfo) -> Bool { guard Drop.has(s) else { return super.performDragOperation(s) }; over(false); take(s); return true }
}

// Files dragged onto the bar or the menu-bar icon: from Finder they're files already; Photos, Mail, Safari and the like make them
// for us (promises); a picture with no file becomes a PNG. Those two go in a folder of our own; files.mjs then copies them all.
enum Drop {
  static let types: [NSPasteboard.PasteboardType] = [.fileURL, .png, .tiff] + NSFilePromiseReceiver.readableDraggedTypes.map { .init($0) }
  static func has(_ s: NSDraggingInfo) -> Bool { s.draggingPasteboard.canReadObject(forClasses: [NSURL.self, NSFilePromiseReceiver.self, NSImage.self], options: [.urlReadingFileURLsOnly: true]) }
  @MainActor static func files(_ s: NSDraggingInfo, got: @escaping @MainActor ([URL]) -> Void) {
    let pb = s.draggingPasteboard, dir = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("dropped-\(UUID().uuidString)")
    if let urls = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !urls.isEmpty { return got(urls) }
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    if let promises = pb.readObjects(forClasses: [NSFilePromiseReceiver.self]) as? [NSFilePromiseReceiver], !promises.isEmpty {
      var urls: [URL] = [], left = promises.reduce(0) { $0 + max(1, $1.fileTypes.count) }
      for p in promises { p.receivePromisedFiles(atDestination: dir, operationQueue: .main) { url, error in MainActor.assumeIsolated { if error == nil { urls.append(url) }; left -= 1; if left == 0 { got(urls) } } } }
    } else if let image = (pb.readObjects(forClasses: [NSImage.self]) as? [NSImage])?.first, let tiff = image.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
      let to = dir.appendingPathComponent("Picture.png"); if (try? png.write(to: to)) != nil { got([to]) }
    }
  }
}

// Pictures of your files for the page, at yolasso://thumb/<id>: a photo (HEIC too), or a video's poster, made small. Only the
// files in the attachments folder, found by id, as files.mjs keeps them. A video's poster takes a moment: the page tries again.
@MainActor final class Thumbs: NSObject, WKURLSchemeHandler {
  func webView(_: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, let data = Thumbs.picture(url.lastPathComponent) else { return task.didFailWithError(URLError(.fileDoesNotExist)) }
    task.didReceive(URLResponse(url: url, mimeType: "image/jpeg", expectedContentLength: data.count, textEncodingName: nil)); task.didReceive(data); task.didFinish()
  }
  func webView(_: WKWebView, stop _: WKURLSchemeTask) {}
  static func picture(_ id: String) -> Data? {
    guard id.range(of: "^[A-Za-z0-9_-]{12}$", options: .regularExpression) != nil else { return nil }
    let root = Paths.data + "/attachments", days = ((try? FileManager.default.contentsOfDirectory(atPath: root)) ?? []).sorted().reversed()
    for d in days {
      guard let j = FileManager.default.contents(atPath: "\(root)/\(d)/\(id).json"), let m = try? JSONSerialization.jsonObject(with: j) as? [String: Any] else { continue }
      return (m["kind"] as? String == "video" ? m["poster"] : m["kind"] as? String == "image" ? m["file"] : nil).flatMap { $0 as? String }.flatMap(small)
    }
    return nil
  }
  private static func small(_ path: String) -> Data? {
    let opts = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 240] as CFDictionary
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts) else { return nil }
    let out = NSMutableData(); guard let dst = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
    return CGImageDestinationFinalize(dst) ? out as Data : nil
  }
}

// The floating bar: one window, made once and kept hidden, showing Resources/bar.html. It never takes the keyboard from
// your app, except when opened for typing.
@MainActor final class Bar: NSObject, WKScriptMessageHandler {
  var message: ([String: Any]) -> Void = { _ in }, swipedAway: () -> Void = {}
  var dropped: ([URL]) -> Void = { _ in }      // files you dropped on it
  var lostKeyboard: () -> Void = {}            // another window took the keyboard: a click somewhere else
  private(set) var dragging = false            // files are being dragged over it: it stays, and says what a drop does
  private(set) var visible = false
  var hasKeyboard: Bool { panel.isKeyWindow }
  // The words you selected in the open conversation. For ⌘C the bar needs the keyboard: it takes it when you've selected them, your app
  // stays in front, and it gets the keyboard back when you've copied them or nothing is selected any more.
  private(set) var selected = ""
  private var borrowed = false
  lazy var keyboard: (Bool) -> Void = { [weak self] in $0 ? self?.takeKeyboard() : self?.giveKeyboardBack() }
  private func select(_ s: String) {
    selected = s
    if s.isEmpty { if borrowed { borrowed = false; keyboard(false) } } else if !panel.isKeyWindow { borrowed = true; keyboard(true) }
  }
  private func copySelected() -> Bool { guard !selected.isEmpty else { return false }; message(["copy": selected]); select(""); ui("forget"); return true }
  func unselect() { ui("unselect") }
  private let panel: Panel, page: Page
  private var height = 46.0, swipe: Swipe?

  // Spotlight's way (0.8.6): nothing on the screen at rest (the menu-bar icon says how it is), and when it's up, one size in every
  // state: 640 wide at the top centre, 92 under the menu bar, with its 56 tall top line. Only what's under that line grows, downward.
  // The Orb (0.8.8, Orb.swift): the same card, 400 wide, at the bottom right above its dot, its line at the bottom; it grows upward.
  private var width: Double { orb ? 400 : 640 }
  private let margin = 12.0, below = 92.0, rowHeight = 56.0
  private let orbGap = 84.0      // from the bottom of the screen to the Orb's card: 12 over the big dot, as in the playground (0.8.11)
  // "spotlight" or "orb" (Settings.style). Changing it takes effect at once.
  var style = Settings.style { didSet { if style != oldValue { restyle() } } }
  var orb: Bool { style == "orb" }
  let glow = Glow(), dot = OrbDot()
  var orbClicked: () -> Void = {}
  var corner: () -> NSRect { get { dot.corner } set { dot.corner = newValue } }      // the visible part of the screen the Orb is on
  private let pad = 24.0      // clear space around the card for its shadow (same number in bar.html)
  private var lasso: Spot!, x: Spot!, editable = false, nameWidth = 0.0
  var mouse: () -> CGPoint { get { panel.mouse } set { panel.mouse = newValue } }
  private(set) var opened = false      // you clicked the conversation: it stays until you click the x, or leave it alone (Talk.swift)

  override init() {
    panel = Panel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    let conf = WKWebViewConfiguration()
    conf.setURLSchemeHandler(Thumbs(), forURLScheme: "yolasso")      // before the page is made: it takes a copy
    page = Page(frame: .zero, configuration: conf)
    super.init()
    conf.userContentController.add(self, name: "voice")
    page.setValue(false, forKey: "drawsBackground")
    panel.contentView = page
    page.registerForDraggedTypes(Drop.types)
    page.over = { [weak self] on in guard let self, dragging != on else { return }; dragging = on; ui("dropping", on) }
    page.take = { [weak self] s in Drop.files(s) { self?.dropped($0) } }
    panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = false
    panel.hidesOnDeactivate = false; panel.becomesKeyOnlyIfNeeded = true; panel.isReleasedWhenClosed = false
    panel.level = .popUpMenu
    panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary]
    panel.allowsToolTipsWhenApplicationIsInactive = true
    panel.grabs = { [weak self] p in self.map { $0.swipe == nil && $0.card.contains(p) && ($0.x.isHidden || !$0.x.has(p)) } ?? false }
    panel.asks = { [weak self] p in self.map { $0.opened && !$0.onLine(p) } ?? false }
    panel.copy = { [weak self] in self?.copySelected() ?? false }
    panel.lent = { [weak self] in self?.borrowed ?? false }
    panel.giveBack = { [weak self] in self?.select(""); self?.ui("forget") }
    panel.resigned = { [weak self] in if self?.selected.isEmpty == false { self?.unselect(); self?.borrowed = false; self?.selected = "" }; self?.lostKeyboard() }
    panel.dropped = { [weak self] p, moved in
      guard let self else { return }
      if moved, !orb { Settings.pos = CGPoint(x: panel.frame.minX + pad, y: top - panel.frame.maxY + pad) } else { place() }
      // A click on words you can edit: then you want to type.
      if !moved, editable, !panel.isKeyWindow, onLine(p), p.x > card.minX + 45, p.x < card.maxX - nameWidth { takeKeyboard() }
    }
    let first = ["hint": Bar.hint, "key": Settings.key.title, "talkBack": Settings.talkBack, "style": style] as [String: Any]
    let html = (try? String(contentsOf: Bundle.main.url(forResource: "bar", withExtension: "html")!, encoding: .utf8)) ?? ""
    let sync = (try? String(contentsOfFile: Paths.helper("sync.js"), encoding: .utf8)) ?? ""
    page.loadHTMLString(html.replacingOccurrences(of: "__SYNC__", with: sync).replacingOccurrences(of: "__INIT__", with: Bar.json(first)), baseURL: nil)
    // Where bar.html draws them, from the top left.
    let spot = { [page] (x: Double, y: Double, size: Double, name: String, click: @escaping () -> Void) in
      let s = Spot(.init(x: x, y: page.isFlipped ? y : page.bounds.height - y - size, width: size, height: size), name, click)
      s.autoresizingMask = page.isFlipped ? .maxYMargin : .minYMargin; page.addSubview(s); return s
    }
    // The lasso's middle where bar.html draws it: the card's edge 1 + padding 12 + half of 34 across, half of the 56 line down.
    lasso = spot(38, 37, 32, "Talk") { [weak self] in self?.message(["talk": true]) }
    x = spot(14, 14, 24, "Close") { [weak self] in self?.message(["close": true]) }; x.isHidden = true
    dot.click = { [weak self] in self?.orbClicked() }; dot.tip = "Hold \(Settings.key.title) to talk · click to type"
    restyle()
    // A screen plugged in, unplugged or rescaled: the dot and the card go to where they belong on the screens there are now.
    NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
      MainActor.assumeIsolated { guard let self else { return }; if self.dot.visible { self.dot.place() }; if self.visible { self.place() } }
    }
  }
  // The top line is the card's top in the Spotlight bar, its bottom in the Orb: the lasso sits there, and stays there as it grows.
  private func onLine(_ p: NSPoint) -> Bool { orb ? p.y < card.minY + rowHeight : p.y > card.maxY - rowHeight }      // p: in the window
  private func restyle() {
    let size = 32.0, y = 37.0, flip = page.isFlipped      // the lasso's spot: 37 from the card's top (or bottom), as bar.html draws it
    let fromTop = orb ? page.bounds.height - y - size : y
    lasso.frame = .init(x: 38, y: flip ? fromTop : page.bounds.height - fromTop - size, width: size, height: size)
    lasso.autoresizingMask = orb == flip ? .minYMargin : .maxYMargin      // Spotlight: its top stays; the Orb: its bottom
    panel.drags = !orb
    ui("style", style)
    if !orb { glow.show(false); dot.show(false) } else { dot.show(true); if talkingNow { glow.show(true) } }
    dot.up = visible; place()
  }
  private var talkingNow = false
  // ---- the Orb's: the glow and the dot while you talk, and how it is at rest ----
  func handsFree(_ on: Bool) { ui("handsFree", on); glow.handsFree = on; dot.locked = on }
  func level(_ v: Float) { ui("level", v); if orb { glow.level(v) }; dot.level(v) }
  func status(_ s: String) { dot.status = s }      // idle | working | needs
  func keyChanged() { dot.tip = "Hold \(Settings.key.title) to talk · click to type" }

  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let b = m.body as? [String: Any] else { return }
    func num(_ k: String, _ d: [String: Any]? = nil) -> Double { ((d ?? b)[k] as? NSNumber)?.doubleValue ?? 0 }
    if b["h"] != nil { height = num("h"); place() }
    if let on = b["editable"] as? Bool { editable = on }
    if b["name"] != nil { nameWidth = num("name") }
    if b["still"] != nil, panel.grab?.moved == false { panel.grab = nil; place() }      // pressed on something that doesn't drag
    if b["drag"] != nil { panel.grab?.sure = true }
    if let s = b["selected"] as? String { select(s) }
    if b["opened"] != nil { opened = true; x.isHidden = false }
    switch b["swipe"] as? String {
    case "move": moveSwipe(.init(x: num("x"), y: num("y")))
    case "out": endSwipe(out: .init(x: num("vx"), y: num("vy")))
    case "back": endSwipe(out: nil)
    default: break
    }
    message(b)
  }

  // ---- calling the page ----

  // How to talk, on the top line while nothing's going on: only until you've talked to an agent from this Mac once.
  static var hint: String { Settings.hinted ? "" : "Hold \(Settings.key.title) to talk" }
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
    let h = min(max(rowHeight, height), 620), v = screen.visibleFrame
    if orb {      // by its dot, at the bottom right; its bottom stays put and it grows up, as far as the screen goes
      let c = corner(), h = min(h, max(rowHeight, c.height - orbGap - margin))
      return panel.setFrame(.init(x: c.maxX - OrbDot.margin - width - pad, y: c.minY + orbGap - pad, width: width + 2 * pad, height: h + 2 * pad), display: true)
    }
    if panel.grab != nil { return panel.setFrame(.init(x: panel.frame.minX, y: panel.frame.maxY - h - 2 * pad, width: width + 2 * pad, height: h + 2 * pad), display: true) }      // it's in your hand
    let p = Settings.pos.flatMap(seen) ?? CGPoint(x: v.midX - width / 2, y: top - v.maxY + below)
    // Its top stays put and it grows down; low on the screen a conversation goes up a little, instead of off the bottom.
    var y = top - p.y - h
    if h > rowHeight, let s = NSScreen.screens.first(where: { $0.frame.contains(.init(x: p.x + width / 2, y: top - p.y - 1)) }) { y = max(y, min(top - p.y - rowHeight, s.visibleFrame.minY + margin)) }
    panel.setFrame(.init(x: p.x - pad, y: y - pad, width: width + 2 * pad, height: h + 2 * pad), display: true)
  }
  // Where you put it, unless that's on a screen that's gone: enough of its top line has to be in sight to grab it. It's back there with the screen.
  var screens = { NSScreen.screens.map(\.frame) }
  func seen(_ p: CGPoint) -> CGPoint? {
    let line = NSRect(x: p.x, y: top - p.y - rowHeight, width: width, height: rowHeight)
    return screens().contains { let r = $0.intersection(line); return r.width >= 60 && r.height >= 20 } ? p : nil
  }
  // Coming on screen: no flicker (0.8.6). The window is put up see-through, the page then lays out what it's about to show (the
  // ui calls that come with this show run first: Talk.appear, openToType) and says how tall that is, the window takes that size,
  // and only then does it fade in, a pure 120 ms fade of the window. Nothing it showed before can flash, nor a size it had.
  private var arriving = 0      // each show and hide counts: a later one cancels an earlier fade-in
  private(set) var fading = false
  func show() {
    cancelSwipe(); place()
    if !visible {
      arriving += 1; let n = arriving; fading = true
      panel.alphaValue = 0; panel.orderFrontRegardless()
      DispatchQueue.main.async { [weak self] in
        self?.page.evaluateJavaScript("ui.appear()") { h, _ in MainActor.assumeIsolated {
          guard let self, n == self.arriving, self.visible else { return }
          if let h = (h as? NSNumber)?.doubleValue, h > 0 { self.height = h; self.place() }
          // One frame for the page to draw it, then the fade.
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.02) { [weak self] in
            guard let self, n == self.arriving, self.visible, self.swipe == nil else { return }
            // The Orb's card grows out of its dot in the page (bar.html .grow), so its window is there at once; not with Reduce Motion.
            if self.orb, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { self.panel.alphaValue = 1; self.fading = false; return }
            let began = ProcessInfo.processInfo.systemUptime      // stepped here, as the swipe is: a window's own animation may not run for a window off the screen
            let t = Timer(timeInterval: 1 / 120, repeats: true) { [weak self] t in MainActor.assumeIsolated {
              guard let self, n == self.arriving, self.swipe == nil else { return t.invalidate() }
              let k = min(1, (ProcessInfo.processInfo.systemUptime - began) / 0.12); self.panel.alphaValue = 1 - pow(1 - k, 2)
              if k >= 1 { self.fading = false; t.invalidate() }
            } }
            RunLoop.main.add(t, forMode: .common)
          }
        } }
      }
    } else if !fading { panel.alphaValue = 1; panel.orderFrontRegardless() }
    visible = true; dot.up = true; look(mouse())
    guard watch == nil else { return }
    let see = { [weak self] in MainActor.assumeIsolated { if let self { self.look(self.mouse(), pressed: NSEvent.pressedMouseButtons != 0) } } }
    let t = Timer(timeInterval: 1 / 30, repeats: true) { _ in see() }
    RunLoop.main.add(t, forMode: .common); watch = t
    moves = NSEvent.addGlobalMonitorForEvents(matching: .mouseMoved) { _ in see() }      // at once when it comes onto the bar, so a quick press isn't lost
  }
  func shrink() { opened = false; x.isHidden = !spots[0]; ui("shrink") }
  // The Orb's card fades out with a lift in the page (bar.html .away, 180 ms) before its window goes; clicks go through it meanwhile.
  func hide() {
    arriving += 1; let n = arriving, linger = orb && visible && panel.isVisible && panel.alphaValue > 0
    fading = false; if !linger { panel.orderOut(nil) }; if visible { ui("away") }; visible = false; dot.up = false; panel.grab = nil; watch?.invalidate(); watch = nil; moves.map(NSEvent.removeMonitor); moves = nil; look(nil); if opened { opened = false; ui("glance") }; selected = ""; borrowed = false
    if linger { panel.ignoresMouseEvents = true; DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in if let self, n == self.arriving { self.panel.orderOut(nil) } } }
  }

  // ---- where the mouse is, also while you're in another app: only then does the x show, and only on the bar do clicks count ----

  private var watch: Timer?, moves: Any?, spots = [false, false, false]
  // What the mouse would do there: a pointing hand on what you can click, the text cursor on words, and an open hand where you drag the bar.
  var cursor: (NSCursor) -> Void = { Cursor.set($0) }
  private var hand: NSCursor?, asked = CGPoint.zero, ticks = 0      // hand: the one it has now, nil beside the bar
  private func point(_ p: CGPoint, pressed: Bool) {
    if panel.grab?.moved == true { return cursor(.closedHand) }
    if pressed { return }
    let q = panel.convertPoint(fromScreen: p)
    guard card.contains(q) || (!x.isHidden && x.has(q)) else { if hand != nil { hand = nil; cursor(.arrow) }; return }
    ticks += 1
    if lasso.has(q) || (!x.isHidden && x.has(q)) { hand = .pointingHand } else if hand == nil || q != asked || ticks % 8 == 0 {      // now and then also when only what's under it moved
      asked = q
      page.evaluateJavaScript("ui.what(\(q.x), \(panel.frame.height - q.y))") { [weak self] w, _ in
        guard let self, hand != nil, q == asked else { return }; hand = w as? String == "click" ? .pointingHand : w as? String == "words" ? .iBeam : orb ? .arrow : .openHand
      }
      hand = hand ?? (orb ? .arrow : .openHand)
    }
    hand.map(cursor)      // each time: the app below sets its own
  }
  private var card: NSRect { NSRect(origin: .zero, size: panel.frame.size).insetBy(dx: pad, dy: pad) }      // in the window
  func look(_ mouse: CGPoint?, pressed: Bool = false) {
    if let mouse, swipe == nil { point(mouse, pressed: pressed) } else if mouse == nil, hand != nil { hand = nil; cursor(.arrow) }
    guard !pressed, swipe == nil else { return }      // in the middle of a drag or a swipe, all stays as it is
    let p = mouse.map(panel.convertPoint(fromScreen:)), on = { (s: Spot) in p.map(s.has) ?? false }
    let overX = on(x) && (spots[0] || opened), over = p.map(card.contains) == true || overX, now = [over, on(lasso) && !overX, overX]
    // Clicks beside the bar, in its clear edge, go to what's under it.
    let beside = !over && p.map(NSRect(origin: .zero, size: panel.frame.size).contains) == true; if panel.ignoresMouseEvents != beside { panel.ignoresMouseEvents = beside }
    guard now != spots else { return }
    spots = now; x.isHidden = !(over || opened); ui("over", ["bar": now[0], "lasso": now[1], "x": now[2]])
  }
  func listening(_ on: Bool) { lasso.name = on ? "Send" : "Talk"; ui("listening", on); talkingNow = on; dot.live = on; if orb { glow.show(on) } }
  // A menu under a spot in the page, its right edge there. Waits until it's closed; the bar stays meanwhile.
  private(set) var menuOpen = false
  func open(_ m: NSMenu, right: Double, bottom: Double) {
    menuOpen = true; defer { menuOpen = false }
    m.popUp(positioning: nil, at: .init(x: max(0, right - m.size.width), y: page.isFlipped ? bottom : page.bounds.height - bottom), in: page)
  }
  func takeKeyboard() { panel.allowed = true; panel.makeKeyAndOrderFront(nil); panel.makeFirstResponder(page) }
  // Hiding the window for an instant hands the keyboard back to the app you were in.
  func giveKeyboardBack() { if panel.isKeyWindow { panel.orderOut(nil); if visible { panel.orderFrontRegardless() } } }
  var mouseOver: Bool { panel.frame.insetBy(dx: pad, dy: pad).contains(mouse()) || spots[0] }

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
    s.timer?.invalidate(); swipe = nil; if !fading { panel.alphaValue = 1 }; place()
  }
}
