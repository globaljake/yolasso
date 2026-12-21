import AppKit
import AVFoundation
import WebKit

// The first-launch window, one thing per screen: welcome, permissions, your talk key, try it, pick a voice,
// pick an agent, your phone.
// This class owns the state and sends all of it to Resources/setup.html, which draws it and reports clicks.
@MainActor final class Setup: NSObject, WKScriptMessageHandler, NSWindowDelegate {
  static let steps = ["welcome", "allow", "key", "voice", "agent", "phone", "try"]      // "try" is last: by then the speech model is here
  var fake: [String: Any]?            // pretend values, for pictures (see Demo.swift)
  private let talk: Talk, model: Model, phone: Phone, computers: Computers
  // The phone step, once this Mac is connected: which computers host the phone companion app (`pick`), putting it on them
  // (`busy`), and their codes (`scan`). Nothing is put on another computer before "Start hosting".
  var copy: (String) -> Void = { NSPasteboard.general.clearContents(); NSPasteboard.general.setString($0, forType: .string) }      // a command to run there
  private var part = "pick", picked: Set<String> = [], ticked = false, hosting: [String] = [], shown = ""
  private(set) var window: NSWindow?, page: WKWebView?
  private var timer: Timer?, monitor: Any?
  private var step = "welcome", keysAsked = false, held = false, heard = "", missed = false

  private lazy var pick = KeyPick(changed: { [weak self] in self?.draw() }, picked: { [weak self] in self?.held = true; self?.talk.keyChanged() })

  init(_ talk: Talk, _ model: Model, _ phone: Phone, _ computers: Computers) { self.talk = talk; self.model = model; self.phone = phone; self.computers = computers; super.init()
    computers.heard.append { [weak self] in if let self, window != nil, step == "phone" { settle(); draw() } }
  }

