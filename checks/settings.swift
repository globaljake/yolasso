// Checks the Settings window (SettingsWindow.swift) with made-up settings, voices and agents. Nothing is on the screen, and nothing
// of this Mac's is looked at or changed. With a folder after it, it also puts a picture of each part there.
//   cp Resources/{settings.html,look.css,look.js} .build/
//   swiftc -swift-version 5 -parse-as-library checks/settings.swift Sources/YoLasso/{SettingsWindow,Look,Voices,Keys,Phone}.swift -o .build/check && .build/check [folder]
import AppKit
import WebKit

func log(_: String) {}
enum Settings { static var speak = true, fill = false, awake = false, phone = false, ready = true, voice = "Harper", key = TalkKey.rightOption }
enum Bar { static func json(_ v: Any) -> String { String(decoding: try! JSONSerialization.data(withJSONObject: v), as: UTF8.self) } }
enum Paths { static let node = "", data = NSTemporaryDirectory() + "yolasso-check-\(getpid())"; static func helper(_ p: String) -> String { p } }
enum Permission { case mic, keys; static var asked: [Permission] = []; var ok: Bool { self == .mic }; func ask() { Self.asked.append(self) } }
enum Login { enum State { case off, on, waiting; var on: Bool { self != .off } }; static var state = State.off; static func set(_ on: Bool) { state = on ? .waiting : .off }; static func openSettings() {} }
struct Agent: Equatable { var terminal: String, name: String; var app: String? = nil, machine: String? = nil, space: String? = nil, status: String? = nil; var place: String { [machine ?? "", space ?? ""].filter { !$0.isEmpty }.joined(separator: " / ") } }
@MainActor final class Agents {
  var looking = false, looks = 0; func refresh() { looks += 1 }
  var list = [Agent(terminal: "t1", name: "calendar", app: "Claude Code", machine: "", space: "work", status: "working"), Agent(terminal: "t2", name: "notes", app: "Codex", machine: "", space: "work", status: "idle"),
              Agent(terminal: "t3", name: "garden planner", app: "OpenCode", machine: "", space: "home", status: "done"), Agent(terminal: "t4", name: "billing", app: "Claude Code", machine: "server", space: "api", status: "blocked")]
  var target: Agent? { list.first }
}
@MainActor final class Run { static var all: [[String]] = []; init(_ path: String, _ args: [String], errors: Bool = false, line: ((String) -> Void)? = nil, ended: @escaping (Int32) -> Void = { _ in }) { Run.all.append(args) }; func stop() {} }
@MainActor final class Talk {
  let agents = Agents(); var sampling: String?, keys = 0
  func sample(_ v: String) { sampling = v }; func hush() { sampling = nil }; func converse(_ on: Bool) { Settings.speak = on }; func keyChanged() { keys += 1 }
}
@MainActor final class Setup { static let steps = ["welcome"]; var opened: [String] = []; func open(_ at: String? = nil) { opened.append(at ?? "where you were") } }
enum Voice {
  struct One: Codable, Equatable { var name: String, about: String }
  static let catalog = try! JSONDecoder().decode([One].self, from: Data(contentsOf: URL(fileURLWithPath: "helpers/catalog.json")))
  static var added: Set<String> = [], own: [String: String] = [:], coming: ((Bool) -> Void)?, tidied = 0
  static var all: [One] { Array(catalog.prefix(8)) + catalog.dropFirst(8).filter { added.contains($0.name) } }; static var standard: String { Settings.voice }
  static func owned(_: [String]) -> [String: String] { own }; static func pick(_ v: String?, for t: String) { own[t] = v }
  static func fetch(_ n: String, then: @escaping (Bool) -> Void) { if all.contains(where: { $0.name == n }) { then(true) } else { coming = then } }
  static func add(_ n: String) { added.insert(n) }; static func remove(_ n: String) { added.remove(n) }; static func doneTrying() { tidied += 1 }
}

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func main() {
    _ = NSApplication.shared; NSApp.setActivationPolicy(.prohibited)
    try? FileManager.default.createDirectory(atPath: Paths.data, withIntermediateDirectories: true)
    let talk = Talk(), phone = Phone(), setup = Setup(), s = SettingsWindow(talk, phone, setup)
    if CommandLine.arguments.count > 1 { pictures(s, CommandLine.arguments[1]); exit(0) }
    s.build(); let w = s.window!
    func js(_ c: String) -> String { Self.js(s, c) }
    func ready() { for _ in 0..<50 where js("document.querySelector('h1')?.innerText ?? ''").isEmpty { wait(0.1) } }; ready()
    func click(_ what: String) { _ = js("(document.querySelector(`\(what)`) ?? { click() { document.title = 'nothing to click' } }).click()"); wait(0.1); expect(js("document.title") != "nothing to click", "to click: \(what)"); _ = js("document.title = 'ok'") }
    func on(_ act: String) -> Bool { js("document.querySelector('[data-act=\(act)]').getAttribute('aria-checked')") == "true" }
    func text(_ what: String = "main") -> String { js("document.querySelector('\(what)')?.innerText ?? ''") }
    expect(text("h1") == "General" && js("document.querySelector('nav [aria-current=page]').innerText") == "General" && js("document.querySelectorAll('nav button').length") == "6", "it opens at General: \(text("h1"))")
    // What's changed here is there at once, and what's changed somewhere else shows up here.
    click("[data-act=speak]"); expect(!Settings.speak && !on("speak") && js("document.querySelector('[data-act=fill]').disabled") == "1", "a switch works at once"); _ = js("document.querySelector('[data-act=speak]').focus()"); Settings.speak = true; Settings.fill = true; wait(0.8); expect(on("speak") && on("fill"), "changed somewhere else"); expect(js("document.activeElement.dataset.act") == "speak", "and the keyboard stays where it was")
    click("[data-act=login]"); expect(s.now.login == .waiting && text().contains("macOS wants your OK"), "as macOS has it"); Login.state = .off; wait(0.8); expect(!on("login") && !text().contains("macOS wants"), "also when you change it there")
    click("[data-act=setup]"); Settings.ready = false; wait(0.8); expect(text().contains("Finish it"), "not through setup yet"); click("[data-act=setup]"); expect(setup.opened == ["welcome", "where you were"], "onboarding again, or on from where you were: \(setup.opened)"); setup.opened = []; Settings.ready = true
    // The keyboard, in the sidebar.
    _ = js("document.querySelector('nav button').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))"); wait(0.2); expect(s.page == .talking && text("h1") == "Your talk key" && js("document.activeElement.dataset.arg") == "talking", "the arrow keys go through the sidebar")
    choosing(s, talk); wait(0.8); expect(text("#key em") == s.now.key.title, "the key you see is the one you chose"); click("[data-act=capture]"); expect(s.now.choosing && text().contains("Press the key you want") && js("document.querySelector('#key').className").contains("wait"), "choosing, in the page"); click("[data-act=capture]"); expect(!s.now.choosing, "and cancelled")
    click("[data-act=keys]"); expect(Permission.asked == [.keys] && text().contains("Allowed") && js("document.querySelector('[data-act=mic]')") == "", "permissions")
    // Voices: hear, stop, one that has to be downloaded, add, make it the default, remove.
    func hear(_ v: String) { click("[data-act=hear][data-arg='\(v)']") }
    click("[data-arg=voices]"); expect(talk.agents.looks == 1, "a fresh list of agents"); hear("Miles"); expect(s.now.playing == "Miles" && Settings.voice == "Harper" && text("#heard").contains("Make it the default"), "hearing one changes nothing"); hear("Miles"); expect(s.now.playing == nil, "again stops it")
    click("[data-act=standard]"); expect(Settings.voice == "Miles" && text(".voices .sel b") == "Miles" && text("#heard").contains("Everyone’s default"), "the default"); hear("Harper"); click("[data-act=standard]"); expect(Settings.voice == "Harper", "and back")
    let far = Voice.catalog[12].name; hear("Harper"); click("[data-act=more]"); hear(far); expect(s.now.getting == far && talk.sampling == nil && text("#heard").contains("On its way"), "on its way"); hear("Harper"); Voice.coming?(true); expect(talk.sampling == "Harper", "one that comes late isn't heard"); expect(s.now.getting == nil, "and nothing is on its way")
    hear(far); Voice.coming?(true); wait(0.1); click("[data-act=add]"); Voice.coming?(false); wait(0.1); expect(text("#heard").contains("online") && !s.now.added.contains(far), "offline"); click("[data-act=add]"); Voice.coming?(true); wait(0.1); expect(s.now.added == [far] && s.now.trouble.isEmpty && text("#heard").contains("Remove"), "added")
    func give(_ v: String) { _ = js("{ const e = document.querySelector('select[data-arg=t2]'); e.value = '\(v)'; e.dispatchEvent(new Event('change', { bubbles: true })) }"); wait(0.1) }
    give(far); wait(0.8); expect(s.now.own == ["t2": far] && js("document.querySelector('select[data-arg=t2]').value + document.querySelector('select[data-arg=t1]').value") == far, "given"); give(""); click("[data-act=remove]"); expect(s.now.added.isEmpty && Voice.own.isEmpty, "and back")
    // Names that look like code are only names.
    talk.agents.list[0].name = "<img src=x onerror=\"document.title='bad'\">'`"; talk.agents.list[0].terminal = "\"><b id=bad>"; wait(0.8); expect(text().contains("<img src=x") && js("document.title") != "bad" && js("document.querySelector('#bad')") == "", "a name is a name here"); click("[data-arg=agents]"); wait(0.2); expect(text().contains("<img src=x") && js("document.title") != "bad" && js("document.querySelector('#bad, main img')") == "", "and here")
    expect(text().contains("server") && text().contains("Needs you") && text().contains("Talking to"), "the herd")
    // The phone.
    click("[data-arg=phone]"); expect(!text().contains("awake while plugged in"), "only the switch while it's off"); s.phone(true); expect(Settings.phone || setup.opened == ["phone"], "on, or the setup it needs first"); Run.all = []; Settings.phone = true; try? Data("k".utf8).write(to: URL(fileURLWithPath: Paths.data + "/phone.key")); var m = s.now; m.phoneOn = true; m.phone = .on("https://example.invalid/not-a-real-link"); s.fake = m; s.refresh(); wait(0.2)
    expect(js("document.querySelector('img.qr').src.slice(0, 22)") == "data:image/png;base64,", "the code"); click("[data-act=ask]"); expect(text().contains("Reset the link?") && FileManager.default.fileExists(atPath: Paths.data + "/phone.key"), "it asks first"); click("[data-act=keep]"); expect(!text().contains("Reset the link?"), "never mind"); click("[data-act=ask]"); s.fake = nil; click("[data-act=reset]")
    expect(!FileManager.default.fileExists(atPath: Paths.data + "/phone.key") && s.now.phone == .working && js("document.querySelector('img.qr')") == "", "a reset throws the key away, and the old code is gone at once"); click("[data-act=phone]"); expect(!Settings.phone, "off")
    click("[data-arg=about]"); expect(text().contains("Version") && text().contains("GitHub"), "about")
    // Closing.
    // Leaving the voices: what's still on its way isn't heard, and old trouble is gone.
    let late = Voice.catalog[20].name; s.page = .voices; s.hear(late); s.page = .general; Voice.coming?(true); expect(talk.sampling != late, "not once you've left"); s.page = .voices; s.hear(late); Voice.coming?(false); s.page = .general; s.page = .voices; wait(0.1); expect(s.now.trouble.isEmpty, "no old trouble"); s.page = .about; wait(0.1)
    s.hear("Harper"); s.window?.performClose(nil); w.close(); expect(talk.sampling == nil && s.window == nil && s.web == nil && Voice.tidied > 0, "closing stops the voice"); s.build(); ready(); expect(text("h1") == "Yo Lasso", "it opens where you were"); s.page = .phone; wait(0.2); expect(text("h1") == "Your phone", "or where it's told to"); s.window?.close()
    try? FileManager.default.removeItem(atPath: Paths.data); print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
  static func js(_ s: SettingsWindow, _ code: String) -> String {
    var out: String?; s.web?.evaluateJavaScript(code) { v, e in out = e.map { "\($0)" } ?? (v is NSNull ? "" : v.map { "\($0)" } ?? "") }
    let until = Date() + 5; while out == nil, Date() < until { wait(0.01) }; return out ?? "no answer"
  }

  // ---- the talk key ----

  // Pressed as if this window is in front. The raw numbers say which of a left/right pair it is.
  static func press(_ code: UInt16, _ flags: UInt = 0, typed: Bool = false) {
    NSApp.sendEvent(NSEvent.keyEvent(with: typed ? .keyDown : .flagsChanged, location: .zero, modifierFlags: .init(rawValue: flags), timestamp: 0, windowNumber: 0, context: nil, characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: code)!)
  }
  static func choosing(_ s: SettingsWindow, _ talk: Talk) {
    // The talk key itself, listening before and after the one that chooses.
    let keys = Keys(); var heard: [String] = []; keys.down = { heard.append("down") }; keys.up = { heard.append("up") }; keys.shortcut = { heard.append("never mind") }
    func listen() -> Any { NSEvent.addLocalMonitorForEvents(matching: [.flagsChanged, .keyDown]) { e in MainActor.assumeIsolated { keys.see(e) }; return e }! }
    func tap(_ k: TalkKey) { press(k.code, k.bit); wait(0.05); press(k.code); wait(0.05) }
    var first = listen(); tap(.rightOption); expect(heard == ["down", "up"], "the talk key listens: \(heard)")
    for k in TalkKey.allCases.reversed() { for late in [false, true] {
      heard = []; s.chooseKey(); expect(s.now.choosing, "choosing"); if late { NSEvent.removeMonitor(first); first = listen() }
      tap(k); expect(Settings.key == k && s.now.key == k && !s.now.choosing && heard.isEmpty, "\(k), and it doesn't listen yet: \(heard)"); tap(k); expect(heard == ["down", "up"], "\(k) listens from then on: \(heard)")
    } }
    expect(talk.keys == 14, "the bar knows"); heard = []
    // What can't be it says so, and you can still choose.
    for (what, code, flags, typed) in [("a letter", 0, 0, true), ("Command-W", 13, 0x100008, true), ("left Shift", 56, 0x20002, false), ("Caps Lock", 57, 0x10000, false), ("two at once", 61, 0x80060, false)] as [(String, UInt16, UInt, Bool)] {
      s.chooseKey(); let says = s.now.says; press(code, flags, typed: typed); expect(s.now.choosing && s.now.wrong && s.now.says != says && s.now.says.contains("Fn") && Settings.key == .rightOption, what); s.chooseKey(); expect(!s.now.choosing && !s.now.wrong, "clicking again stops it"); wait(0.05)
    }
    s.chooseKey(); press(56); expect(!s.now.wrong, "letting go of one isn't a press"); press(0, typed: true); tap(.leftControl); expect(Settings.key == .leftControl, "after a wrong one"); heard = []
    s.chooseKey(); s.chooseKey(); s.chooseKey(); wait(0.05); expect(s.now.choosing && KeyPick.busy, "off and on again at once"); s.chooseKey(); wait(0.05); expect(!KeyPick.busy, "and over")
    // Never mind.
    for (what, stop) in [("Esc", { press(53, typed: true) }), ("another part", { s.page = .voices; s.page = .talking }), ("to the back", { NotificationCenter.default.post(name: NSWindow.didResignKeyNotification, object: s.window) }), ("closed", { s.window?.close(); s.build() })] as [(String, () -> Void)] {
      s.chooseKey(); stop(); expect(!s.now.choosing, what); wait(0.05); tap(.rightOption); expect(Settings.key == .leftControl && heard.isEmpty, "\(what) keeps the key you had"); tap(.leftControl); expect(heard == ["down", "up"], "\(what), then talk"); heard = []
    }
    // Held while you start choosing: what you were saying isn't sent.
    press(59, 0x1); s.chooseKey(); press(59); expect(heard == ["down", "never mind"], "held: \(heard)"); s.chooseKey(); NSEvent.removeMonitor(first); wait(0.05); talk.agents.looks = 0
  }

  // ---- pictures ----

  // Far off the screen, and drawn as if it's in front.
  static func inFront() {
    let yes: @convention(block) (AnyObject) -> Bool = { _ in true }
    for (c, names) in [(NSWindow.self as AnyClass, ["isKeyWindow", "isMainWindow", "hasKeyAppearance", "hasMainAppearance", "_hasActiveAppearance", "_hasKeyAppearance", "_hasMainAppearance", "_hasActiveControls"]), (NSApplication.self, ["isActive"])] {
      for n in names { if let m = class_getInstanceMethod(c, Selector((n))) { method_setImplementation(m, imp_implementationWithBlock(yes)) } }
    }
  }
  static func pictures(_ s: SettingsWindow, _ out: String) {
    guard CGPreflightScreenCaptureAccess() else { return print("no pictures: the program you run this in may not record the screen, and this doesn't ask") }
    NSApp.setActivationPolicy(.accessory); inFront(); var n = SettingsWindow.Shown(); let talk = Agents()
    n.mic = true; n.keys = true; n.standard = "Harper"; n.voices = Array(Voice.catalog.prefix(8)); n.own = ["t2": "Miles"]; n.agents = talk.list; n.target = "t1"
    n.phoneOn = true; n.phone = .on("https://example.invalid/not-a-real-link"); n.login = .on; s.fake = n; s.build()
    n.version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? NSDictionary(contentsOfFile: "Resources/Info.plist")?["CFBundleShortVersionString"] as? String ?? ""; n.says = "It can be \(KeyPick.keys). Esc keeps Right Option."; s.fake = n; s.refresh()
    let w = s.window!; w.setFrameOrigin(.init(x: -30000, y: 0)); w.orderFrontRegardless(); for n in [NSWindow.didBecomeKeyNotification, NSWindow.didBecomeMainNotification] { NotificationCenter.default.post(name: n, object: w) }
    wait(1); _ = js(s, "document.body.classList.add('still')")
    // Each part, and then what else it can look like. The last one is what's clicked first.
    let far = Voice.catalog[12].name, own = Voice.catalog[9].name, hear = { (v: String) in "document.querySelector(`[data-arg='\(v)']`).click();" }, more = "document.querySelector('[data-act=more]').click();"
    var shots: [(String, SettingsWindow.Page, (inout SettingsWindow.Shown) -> Void, String)] = SettingsWindow.Page.allCases.enumerated().map { ("\($0 + 1)-\($1.rawValue)", $1, { _ in }, "") }
    shots += [("1b-login-waiting", .general, { $0.login = .waiting }, ""), ("1c-quiet-and-unfinished", .general, { $0.speak = false; $0.login = .off; $0.ready = false }, ""), ("1d-keyboard", .general, { _ in }, "document.querySelector('[data-act=fill]').focus()"),
              ("2b-choosing", .talking, { $0.choosing = true }, ""), ("2c-wrong-key", .talking, { $0.choosing = true; $0.wrong = true; $0.says = "That won’t work. Press one of these, on its own: \(KeyPick.keys)." }, ""), ("2d-fn", .talking, { $0.key = .fn }, ""), ("2e-not-allowed", .talking, { $0.mic = false; $0.keys = false }, ""),
              ("3b-heard", .voices, { $0.playing = "Juniper" }, hear("Juniper")), ("3c-more-voices", .voices, { $0.playing = own }, more + hear(own)), ("3d-downloading", .voices, { $0.getting = own }, more + hear(own)), ("3e-added", .voices, { $0.voices.append(Voice.catalog[12]); $0.added = [far]; $0.own["t1"] = far }, hear(far)), ("3f-offline", .voices, { $0.trouble = "Couldn’t get \(own). Are you online?" }, more + hear(own)),
              ("4b-phone-off", .phone, { $0.phoneOn = false; $0.phone = .off }, ""), ("4c-connecting", .phone, { $0.phone = .working }, ""), ("4d-trouble", .phone, { $0.phone = .approve("") }, ""), ("4e-reset", .phone, { _ in }, "document.querySelector('[data-act=ask]').click()"), ("5b-no-agents", .agents, { $0.agents = [] }, "")]
    for (name, page, change, first) in shots {
      var m = n; change(&m); s.page = page == .about ? .general : .about; s.fake = m; s.page = page; s.refresh(); wait(0.2); if !first.isEmpty { _ = js(s, "{ \(first) }") }; wait(0.3)
      // macOS stops drawing a page that's out of sight, so ask for a picture of it and lay that in the window, under its buttons.
      var shot: NSImage?, done = false; s.web!.takeSnapshot(with: nil) { i, _ in shot = i; done = true }; let until = Date() + 5; while !done, Date() < until { wait(0.02) }
      let over = NSImageView(frame: s.web!.bounds); over.image = shot; s.web!.addSubview(over); wait(0.2); defer { over.removeFromSuperview() }
      let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture"); p.arguments = ["-x", "-o", "-l\(w.windowNumber)", "\(out)/\(name).png"]; try? p.run(); p.waitUntilExit()      // this window only
    }
  }
}
