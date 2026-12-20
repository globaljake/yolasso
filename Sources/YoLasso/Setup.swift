import AppKit
import AVFoundation
import WebKit

// The top of the window, to drag it by: the page covers everything and would keep the mouse to itself.
private final class Handle: NSView {
  override var mouseDownCanMoveWindow: Bool { true }
  override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
  override func mouseDown(with e: NSEvent) { window?.performDrag(with: e) }
}

// The first-launch window, one thing per screen: welcome, permissions, your talk key, try it, pick a voice,
// pick an agent, your phone.
// This class owns the state and sends all of it to Resources/setup.html, which draws it and reports clicks.
@MainActor final class Setup: NSObject, WKScriptMessageHandler, NSWindowDelegate {
  static let steps = ["welcome", "allow", "key", "try", "voice", "agent", "phone"]
  var fake: [String: Any]?            // pretend values, for pictures (see Demo.swift)
  private let talk: Talk, model: Model, phone: Phone
  private var window: NSWindow?, page: WKWebView?, timer: Timer?, monitor: Any?
  private var step = "welcome", keysAsked = false, capturing = false, held = false, heard = "", missed = false

  init(_ talk: Talk, _ model: Model, _ phone: Phone) { self.talk = talk; self.model = model; self.phone = phone }

  func open(_ at: String? = nil) {
    let new = window == nil; if new { build() }
    if let at = at ?? (new && fake == nil ? Settings.step : nil), Self.steps.contains(at) { go(at) }
    front()
  }

  // In front of everything. While this window is open the app is in the Dock too, so it can't get lost.
  func front() {
    guard let window, !(NSApp.isActive && window.isKeyWindow) else { return }
    NSApp.setActivationPolicy(.regular); window.deminiaturize(nil)
    window.orderFrontRegardless(); NSApp.activate(ignoringOtherApps: true); window.makeKeyAndOrderFront(nil)
  }
  // What you answer outside this window: the microphone, the talk key, the phone. Once you have, macOS goes back to the app
  // you were in before, so come back to the front.
  private var answers: [String] { [mic, AXIsProcessTrusted() ? "yes" : "no", { if case .on = phone.state { "on" } else { "off" } }()] }
  private var before: [String] = []
  private func comeBack() {
    let now = answers; defer { before = now }
    if !before.isEmpty, now != before { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { MainActor.assumeIsolated { self.front() } } }
  }

  private func build() {
    let w = NSWindow(contentRect: .init(x: 0, y: 0, width: 660, height: 560), styleMask: [.titled, .closable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
    w.title = "Set up Yo Lasso"; w.titleVisibility = .hidden; w.titlebarAppearsTransparent = true; w.isReleasedWhenClosed = false
    w.isMovableByWindowBackground = true; w.backgroundColor = NSColor(red: 0.059, green: 0.067, blue: 0.086, alpha: 1); w.appearance = NSAppearance(named: .darkAqua)
    w.delegate = self; w.center()
    let conf = WKWebViewConfiguration(); conf.userContentController.add(self, name: "setup")
    let p = WKWebView(frame: .zero, configuration: conf); p.setValue(false, forKey: "drawsBackground")
    w.contentView = p; window = w
    let top = Handle(frame: NSRect(x: 0, y: p.isFlipped ? 0 : p.bounds.height - 64, width: p.bounds.width, height: 64))
    top.autoresizingMask = [.width, p.isFlipped ? .maxYMargin : .minYMargin]; p.addSubview(top)
    page = p; step = "welcome"; talk.deaf = true; before = []
    p.loadHTMLString((try? String(contentsOf: Bundle.main.url(forResource: "setup", withExtension: "html")!, encoding: .utf8)) ?? "", baseURL: nil)
    guard fake == nil else { return }
    talk.tryOut = { [self] words in heard = words; missed = words.isEmpty; draw() }
    model.changed = { [self] in if model.state == .ready { talk.ears.load(Paths.model()) }; draw() }
    phone.changed = { [self] in draw() }
    monitor = NSEvent.addLocalMonitorForEvents(matching: .flagsChanged) { [weak self] e in MainActor.assumeIsolated { self?.saw(e) }; return e }
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.tick() } }   // permissions and agents change outside the app
  }

  func windowWillClose(_: Notification) {
    timer?.invalidate(); if let monitor { NSEvent.removeMonitor(monitor) }; monitor = nil
    page?.configuration.userContentController.removeScriptMessageHandler(forName: "setup")
    NSApp.setActivationPolicy(.accessory); talk.tryOut = nil; talk.deaf = false; window = nil; page = nil; capturing = false; held = false; heard = ""; missed = false
  }

  // ---- the page ----

