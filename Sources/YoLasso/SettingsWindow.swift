import AppKit
import WebKit

// The Settings window: a sidebar, and what you can change in each part, drawn by Resources/settings.html. It shows what's true right now, also when you change
// it somewhere else: on your phone, by asking an agent, or in macOS.
@MainActor final class SettingsWindow: NSObject, WKScriptMessageHandler, NSWindowDelegate {
  enum Page: String, CaseIterable { case general, talking, voices, phone, agents, about }
  // Everything the window shows.
  struct Shown: Equatable {
    var talkBack = true, fill = false, sounds = true, login = Login.State.off, ready = true, style = "spotlight"
    var key = TalkKey.rightOption, choosing = false, wrong = false, says = "", mic = false, keys = false
    var standard = "", voices: [Voice.One] = [], added: Set<String> = [], own: [String: String] = [:], getting: String?, playing: String?, trouble = ""
    var phone = Phone.State.off, phoneOn = false, awake = false
    // Your other computers: how each one is, what's being done to one, what went wrong, which one you picked and its link.
    var computers: [Computer] = [Computer.mac], looking = false, missing: [String] = [], doing: [String: Computers.Doing] = [:], failed: [String: Computers.Failure] = [:], pc = "mac", pcLink: String?
    var agents: [Agent] = [], target: String?
    var version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
    var update = Update.State.idle, new: Update.New?, updates = true
    var again = false      // it was opened while already running: say where the lasso icon is
  }
  var page = Page.general { didSet { if page != oldValue { pick.cancel(); voices.leave(); looked = .distantPast; if page == .phone { computers.look() }; ask(); refresh(); draw() } } }
  var pc = "mac" { didSet { if pc != oldValue { ask(); refresh() } } }      // the computer picked in Settings > Phone
  // A link is a key: copied as one that clipboard managers leave alone, and gone from the clipboard after a minute.
  var copy: (String) -> Void = { s in
    let p = NSPasteboard.general; p.clearContents(); p.setString(s, forType: .string)
    for t in ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType"] { p.setString("", forType: .init(t)) }
    let n = p.changeCount; DispatchQueue.main.asyncAfter(deadline: .now() + 60) { if p.changeCount == n { p.clearContents() } }
  }
  var copyText: (String) -> Void = { NSPasteboard.general.clearContents(); NSPasteboard.general.setString($0, forType: .string) }      // a command: not a secret
  private(set) var now = Shown() { didSet { if now != oldValue { draw() } } }
  var fake: Shown?            // pretend values, for pictures (checks/settings.swift)
  private(set) var window: NSWindow?, web: WKWebView?
  private let talk: Talk, phone: Phone, setup: Setup, voices: Voices, computers: Computers, update: Update
  private var again = false
  private lazy var pick = KeyPick(changed: { [weak self] in self?.refresh() }, picked: { [weak self] in self?.talk.keyChanged() })
  private var timer: Timer?, looked = Date.distantPast, linked: (String, Date)?

  init(_ talk: Talk, _ phone: Phone, _ setup: Setup, _ computers: Computers, _ update: Update) {
    self.talk = talk; self.phone = phone; self.setup = setup; self.computers = computers; self.update = update; voices = Voices(talk); super.init()
    voices.changed = { [weak self] in self?.refresh() }; update.changed = { [weak self] in self?.refresh() }
  }