  func open(_ at: String? = nil) {
    let new = window == nil; if new { build() }
    if let at = at ?? (fake != nil ? nil : new ? Settings.step : nil), Self.steps.contains(at) { go(at) }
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

  func build() {
    let (w, p) = Look.window("Set up Yo Lasso", .init(width: 660, height: 560), top: 64, page: "setup", self)
    w.isMovableByWindowBackground = true; w.delegate = self
    window = w; page = p; step = "welcome"; talk.deaf = true; before = []
    guard fake == nil else { return }
    model.changed = { [self] in if model.state == .ready { talk.ears.load(Paths.model()) }; draw() }
    phone.changed = { [self] in draw() }
    monitor = NSEvent.addLocalMonitorForEvents(matching: .flagsChanged) { [weak self] e in MainActor.assumeIsolated { self?.saw(e) }; return e }
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.tick() } }   // permissions and agents change outside the app
  }

  func windowWillClose(_: Notification) {
    timer?.invalidate(); if let monitor { NSEvent.removeMonitor(monitor) }; monitor = nil
    Look.forget(page)
    NSApp.setActivationPolicy(.accessory); talk.tryOut = nil; talk.deaf = false; window = nil; page = nil; pick.cancel(); held = false; heard = ""; missed = false
  }

  // ---- the page ----

  func go(_ to: String) {
    let codes = step == "try" && part == "scan"; step = to      // back from the last step: the codes are still there
    if fake == nil { talk.tryOut = { [self] words in heard = words; missed = words.isEmpty; draw() } }
    if fake == nil, !Settings.ready { Settings.step = to }; pick.cancel(); if to == "phone" { phone.check(); computers.look(); if !codes { part = "pick" }; asked = [:] }; if to == "voice", fake == nil { Voice.teach() }; if step != "voice" { talk.hush() }; talk.deaf = to != "try"; draw()
  }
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
      "key": ["name": k.title, "symbol": k.symbol, "note": k.note],
      "capturing": pick.on, "says": pick.says, "wrong": pick.wrong, "held": held, "heard": heard, "missed": missed,
      "target": talk.agents.target?.terminal ?? "",
      "agents": talk.agents.list.map { ["terminal": $0.terminal, "name": $0.name, "app": $0.app ?? "", "space": $0.space ?? "", "machine": $0.machine ?? ""] },
    ]
    s["voices"] = Voice.all.filter { Voice.ours.contains($0.name) }.map { ["name": $0.name, "about": $0.about] }; s["voice"] = Voice.standard
    s["phone"] = Phone.json(phone.state, qr: step == "phone")
    if step == "phone" { s.merge(hosts()) { $1 } }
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
    case "appStore": if let l = b["arg"] as? String, l.hasPrefix("https://apps.apple.com/"), let u = URL(string: l) { NSWorkspace.shared.open(u) }
    case "back": if step == "phone", part != "pick", hostable { part = "pick"; draw() } else if at > 0 { go(Self.steps[at - 1]) }
    case "toggle": if let id = b["arg"] as? String, usable.contains(where: { $0.id == id }) { if picked.contains(id) { picked.remove(id) } else { picked.insert(id) }; draw() }
    case "host": host()
    case "copyText": if let r = b["arg"] as? String { copy(r) }
    case "show": if let id = b["arg"] as? String { shown = id; settle(); draw() }
    case "hosted": part = "scan"; settle(); draw()
    case "next":
      if step == "welcome" { model.download() }
      if step == "allow" { talk.listenForKeys() }           // both are allowed by now
      if at + 1 < Self.steps.count { go(Self.steps[at + 1]) } else { Settings.ready = true; Settings.step = nil; Sounds.play(.send); window?.close() }      // you're all set
    case "mic": mic == "ask" ? AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async { MainActor.assumeIsolated { self.draw(); self.comeBack() } } } : Permission.mic.openSettings()
    case "keys":
      if keysAsked { Permission.keys.openSettings() } else { AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) }
      keysAsked = true; draw()
    case "capture": pick.on ? pick.cancel() : pick.start(in: window)
    case "voice": if let v = b["arg"] as? String { Settings.voice = v; talk.sample(v); draw() }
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

  // ---- hosting the phone companion app ----

  // Other computers it could go on: not one that can't be reached or can't have it (an Intel Mac, say). Those are shown greyed.
  private var usable: [Computer] { [Computer.mac] + computers.others.filter { ![.gone, .cannot].contains($0.state) } }
  private var hostable: Bool { (phone.link != nil || (fake?["phone"] as? [String: Any])?["at"] as? String == "on") && usable.count > 1 }
  // Only what you picked happens: one that's off or stuck is turned on, one that's busy is followed, one without it is set up.
  // Unticking this Mac leaves its own page as it is.
  private func host() {
    if !ticked { return }
    hosting = usable.map(\.id).filter(picked.contains); part = "busy"; shown = ""
    for c in computers.others where hosting.contains(c.id) {
      switch c.state { case .on: break; case .busy: computers.follow(c.id); case .off, .stuck: computers.act("on", c.id); default: computers.act("setup", c.id) }
    }
    settle(); draw()
  }
  // What changes as the computers answer: which start ticked, on to the codes once all went well, and the code on screen. Asked
  // every second and after each answer, never while drawing. A code that can't be had is asked for again after half a minute.
  private var asked: [String: Date] = [:]; var again = 30.0
  private func settle() {
    guard step == "phone", hostable else { return }
    if !ticked, !computers.looking { picked = Set(usable.map(\.id)); ticked = true }      // this Mac and the ones that can have it, once
    if part == "busy", !hosting.contains(where: { computers.doing[$0] != nil }), !computers.looking, !hosting.contains(where: { computers.failed[$0] != nil }) { part = "scan" }      // all went well
    let show = showing
    if part == "scan", !show.isEmpty, show != "mac", computers.cached(show) == nil, asked[show].map({ $0.timeIntervalSinceNow < -again }) ?? true {
      asked[show] = Date(); computers.link(show) { [weak self] _ in self?.draw() }
    }
  }
  private func done(_ c: Computer) -> Bool { computers.failed[c.id] == nil && computers.doing[c.id] == nil && (c.id == "mac" || c.state == .on) }
  // Its code: another computer's first, then this Mac's.
  private var showing: String {
    let up = hosting.filter { id in computers.list.first { $0.id == id }.map(done) ?? false }
    return up.contains(shown) ? shown : up.first { $0 != "mac" } ?? up.first ?? ""
  }
  private func hosts() -> [String: Any] {
    guard hostable else { return [:] }
    let all = computers.list.map { c -> [String: Any] in
      let no = c.id != "mac" && [.gone, .cannot].contains(c.state), f = computers.failed[c.id], d = computers.doing[c.id]
      // Only what's in the way: where and how long a computer serves is for you to decide.
      let why = c.id == "mac" ? "" : c.state == .gone ? (c.trouble?.code == "remote-login" ? "Turn on Remote Login there: System Settings → General → Sharing" : "Can’t reach it right now")
        : no ? (["mac": "Already runs Yo Lasso", "intel": "Needs an Apple silicon Mac"][c.trouble?.code ?? ""] ?? c.trouble?.say ?? "It can’t have it") : ""
      let now = f.map { $0.trouble.say } ?? d.map { d in ["copy": "Copying Yo Lasso over", "download": "Downloading what it needs", "start": "Starting the phone companion app", "connect": "Connecting with Tailscale"][d.steps.last ?? ""] ?? "Getting ready" } ?? (c.id == "mac" || c.state == .on ? "Ready" : "Waiting")
      return ["id": c.id, "name": c.name, "no": no, "why": why, "now": now, "failed": f != nil, "run": f?.trouble.run ?? "", "done": done(c)]
    }
    let up = hosting.filter { id in all.first { $0["id"] as? String == id }?["done"] as? Bool == true }, show = showing
    var qr = "", lost = false
    if part == "scan", !show.isEmpty {
      if show == "mac" { qr = phone.link.flatMap(Phone.png) ?? "" } else if let l = computers.cached(show) { qr = Phone.png(l) ?? "" } else { lost = asked[show] != nil && !computers.fetching(show) }
    }
    return ["hosts": all, "ticked": ticked, "picked": Array(picked), "part": part, "hosting": hosting, "up": up, "shown": show, "qr": qr, "lost": lost, "busy": part == "busy" && hosting.contains { computers.doing[$0] != nil }]
  }

  // ---- the key ----

  // Keys pressed while this window is in front. This needs no permission.
  private func saw(_ e: NSEvent) {
    guard let k = TalkKey.allCases.first(where: { $0.code == e.keyCode }) else { return }
    let down = e.modifierFlags.rawValue & k.bit != 0
    if k == Settings.key { held = down; draw() }
  }

  private func tick() { if ["agent", "welcome"].contains(step), !talk.agents.looking { talk.agents.refresh() }; if step == "phone" { phone.check() }; settle(); draw(); comeBack() }
}
