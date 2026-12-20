import AppKit
import WebKit

// The Settings window: a sidebar, and what you can change in each part, drawn by Resources/settings.html. It shows what's true right now, also when you change
// it somewhere else: on your phone, by asking an agent, or in macOS.
@MainActor final class SettingsWindow: NSObject, WKScriptMessageHandler, NSWindowDelegate {
  enum Page: String, CaseIterable { case general, talking, voices, phone, agents, about }
  // Everything the window shows.
  struct Shown: Equatable {
    var speak = true, fill = false, login = Login.State.off, ready = true
    var key = TalkKey.rightOption, choosing = false, wrong = false, says = "", mic = false, keys = false
    var standard = "", voices: [Voice.One] = [], added: Set<String> = [], own: [String: String] = [:], getting: String?, playing: String?, trouble = ""
    var phone = Phone.State.off, phoneOn = false, awake = false
    var agents: [Agent] = [], target: String?
    var version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
  }
  var page = Page.general { didSet { if page != oldValue { pick.cancel(); voices.leave(); looked = .distantPast; refresh(); draw() } } }
  private(set) var now = Shown() { didSet { if now != oldValue { draw() } } }
  var fake: Shown?            // pretend values, for pictures (checks/settings.swift)
  private(set) var window: NSWindow?, web: WKWebView?
  private let talk: Talk, phone: Phone, setup: Setup, voices: Voices
  private lazy var pick = KeyPick(changed: { [weak self] in self?.refresh() }, picked: { [weak self] in self?.talk.keyChanged() })
  private var timer: Timer?, looked = Date.distantPast

  init(_ talk: Talk, _ phone: Phone, _ setup: Setup) {
    self.talk = talk; self.phone = phone; self.setup = setup; voices = Voices(talk); super.init()
    voices.changed = { [weak self] in self?.refresh() }
  }