  // Opened from the Dock, Finder or Spotlight: at General, with where the icon is and a way to start over.
  func openAgain() { again = true; open(.general); refresh() }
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
    window = w; if page == .phone { computers.look() }; ask(); refresh()
    let t = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.ask(); self?.refresh() } }
    RunLoop.main.add(t, forMode: .common); timer = t
  }
  func windowWillClose(_: Notification) { timer?.invalidate(); timer = nil; again = false; pick.cancel(); voices.close(); Look.forget(web); web = nil; window = nil }

  // What's asked of other programs: now and then, and only while you look at them. Never while drawing.
  func ask() {
    guard fake == nil, window != nil else { return }
    if looked.timeIntervalSinceNow < -5 {
      if page == .phone { phone.check() }
      if [.voices, .agents].contains(page), !talk.agents.looking { talk.agents.refresh() }
      looked = Date()
    }
    // The picked computer's link, for its QR code: asked for when it's about to show, and not again for a while when it can't be had.
    let all = computers.list; if !all.contains(where: { $0.id == pc }) { pc = "mac" }
    if computers.doing[pc] != nil { linked = nil }      // after a change, its new link
    if page == .phone, pc != "mac", computers.cached(pc) == nil, all.first(where: { $0.id == pc })?.state == .on, computers.doing[pc] == nil, linked.map({ $0.0 != pc || $0.1.timeIntervalSinceNow < -30 }) ?? true {
      linked = (pc, Date()); computers.link(pc) { [weak self] _ in self?.refresh() }
    }
  }
  func refresh() {
    if let fake { return now = fake }
    guard window != nil else { return }
    let list = talk.agents.list, all = computers.list, pc = all.contains(where: { $0.id == self.pc }) ? self.pc : "mac", link = pc == "mac" ? nil : computers.cached(pc)      // one that's gone: This Mac
    let s = Shown(talkBack: Settings.talkBack, fill: Settings.fill, sounds: Settings.sounds, login: page == .general ? Login.state : now.login, ready: Settings.ready, style: Settings.style, key: Settings.key, choosing: pick.on, wrong: pick.wrong, says: pick.says, mic: Permission.mic.ok, keys: Permission.keys.ok,
                  standard: Voice.standard, voices: Voice.all, added: Voice.added, own: Voice.owned(list.map(\.terminal)), getting: voices.getting, playing: talk.sampling, trouble: voices.trouble,
                  phone: phone.state, phoneOn: Settings.phone, awake: Settings.awake, computers: all, looking: computers.looking, missing: computers.missing, doing: computers.doing, failed: computers.failed, pc: pc, pcLink: link,
                  agents: list, target: talk.agents.target?.terminal, update: update.state, new: update.new, updates: Settings.updates, again: again)
    if s != now { now = s }
  }
  // Sends everything to the page. Only with the phone part open does that hold the link, in its QR code.
  private func draw() {
    let k = now.key, phone = page == .phone
    let s: [String: Any] = [
      "page": page.rawValue, "talkBack": now.talkBack, "fill": now.fill, "sounds": now.sounds, "login": ["on": now.login.on, "waiting": now.login == .waiting], "ready": now.ready, "style": now.style, "version": now.version, "update": Self.json(now.update), "new": now.new.map { ["version": $0.version, "notes": $0.notes, "size": "\(max(1, $0.size / 1_000_000)) MB"] } ?? [:], "updates": now.updates, "again": now.again,
      "key": ["name": k.title, "symbol": k.symbol, "note": k.note], "capturing": now.choosing, "wrong": now.wrong, "says": now.says, "mic": now.mic, "keys": now.keys,
      "voices": now.voices.map(Self.json), "more": Voice.catalog.filter { c in !now.voices.contains { $0.name == c.name } }.map(Self.json), "added": now.added.sorted(), "standard": now.standard,
      "getting": now.getting ?? "", "playing": now.playing ?? "", "trouble": now.trouble, "phoneOn": now.phoneOn, "awake": now.awake, "phone": Phone.json(now.phone, qr: phone),
      "computers": now.computers.map { Self.json($0, now.agents) }, "pc": now.pc, "pcQr": phone ? now.pcLink.flatMap(Phone.png) ?? "" : "", "looking": now.looking, "missing": now.missing,
      "doing": now.doing.mapValues { ["what": $0.what, "steps": $0.steps] }, "failed": now.failed.mapValues { f in (Self.dict(f.trouble) ?? [:]).merging(["what": f.what]) { $1 } },
      "target": now.target ?? "", "agents": now.agents.map { ["terminal": $0.terminal, "name": $0.name, "place": $0.place, "app": $0.app ?? "", "space": $0.space ?? "", "machine": $0.machine ?? "", "status": $0.status ?? "", "voice": now.own[$0.terminal] ?? ""] },
    ]
    web?.evaluateJavaScript("set(\(Bar.json(s)))")
  }
  private static func json(_ u: Update.State) -> [String: Any] {
    switch u { case .idle: ["at": "idle"]; case .checking: ["at": "checking"]; case .current: ["at": "current"]; case .ready: ["at": "ready"]; case .loading(let p): ["at": "loading", "percent": Int(p * 100)]; case .installing: ["at": "installing"]; case .failed(let why): ["at": "failed", "why": why] }
  }
  private static func json(_ v: Voice.One) -> [String: String] { ["name": v.name, "about": v.about] }
  private static func dict(_ v: some Encodable) -> [String: Any]? { (try? JSONEncoder().encode(v)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } }
  // A computer, with how many of your agents are on it: those whose terminal starts with one of its `machines`.
  private static func json(_ c: Computer, _ agents: [Agent]) -> [String: Any] {
    let n = agents.filter { a in c.machines?.contains(a.terminal.range(of: "/", options: .backwards).map { String(a.terminal[..<$0.lowerBound]) } ?? "") ?? false }.count
    return (dict(c) ?? [:]).merging(["agents": n, "setUp": c.setUp]) { $1 }
  }

  // ---- what you can do ----

  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let b = m.body as? [String: Any], let act = b["act"] as? String else { return }
    let arg = b["arg"] as? String ?? "", on = b["more"] as? Bool ?? false
    switch act {
    case "loaded": draw()
    case "page": if let p = Page(rawValue: arg) { page = p }
    case "talkBack": talkBack(on)
    case "fill": fill(on)
    case "sounds": sounds(on)
    case "login": Login.set(on)
    case "style": style(b["more"] as? String ?? "")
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
    case "resetAll": resetAll()
    case "pc": pc = arg
    case "pcAct": computers.act(arg, pc)
    case "pcPage": computers.act(on ? "on" : "off", pc)
    case "pcCopy": copyLink(of: pc)
    case "pcOk": computers.dismiss(pc)
    case "look": computers.look(again: true)
    case "copyText": copyText(arg)
    case "openUrl": if arg.hasPrefix("https://"), let u = URL(string: arg) { NSWorkspace.shared.open(u) }
    case "check": update.check()
    case "update": update.install()
    case "updates": Settings.updates = on
    case "releases": NSWorkspace.shared.open(URL(string: Update.releases)!)
    case "restart": Update.restart()
    case "source": NSWorkspace.shared.open(URL(string: "https://github.com/globaljake/yolasso")!)
    default: break
    }
    ask(); refresh()
  }

  func talkBack(_ on: Bool) { talk.talkBack(on) }
  func fill(_ on: Bool) { Settings.fill = on }
  func style(_ s: String) { talk.style(s) }      // the quick bar: "spotlight" or "orb", at once
  func sounds(_ on: Bool) { Settings.sounds = on; if on { Sounds.play(.reply) } }      // a taste of them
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
  func copyLink() { if let l = phone.link { copy(l) } }
  func copyLink(of id: String) { if id == "mac" { return copyLink() }; computers.link(id) { [weak self] l in if let l { self?.copy(l) } } }
  func resetLink() { phone.reset(); refresh() }
  // Lost your phone: this Mac's link first, then every other computer's.
  func resetAll() {
    if Settings.phone { phone.reset() }
    for c in computers.others where [.on, .off, .stuck].contains(c.state) { computers.act("reset", c.id) }
  }
  func runSetup() { setup.open(Settings.ready ? Setup.steps[0] : nil) }      // unfinished: where you were
}