  func go(_ to: String) { step = to; if fake == nil, !Settings.ready { Settings.step = to }; capturing = false; if to == "phone" { phone.check() }; if to == "voice", fake == nil { Voice.teach() }; if step != "voice" { talk.hush() }; talk.deaf = to != "try"; draw() }
  func draw() {
    let k = Settings.key
    let m: [String: Any] = switch model.state {
      case .ready: ["state": "ready"]
      case .failed: ["state": "failed", "percent": 0, "text": model.text]
      case .loading(let p): ["state": "loading", "percent": p * 100, "text": model.text]
      case .checking: ["state": "loading", "percent": 100, "text": model.text]
      case .missing: ["state": "failed", "percent": 0, "text": "The speech model isn't here yet."]
    }
    var s: [String: Any] = [
      "step": step, "steps": Self.steps, "found": Paths.hasAgentsApp, "model": m,
      "mic": mic, "keys": AXIsProcessTrusted(), "keysAsked": keysAsked,
      "key": ["name": k.title, "symbol": k.symbol, "note": k.note], "choices": TalkKey.allCases.map(\.title).joined(separator: ", "),
      "capturing": capturing, "held": held, "heard": heard, "missed": missed,
      "target": talk.agents.target?.terminal ?? "",
      "agents": talk.agents.list.map { ["terminal": $0.terminal, "name": $0.name, "app": $0.app ?? "", "space": $0.space ?? "", "machine": $0.machine ?? ""] },
    ]
    s["voices"] = Voice.all.map { ["name": $0.name, "about": $0.about] }; s["voice"] = Settings.voice
    s["speaking"] = talk.isSpeaking
    s["phone"] = switch phone.state {
      case .noTailscale: ["at": "get"]
      case .signedOut: ["at": "signin"]
      case .off: ["at": "off"]
      case .working: ["at": "working"]
      case .approve: ["at": "approve"]
      case .failed(let why): ["at": "failed", "why": why]
      case .on: ["at": "on", "qr": step == "phone" ? phone.png() ?? "" : ""]
    }
    if let fake { s.merge(fake) { $1 } }
    page?.evaluateJavaScript("set(\(Bar.json(s)))")
  }
  func picture(_ got: @escaping (NSImage?) -> Void) { page?.takeSnapshot(with: nil) { i, _ in got(i) } }

  private var mic: String {
    switch AVCaptureDevice.authorizationStatus(for: .audio) { case .authorized: "yes"; case .notDetermined: "ask"; default: "no" }
  }

  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let b = m.body as? [String: Any], let act = b["act"] as? String else { return }
    let at = Self.steps.firstIndex(of: step) ?? 0
    switch act {
    case "loaded": draw()
    case "rex": NSWorkspace.shared.open(URL(string: "https://www.superlogical.com/rex/download")!)
    case "herdr": NSWorkspace.shared.open(URL(string: "https://herdr.dev/download/")!)
    case "back": if at > 0 { go(Self.steps[at - 1]) }
    case "next":
      if step == "welcome" { model.download() }
      if step == "allow" { talk.listenForKeys() }           // both are allowed by now
      if at + 1 < Self.steps.count { go(Self.steps[at + 1]) } else { Settings.ready = true; Settings.step = nil; window?.close() }
    case "mic": mic == "ask" ? AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async { MainActor.assumeIsolated { self.draw(); self.comeBack() } } } : Menu.privacy("Privacy_Microphone")
    case "keys":
      if keysAsked { Menu.privacy("Privacy_Accessibility") } else { AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) }
      keysAsked = true; draw()
    case "capture": capturing = true; draw()
    case "voice": if let v = b["arg"] as? String { Voice.pick(v); talk.sample(); draw() }
    case "tailscale": switch phone.state {
      case .noTailscale: NSWorkspace.shared.open(URL(string: "https://tailscale.com/download/mac")!)
      case .signedOut: Phone.openTailscale()
      case .approve(let url): if let u = URL(string: url) { NSWorkspace.shared.open(u) }
      default: phone.turnOn()
    }
    case "download": model.download()
    case "pick": if let t = b["arg"] as? String, let a = talk.agents.list.first(where: { $0.terminal == t }) { talk.agents.pick(a); draw() }
    default: break
    }
  }

  // ---- the key ----

  // Keys pressed while this window is in front. This needs no permission.
  private func saw(_ e: NSEvent) {
    guard let k = TalkKey.allCases.first(where: { $0.code == e.keyCode }) else { return }
    let down = e.modifierFlags.rawValue & k.bit != 0
    if capturing, down { Settings.key = k; capturing = false; talk.keyChanged() }
    if k == Settings.key { held = down; draw() }
  }

  private func tick() { if step == "agent" || step == "welcome" { talk.agents.refresh() }; if step == "phone" { phone.check() }; draw(); comeBack() }
}