  func open(_ at: Page? = nil) {
    if let at { page = at }
    if window == nil { build() }
    window?.deminiaturize(nil); NSApp.activate(ignoringOtherApps: true); window?.makeKeyAndOrderFront(nil)
  }
  func build() {
    let (w, p) = Look.window("Yo Lasso Settings", .init(width: 820, height: 620), top: 40, page: "settings", self)
    let bar = NSToolbar(identifier: "settings"); w.toolbar = bar; w.toolbarStyle = .unified; w.titlebarSeparatorStyle = .none      // empty, but with one the window's buttons sit well in the sidebar
    if #available(macOS 15, *) { bar.allowsDisplayModeCustomization = false }
    w.delegate = self; web = p
    window = w; refresh()
    let t = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.refresh() } }
    RunLoop.main.add(t, forMode: .common); timer = t
  }
  func windowWillClose(_: Notification) { timer?.invalidate(); timer = nil; pick.cancel(); voices.close(); Look.forget(web); web = nil; window = nil }

  func refresh() {
    if let fake { return now = fake }
    guard window != nil else { return }
    // These are asked of other programs, so now and then, and only while you look at them.
    if looked.timeIntervalSinceNow < -5 {
      if page == .phone { phone.check() }
      if [.voices, .agents].contains(page), !talk.agents.looking { talk.agents.refresh() }
      looked = Date()
    }
    let list = talk.agents.list
    let s = Shown(speak: Settings.speak, fill: Settings.fill, login: page == .general ? Login.state : now.login, ready: Settings.ready, key: Settings.key, choosing: pick.on, wrong: pick.wrong, says: pick.says, mic: Permission.mic.ok, keys: Permission.keys.ok,
                  standard: Voice.standard, voices: Voice.all, added: Voice.added, own: Voice.owned(list.map(\.terminal)), getting: voices.getting, playing: talk.sampling, trouble: voices.trouble,
                  phone: phone.state, phoneOn: Settings.phone, awake: Settings.awake, agents: list, target: talk.agents.target?.terminal)
    if s != now { now = s }
  }
  // Sends everything to the page. Only with the phone part open does that hold the link, in its QR code.
  private func draw() {
    let k = now.key, phone = page == .phone
    let s: [String: Any] = [
      "page": page.rawValue, "speak": now.speak, "fill": now.fill, "login": ["on": now.login.on, "waiting": now.login == .waiting], "ready": now.ready, "version": now.version,
      "key": ["name": k.title, "symbol": k.symbol, "note": k.note], "capturing": now.choosing, "wrong": now.wrong, "says": now.says, "mic": now.mic, "keys": now.keys,
      "voices": now.voices.map(Self.json), "more": Voice.catalog.filter { c in !now.voices.contains { $0.name == c.name } }.map(Self.json), "added": now.added.sorted(), "standard": now.standard,
      "getting": now.getting ?? "", "playing": now.playing ?? "", "trouble": now.trouble, "phoneOn": now.phoneOn, "awake": now.awake, "phone": Phone.json(now.phone, qr: phone),
      "target": now.target ?? "", "agents": now.agents.map { ["terminal": $0.terminal, "name": $0.name, "place": $0.place, "app": $0.app ?? "", "space": $0.space ?? "", "machine": $0.machine ?? "", "status": $0.status ?? "", "voice": now.own[$0.terminal] ?? ""] },
    ]
    web?.evaluateJavaScript("set(\(Bar.json(s)))")
  }
  private static func json(_ v: Voice.One) -> [String: String] { ["name": v.name, "about": v.about] }

  // ---- what you can do ----

  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let b = m.body as? [String: Any], let act = b["act"] as? String else { return }
    let arg = b["arg"] as? String ?? "", on = b["more"] as? Bool ?? false
    switch act {
    case "loaded": draw()
    case "page": if let p = Page(rawValue: arg) { page = p }
    case "speak": speak(on)
    case "fill": fill(on)
    case "login": Login.set(on)
    case "loginItems": Login.openSettings()
    case "setup": runSetup()
    case "capture": chooseKey()
    case "mic": allow(.mic)
    case "keys": allow(.keys)
    case "hear": hear(arg)
    case "standard": standard(arg)
    case "add": add(arg)
    case "remove": remove(arg)
    case "give": let v = b["more"] as? String ?? ""; give(v.isEmpty ? nil : v, to: arg)
    case "phone": phone(on)
    case "setUpPhone": setUpPhone()
    case "awake": awake(on)
    case "copy": copyLink()
    case "reset": resetLink()
    case "source": NSWorkspace.shared.open(URL(string: "https://github.com/globaljake/yolasso")!)
    default: break
    }
    refresh()
  }

  func speak(_ on: Bool) { talk.converse(on) }
  func fill(_ on: Bool) { Settings.fill = on }
  func chooseKey() { pick.on ? pick.cancel() : pick.start(in: window) }
  func allow(_ p: Permission) { p.ask() }
  func hear(_ v: String) { voices.hear(v) }
  func standard(_ v: String) { Settings.voice = v }
  func give(_ v: String?, to terminal: String) { voices.give(v, to: terminal) }
  func add(_ v: String) { voices.add(v) }
  func remove(_ v: String) { voices.remove(v) }
  // The first time there's more to it, and setup takes you through that.
  func phone(_ on: Bool) {
    if !on { return phone.turnOff() }
    switch phone.state { case .noTailscale, .signedOut: setUpPhone(); default: phone.turnOn() }
  }
  func setUpPhone() { setup.open("phone") }
  func awake(_ on: Bool) { Settings.awake = on; phone.keepAwake() }
  func copyLink() { guard let l = phone.link else { return }; NSPasteboard.general.clearContents(); NSPasteboard.general.setString(l, forType: .string) }
  func resetLink() { phone.reset(); refresh() }
  func runSetup() { setup.open(Settings.ready ? Setup.steps[0] : nil) }      // unfinished: where you were
}
