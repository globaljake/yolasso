// Checks the Settings window (SettingsWindow.swift) with made-up settings, voices and agents. Nothing is on the screen, and nothing
// of this Mac's is looked at or changed. With a folder after it, it also puts a picture of each part there.
//   cp Resources/{settings.html,look.css,look.js} .build/
//   swiftc -swift-version 5 -parse-as-library checks/settings.swift Sources/YoLasso/{SettingsWindow,Look,Voices,Keys,Gesture,Phone,Computers,Sounds,Update}.swift -o .build/check-settings && .build/check-settings [folder]
import AppKit
import WebKit

func log(_: String) {}
enum Settings { static var talkBack = true, fill = false, sounds = true, awake = false, phone = false, ready = true, voice = "Harper", key = TalkKey.rightOption, updates = true, looked = Date.distantPast, style = "spotlight" }
enum Model { static func fingerprint(_: URL) -> String? { "" } }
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
// What's run is only written down. A check can answer for it: `say` its lines, then `end`.
@MainActor final class Run {
  static var all: [[String]] = [], made: [Run] = []; let args: [String], line: (String) -> Void, ended: (Int32) -> Void
  init(_ path: String, _ args: [String], errors: Bool = false, input: Bool = false, line: ((String) -> Void)? = nil, ended: @escaping (Int32) -> Void = { _ in }) { self.args = args; self.line = line ?? { _ in }; self.ended = ended; Run.all.append(args); Run.made.append(self) }
  func stop() {}; func send(_: String) {}
  static func of(_ a: String...) -> Run? { made.last { Array($0.args.dropFirst()) == a } }
  func say(_ o: [String: Any]...) { for o in o { line(Bar.json(o)) } }; func end(_ code: Int32 = 0) { ended(code) }
}
@MainActor final class Talk {
  let agents = Agents(); var sampling: String?, keys = 0
  func sample(_ v: String) { sampling = v }; func hush() { sampling = nil }; var hushed = 0; func talkBack(_ on: Bool) { Settings.talkBack = on; if !on { hushed += 1 } }; func keyChanged() { keys += 1 }; func style(_ s: String) { Settings.style = s }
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
    _ = NSApplication.shared; NSApp.setActivationPolicy(.prohibited); setvbuf(stdout, nil, _IOLBF, 0)
    try? FileManager.default.createDirectory(atPath: Paths.data, withIntermediateDirectories: true)
    let talk = Talk(), phone = Phone(), setup = Setup(), computers = Computers(), s = SettingsWindow(talk, phone, setup, computers, Update())
    if CommandLine.arguments.count > 1 { pictures(s, CommandLine.arguments[1]); exit(0) }
    s.build(); let w = s.window!
    func js(_ c: String) -> String { Self.js(s, c) }
    func ready() { for _ in 0..<50 where js("document.querySelector('h1')?.innerText ?? ''").isEmpty { wait(0.1) } }; ready()
    func click(_ what: String) { _ = js("(document.querySelector(`\(what)`) ?? { click() { document.title = 'nothing to click' } }).click()"); wait(0.1); expect(js("document.title") != "nothing to click", "to click: \(what)"); _ = js("document.title = 'ok'") }
    func on(_ act: String) -> Bool { js("document.querySelector('[data-act=\(act)]').getAttribute('aria-checked')") == "true" }
    func text(_ what: String = "main") -> String { js("document.querySelector('\(what)')?.innerText ?? ''") }
    expect(text("h1") == "General" && js("document.querySelector('nav [aria-current=page]').innerText") == "General" && js("document.querySelectorAll('nav button').length") == "6", "it opens at General: \(text("h1"))")
    // What's changed here is there at once, and what's changed somewhere else shows up here.
    expect(js("document.querySelector('[data-act=speak]')") == "" && !text().contains("Conversation mode"), "no conversation mode to turn off")
    // The quick bar's style (0.8.8): a choice under Display, applied at once (Talk.style), and shown when it changes elsewhere.
    expect(js("document.querySelector('select[data-act=style]').value") == "spotlight" && text().contains("Display"), "Style: the Spotlight bar by default")
    _ = js("(() => { const e = document.querySelector('select[data-act=style]'); e.value = 'orb'; e.dispatchEvent(new Event('change', { bubbles: true })); return 1 })()"); wait(0.8)
    expect(Settings.style == "orb" && js("document.querySelector('select[data-act=style]').value") == "orb" && text().contains("glow while you talk"), "Orb, at once: \(Settings.style)")
    Settings.style = "spotlight"; wait(0.8); expect(js("document.querySelector('select[data-act=style]').value") == "spotlight", "changed somewhere else")
    click("[data-act=fill]"); expect(Settings.fill && on("fill"), "a switch works at once"); _ = js("document.querySelector('[data-act=fill]').focus()"); Settings.fill = false; wait(0.8); expect(!on("fill"), "changed somewhere else"); expect(js("document.activeElement.dataset.act") == "fill", "and the keyboard stays where it was")
    click("[data-act=login]"); expect(s.now.login == .waiting && text().contains("macOS wants your OK"), "as macOS has it"); Login.state = .off; wait(0.8); expect(!on("login") && !text().contains("macOS wants"), "also when you change it there")
    click("[data-act=setup]"); Settings.ready = false; wait(0.8); expect(text().contains("Finish it"), "not through setup yet"); click("[data-act=setup]"); expect(setup.opened == ["welcome", "where you were"], "onboarding again, or on from where you were: \(setup.opened)"); setup.opened = []; Settings.ready = true
    // The keyboard, in the sidebar.
    _ = js("document.querySelector('nav button').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))"); wait(0.2); expect(s.page == .talking && text("h1") == "Your talk key" && js("document.activeElement.dataset.arg") == "talking", "the arrow keys go through the sidebar")
    choosing(s, talk); wait(0.8); expect(text("#key em") == s.now.key.title, "the key you see is the one you chose"); click("[data-act=capture]"); expect(s.now.choosing && text().contains("Press the key you want") && js("document.querySelector('#key').className").contains("wait"), "choosing, in the page"); click("[data-act=capture]"); expect(!s.now.choosing, "and cancelled")
    // Sounds, on by default: off at once, and a taste of them when it's back on. (Respected everywhere: checks/conversation.swift, onboarding.swift.)
    var played: [Cue] = []; Sounds.out = { played.append($0) }
    expect(on("sounds") && text().contains("Play a short sound when it starts listening, sends and answers."), "Sounds, on")
    click("[data-act=sounds]"); expect(!Settings.sounds && !on("sounds") && played.isEmpty, "off, quietly"); Sounds.play(.start); expect(played.isEmpty, "and then none play")
    click("[data-act=sounds]"); expect(Settings.sounds && on("sounds") && played == [.reply], "on again, with a taste: \(played)"); Settings.sounds = false; wait(0.8); expect(!on("sounds"), "changed somewhere else"); Settings.sounds = true; wait(0.8)
    // Talk back, on by default: this Mac reads replies out loud. Off goes to the conversation (Talk.talkBack), which stops what's being read; the lasso menu has the same switch.
    expect(on("talkBack") && text().contains("Read replies out loud on this Mac."), "Talk back, on")
    click("[data-act=talkBack]"); expect(!Settings.talkBack && !on("talkBack") && talk.hushed == 1, "off at once, through the conversation")
    click("[data-act=talkBack]"); expect(Settings.talkBack && on("talkBack"), "on again"); Settings.talkBack = false; wait(0.8); expect(!on("talkBack"), "changed in the lasso menu: here too"); Settings.talkBack = true; wait(0.8); expect(on("talkBack"), "and back")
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
    others(s, computers, talk); click("[data-arg=about]"); expect(text().contains("Version") && text().contains("GitHub") && text().contains("Check for updates"), "about"); updates(s, text); click("[data-act=updates]"); expect(!Settings.updates && !on("updates"), "not once a day"); Settings.updates = true
    s.page = .general; expect(text().contains("Something not right?") && !text().contains("Yo Lasso is running"), "restart"); s.page = .voices; s.openAgain(); wait(0.2); expect(text("h1") == "General" && text().contains("It’s the lasso in your menu bar") && js("document.querySelectorAll('[data-act=restart]').length") == "1", "opened again: \(text())"); s.window?.orderOut(nil)
    // Closing.
    // Leaving the voices: what's still on its way isn't heard, and old trouble is gone.
    let late = Voice.catalog[20].name; s.page = .voices; s.hear(late); s.page = .general; Voice.coming?(true); expect(talk.sampling != late, "not once you've left"); s.page = .voices; s.hear(late); Voice.coming?(false); s.page = .general; s.page = .voices; wait(0.1); expect(s.now.trouble.isEmpty, "no old trouble"); s.page = .about; wait(0.1)
    s.hear("Harper"); s.window?.performClose(nil); w.close(); expect(talk.sampling == nil && s.window == nil && s.web == nil && Voice.tidied > 0, "closing stops the voice"); s.build(); ready(); expect(text("h1") == "Yo Lasso", "it opens where you were"); s.page = .phone; wait(0.2); expect(text("h1") == "Your phone", "or where it's told to"); s.window?.close()
    network()
    try? FileManager.default.removeItem(atPath: Paths.data); print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
  // ---- this Mac's Tailscale network, asked for at start: the check on links needs it, Settings open or not ----
  static func network() {
    expect(Phone.net(in: #"{"Self":{"DNSName":"studio.Tail9.ts.net."}}"#) == "tail9.ts.net", "the network from Tailscale's answer")
    expect(Phone.net(in: #"{"Self":{"DNSName":"studio.example.com."}}"#) == nil && Phone.net(in: "not json") == nil && Phone.net(in: "") == nil, "and nothing from anything else")
    let p = Phone(); Run.made = []; p.learnNet()
    if let r = Run.made.last(where: { $0.args == ["status", "--json"] }) {      // only where Tailscale is installed
      expect(p.net == nil, "not known before it answers"); r.say(["Self": ["DNSName": "studio.tail9.ts.net."]]); r.end(); expect(p.net == "tail9.ts.net", "known once it answers: \(p.net ?? "nil")")
      Run.made = []; p.learnNet(); expect(Run.made.isEmpty, "and kept: asked once")
    }
    var home = Computer(id: "h1", name: "home", state: .on); home.address = "https://home.tail9.ts.net"
    let link = "https://home.tail9.ts.net/?k=abc-1"
    expect(home.takes(link, net: "tail9.ts.net") && home.takes(link, net: nil), "its own address, in this network")
    expect(!home.takes(link, net: "tail2.ts.net"), "not when this Mac is in another network")
    var deep = home; deep.address = "https://a.home.tail9.ts.net"
    expect(!deep.takes("https://a.home.tail9.ts.net/?k=abc-1", net: "tail9.ts.net"), "not a name below a computer's")
  }
  // ---- your other computers, pretend ones: what computers.mjs would say ----

  static let fake = "https://home.tail1.ts.net/?k=not-a-real-key"
  static func others(_ s: SettingsWindow, _ c: Computers, _ talk: Talk) {
    func js(_ c: String) -> String { Self.js(s, c) }
    func text(_ what: String = "main") -> String { js("document.querySelector('\(what)')?.textContent ?? ''") }      // all of it, also what a window nobody sees hasn't laid out
    func click(_ what: String) { s.refresh(); wait(0.1); _ = js("(document.querySelector(`\(what)`) ?? { click() { document.title = 'nothing to click' } }).click()"); wait(0.15); expect(js("document.title") != "nothing to click", "to click: \(what)"); _ = js("document.title = 'ok'"); s.refresh(); wait(0.1) }
    func ran(_ a: String...) -> Bool { Run.all.contains { Array($0.dropFirst()) == a } }
    _ = js("document.head.insertAdjacentHTML('beforeend', '<style>* { animation: none !important; transition: none !important; }</style>')")      // a window nobody sees pauses them, half shown
    var copied: [String] = []; s.copy = { copied.append($0) }; s.copyText = { copied.append($0) }; c.net = { "tail1.ts.net" }
    talk.agents.list.append(Agent(terminal: "home/t9", name: "photo sorter", app: "Claude Code", machine: "home server", space: "", status: "idle"))
    expect(Run.of("list") != nil, "it looks when the phone part opens"); Run.all = []; s.page = .general; s.page = .phone; expect(!ran("list"), "and not again while it looks")
    // They come in one by one. The page stays simple until there's another.
    let list = Run.of("list")!; list.say(["ev": "computer", "id": "mac", "name": "This Mac", "state": "here", "machines": [""]]); s.refresh(); wait(0.2); expect(!text().contains("Pick a computer"), "only this Mac: as it was")
    let home: [String: Any] = ["ev": "computer", "id": "h1", "name": "home server", "state": "on", "version": "0.6", "old": true, "from": ["Rex"], "machines": ["home"], "user": "dev", "address": "https://home.tail1.ts.net", "key": "0123abcd"]
    let rest: [[String: Any]] = [["ev": "computer", "id": "w1", "name": "workshop", "state": "none", "from": ["Herdr"]], ["ev": "computer", "id": "s1", "name": "studio", "state": "gone", "from": ["Rex"]],
             ["ev": "computer", "id": "x1", "name": "<img src=x onerror=\"document.title='bad'\">a very long name for a computer that goes on and on", "state": "cannot", "trouble": ["code": "systemd", "say": "It has no systemd.", "run": "sudo apt install systemd"], "from": ["Rex"]],
             ["ev": "computer", "id": "b1", "name": "box", "state": "stuck", "trouble": ["code": "approve", "say": "Tailscale wants you to allow this once.", "url": "https://login.tailscale.com/a/fake"], "note": ["code": "linger", "say": "It stops when you sign out there.", "run": "loginctl enable-linger dev"], "from": ["Herdr"]]]
    list.say(home); for r in rest { list.say(r) }; list.say(["ev": "end", "missing": ["Herdr"]]); list.end(); s.refresh(); wait(0.3)
    let cards = js("[...document.querySelectorAll('.pcs button')].map((b) => b.innerText.trim().replace(/\\n+/g, ' / ')).join(' | ')")
    expect(cards.hasPrefix("This Mac / Off · 4 agents | home server / On · 1 agent | workshop / Not set up | studio / Can’t reach it | <img src=x") && cards.hasSuffix("box / Needs you"), "the list: \(cards)")
    expect(js("document.title") != "bad" && js("document.querySelector('main img')") == "", "a name is only a name"); expect(text().contains("Herdr didn’t answer"), "who didn't answer")
    expect(text().contains("Talk from anywhere") || text().contains("Not connected"), "This Mac is picked first")
    // One that's on: its code is asked for only now, and copied.
    click("[data-arg=h1]"); expect(s.pc == "h1" && ran("link", "h1"), "its link, when its code is about to show"); expect(text().contains("Getting its code"), "meanwhile")
    Run.of("link", "h1")!.say(["ev": "link", "link": fake]); Run.of("link", "h1")!.end(); wait(0.6)
    expect(js("document.querySelector('img.qr')?.src.slice(0, 22) ?? ''") == "data:image/png;base64," && text().contains("Scan it to reach home server") && text().contains("An update is ready"), "its code, and an update")
    // A name in a sentence stays on one line, whatever it's called, and a very long one is cut off beside the code.
    for n in ["4070-box", "a-very-long-computer-name-for-the-studio"] {
      let was = c.list; c.list = was.map { var x = $0; if x.id == "h1" { x.name = n }; return x }; s.refresh(); wait(0.2)
      let bad = js("[...document.querySelectorAll('main .name')].filter((e) => { const p = e.parentElement.getBoundingClientRect(), r = e.getBoundingClientRect(); return e.getClientRects().length !== 1 || r.height > 30 || (!e.closest('.row b') && r.right > p.right + 1); }).map((e) => e.parentElement.textContent).join('|') + ' of ' + (document.querySelectorAll('main .name').length > 2) + ' ' + (document.documentElement.scrollWidth <= innerWidth)")
      expect(bad == " of true true", "the name \(n): \(bad)"); c.list = was; s.refresh(); wait(0.1)
    }
    click("[data-act=pcCopy]"); expect(copied == [fake], "copied"); expect(Run.all.filter { $0.dropFirst().first == "link" }.count == 1, "the link is asked for once")
    // Reset asks first. Then it's done there, and it looks again.
    click("[data-act=ask][data-arg=reset]"); expect(text().contains("Every phone using home server needs the new code"), "reset asks"); click("[data-act=keep]"); expect(!text().contains("Reset the link?") && !ran("reset", "h1"), "never mind")
    click("[data-act=ask][data-arg=reset]"); click("[data-act=pcAct][data-arg=reset]"); expect(ran("reset", "h1") && text().contains("Resetting the link on home server"), "reset")
    // The wait rope (look.js) runs around a card while it's busy, with a yellow dot; it closes in green when it's done, or only fades when it failed.
    let rope = { (id: String) in js("(() => { const b = document.querySelector('.pcs [data-rope-id=pc-\(id)]'), p = b?.querySelector(':scope > svg.wr path'); return b.dataset.rope + ':' + (p ? p.style.stroke + ':' + p.getAnimations().length : '-') + ':' + !!b.querySelector('.pip') })()") }
    expect(rope("h1") == "busy:rgb(255, 201, 60):1:true" && rope("mac") == "done:-:false", "a rope around the busy card: \(rope("h1"))")
    _ = js("window.mm = matchMedia; matchMedia = (q) => (q.includes('reduced-motion') ? { matches: true } : mm(q)); ropes()"); expect(rope("h1") == "busy:rgb(255, 201, 60):0:true", "reduced motion: a still outline: \(rope("h1"))"); _ = js("matchMedia = mm; ropes()")
    Run.all = []; Run.of("reset", "h1")!.say(["ev": "done", "state": "on", "key": "4567cdef"]); Run.of("reset", "h1")!.end(); s.refresh()
    expect(rope("h1") == "done:rgb(62, 207, 142):1:false", "done: it closes in green: \(rope("h1"))"); expect(ran("list") && c.cached("h1") == nil, "and it looks again, without the old link")
    var home2 = home; home2["key"] = "4567cdef"; let again = Run.of("list")!; again.say(home2); for r in rest { again.say(r) }; again.end(); wait(0.6); expect(ran("link", "h1"), "the new link, for the new code"); expect(rope("h1") == "done:-:false", "then the rope is gone: \(rope("h1"))")
    // It's checked that the link did change: the same one again says so.
    var answered = Set<ObjectIdentifier>(); for _ in 0..<30 where c.failed["h1"] == nil { if let l = Run.made.last(where: { Array($0.args.dropFirst()) == ["link", "h1"] }), !answered.contains(ObjectIdentifier(l)) { answered.insert(ObjectIdentifier(l)); l.say(["ev": "link", "link": fake]); l.end() }; wait(0.1) }
    s.refresh(); wait(0.3); expect(c.failed["h1"]?.what == "reset" && text().contains("The link didn’t change"), "a reset that didn’t change it: \(c.failed["h1"].debugDescription) \(c.list.count) \(Run.made.filter { $0.args.contains("link") }.count) \(text().prefix(300))"); click("[data-act=pcOk]")
    // A link that isn't its own address, or from before a change, isn't taken.
    Run.all = []; s.refresh(); wait(0.1); let odd = Run.of("link", "h1") ?? { c.link("h1") { _ in }; return Run.of("link", "h1")! }(); odd.say(["ev": "link", "link": "https://other.tail1.ts.net/?k=x"]); odd.end(); expect(c.cached("h1") == nil, "not its own address")
    var stale: String? = "none"; Run.all = []; c.link("h1") { stale = $0 }; let slow = Run.of("link", "h1")!; c.act("on", "h1"); slow.say(["ev": "link", "link": fake]); slow.end(); expect(stale == nil && c.cached("h1") == nil, "from before a change")
    Run.of("on", "h1")!.end(); Run.of("list")?.say(home2); Run.of("list")?.end(); wait(0.3)
    // A new fingerprint: the link it had is forgotten.
    Run.all = []; c.link("h1") { _ in }; Run.of("link", "h1")!.say(["ev": "link", "link": fake]); Run.of("link", "h1")!.end(); expect(c.cached("h1") == fake, "taken"); c.look(again: true); home2["key"] = "89abcdef"; Run.of("list")!.say(home2); expect(c.cached("h1") == nil, "a new key, so not that link"); Run.of("list")!.end(); wait(0.6)
    Run.all = []; s.refresh(); wait(0.1); if let l = Run.of("link", "h1") { l.say(["ev": "link", "link": "https://home.tail1.ts.net/?k=another-fake"]); l.end() } else { c.link("h1") { _ in }; Run.of("link", "h1")!.say(["ev": "link", "link": "https://home.tail1.ts.net/?k=another-fake"]); Run.of("link", "h1")!.end() }; wait(0.3)
    // Lost your phone: every link, this Mac's first.
    Run.all = []; click("[data-act=ask][data-arg=resetAll]"); expect(text().contains("Reset every link?"), "reset every link asks"); click("[data-act=resetAll]"); expect(ran("reset", "h1") && !ran("reset", "w1") && !ran("reset", "s1"), "every one that has it")
    Run.of("reset", "h1")!.say(["ev": "done", "state": "on", "key": "fedcba98"]); Run.of("reset", "h1")!.end(); Run.of("list")?.say(home2); Run.of("list")?.end(); wait(0.6); Run.of("link", "h1")?.end(1); c.dismiss("h1"); Run.of("reset", "b1")?.end(); c.dismiss("b1"); Run.of("list")?.end(); wait(0.3)
    // An update that didn't work: the old one still does.
    click("[data-act=pcAct][data-arg=update]"); let up = Run.of("update", "h1")!; up.say(["ev": "step", "step": "copy"], ["ev": "error", "code": "download", "say": "Couldn’t download what it needs. The version it had still works.", "kept": true]); up.end(1); s.refresh(); wait(0.3)
    expect(text().contains("Couldn’t update home server") && text().contains("still works") && text().contains("Scan it to reach"), "an update that didn't work: \(text())"); click("[data-act=pcOk]"); expect(!text().contains("Couldn’t update"), "and OK")
    // One that isn't set up: asks first, and shows the four steps.
    click("[data-arg=w1]"); expect(text().contains("Reach workshop from your phone"), "not set up"); click("[data-act=ask][data-arg=setup]"); expect(text().contains("Install it on workshop?") && !ran("setup", "w1"), "it asks first")
    click("[data-act=pcAct][data-arg=setup]"); let set = Run.of("setup", "w1")!; set.say(["ev": "step", "step": "copy"], ["ev": "step", "step": "download"]); s.refresh(); wait(0.3)
    let steps = js("[...document.querySelectorAll('.steps li')].map((l) => l.innerText).join('|')"); expect(steps == "✓ Copying Yo Lasso over|● Downloading what it needs|○ Starting the phone companion app|○ Connecting with Tailscale", "the steps: \(steps)")
    expect(js("document.querySelector('[data-arg=w1] small').innerText") == "Setting up…", "and in the list"); expect(rope("w1") == "busy:rgb(255, 201, 60):1:true", "with its rope: \(rope("w1"))")
    set.say(["ev": "error", "code": "linger", "say": "It needs one command, once.", "run": "loginctl enable-linger dev"]); set.end(1); s.refresh(); wait(0.15)
    expect(rope("w1") == "failed:rgb(255, 201, 60):1:false", "failed: it only fades: \(rope("w1"))"); wait(0.6); expect(rope("w1") == "failed:-:false", "and goes"); wait(0.15)
    expect(text().contains("Couldn’t set up workshop") && text().contains("loginctl enable-linger dev"), "what went wrong, and what to run: \(text())"); click("[data-act=copyText]"); expect(copied.last == "loginctl enable-linger dev" && text().contains("Copied"), "the command, copied")
    click("[data-act=pcAct][data-arg=setup]"); expect(Run.all.filter { $0.dropFirst().elementsEqual(["setup", "w1"]) }.count == 2, "try again")
    // Can't be reached, can't have it, needs a hand.
    click("[data-arg=s1]"); expect(text().contains("Can’t reach studio") && !text().contains("Remove Yo Lasso"), "away"); Run.of("list")?.end(1); expect(c.list.count == 6, "a list cut short keeps them all"); Run.all = []; click("[data-act=look]"); expect(ran("list"), "try again looks again")
    click("[data-arg=x1]"); expect(text().contains("It has no systemd.") && text().contains("sudo apt install systemd"), "can't have it"); click("[data-arg=b1]"); expect(text().contains("box needs you") && js("document.querySelector('[data-act=openUrl]')?.dataset.arg ?? ''") == "https://login.tailscale.com/a/fake" && text().contains("loginctl enable-linger"), "needs a hand, with a page to open and what could be better: \(text().prefix(300))")
    // Remove asks first.
    click("[data-arg=h1]"); click("[data-act=ask][data-arg=remove]"); expect(text().contains("Remove it from home server?") && !ran("remove", "h1"), "remove asks first"); click("[data-act=pcAct][data-arg=remove]"); expect(ran("remove", "h1"), "removed")
    // Gone from the list: This Mac again.
    let last = Run.of("list")!; last.say(["ev": "computer", "id": "mac", "name": "This Mac", "state": "here"]); last.say(["ev": "end", "missing": []]); last.end(); Run.of("remove", "h1")?.end(); s.refresh(); wait(0.3)
    expect(s.now.pc == "mac" && !text().contains("Pick a computer"), "only this Mac again: \(s.pc) \(c.list.map(\.id)) \(text().prefix(300))"); s.page = .general
  }
  // A new version, from found to in place, and trouble on the way.
  static let next = Update.New(version: "0.6.2", notes: "Faster replies · Tables <b>on</b> the phone", page: "", zip: URL(string: "https://x.example")!, size: 115_000_000, sha: "")
  static func updates(_ s: SettingsWindow, _ text: (String) -> String) {
    var n = s.now
    for (state, new, want) in [(Update.State.current, nil, "You’re up to date"), (.checking, nil, "Looking for updates"), (.ready, next, "0.6.2 is ready"), (.ready, next, "Tables <b>on</b> the phone"), (.loading(0.42), next, "42% of 115 MB"), (.installing, next, "Putting 0.6.2 in place"), (.failed("No room."), next, "No room."), (.failed("No answer."), nil, "Try again")] as [(Update.State, Update.New?, String)] {
      n.update = state; n.new = new; s.fake = n; s.refresh(); wait(0.1); expect(text("main").contains(want), "update, \(want): \(text("main"))")
    }
    s.fake = nil; s.refresh(); wait(0.1)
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
    let keys = Keys(); var heard: [String] = [], clock = 0.0
    // Each look at the clock a second later: every press is a hold, so it says down and up (Gesture.swift; checks/talkkey.swift has the timing).
    keys.now = { clock += 1; return clock }
    keys.gesture = { o in switch o { case .warm: heard.append("down"); case .send: heard.append("up"); case .cancel: heard.append("never mind"); default: break } }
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
    shots += [("1b-login-waiting", .general, { $0.login = .waiting }, ""), ("1c-unfinished", .general, { $0.login = .off; $0.ready = false }, ""), ("1d-keyboard", .general, { _ in }, "document.querySelector('[data-act=fill]').focus()"), ("1e-again", .general, { $0.again = true }, ""),
              ("7b-current", .about, { $0.update = .current }, ""), ("7c-ready", .about, { $0.update = .ready; $0.new = next }, ""), ("7d-loading", .about, { $0.update = .loading(0.42); $0.new = next }, ""), ("7e-failed", .about, { $0.update = .failed("This account can’t change the app where it is. Download it and replace it yourself."); $0.new = next }, ""),
              ("2b-choosing", .talking, { $0.choosing = true }, ""), ("2c-wrong-key", .talking, { $0.choosing = true; $0.wrong = true; $0.says = "That won’t work. Press one of these, on its own: \(KeyPick.keys)." }, ""), ("2d-fn", .talking, { $0.key = .fn }, ""), ("2e-not-allowed", .talking, { $0.mic = false; $0.keys = false }, ""),
              ("3b-heard", .voices, { $0.playing = "Juniper" }, hear("Juniper")), ("3c-more-voices", .voices, { $0.playing = own }, more + hear(own)), ("3d-downloading", .voices, { $0.getting = own }, more + hear(own)), ("3e-added", .voices, { $0.voices.append(Voice.catalog[12]); $0.added = [far]; $0.own["t1"] = far }, hear(far)), ("3f-offline", .voices, { $0.trouble = "Couldn’t get \(own). Are you online?" }, more + hear(own)),
              ("4b-phone-off", .phone, { $0.phoneOn = false; $0.phone = .off }, ""), ("4c-connecting", .phone, { $0.phone = .working }, ""), ("4d-trouble", .phone, { $0.phone = .approve("") }, ""), ("4e-reset", .phone, { _ in }, "document.querySelector('[data-act=ask]').click()"), ("5b-no-agents", .agents, { $0.agents = [] }, "")]
    // Your other computers, made up.
    typealias T = Computer.Trouble
    let pcs = [Computer.mac, Computer(id: "h1", name: "home server", state: .on, version: "0.6", old: true, machines: ["home"]), Computer(id: "w1", name: "workshop", state: .none), Computer(id: "p1", name: "printer", state: .off, machines: ["printer"]),
               Computer(id: "s1", name: "studio", state: .gone, known: true), Computer(id: "b1", name: "box", state: .stuck, trouble: T(code: "approve", say: "Tailscale on box wants you to allow this once, on its website.", url: "https://login.tailscale.com/a/fake"), note: T(code: "linger", say: "The phone companion app on box stops when dev logs out. This keeps it on.", run: "sudo loginctl enable-linger dev")),
               Computer(id: "l1", name: "lab", state: .cannot, trouble: T(code: "systemd", say: "Yo Lasso needs systemd to keep its phone companion app running, and it and lab doesn’t have it (signed in as dev).", run: "sudo apt install systemd"))]
    let with = { (pc: String, change: @escaping (inout SettingsWindow.Shown) -> Void) -> (inout SettingsWindow.Shown) -> Void in { $0.computers = pcs; $0.pc = pc; $0.agents.append(Agent(terminal: "home/t9", name: "photo sorter", app: "Claude Code", machine: "home server", space: "", status: "idle")); change(&$0) } }
    let long = "a-computer-with-a-very-long-name-that-goes-on-and-on.example"
    shots += [("6a-computers-this-mac", .phone, with("mac") { _ in }, ""), ("6b-computer-on", .phone, with("h1") { $0.pcLink = "https://home.example.invalid/?k=not-a-real-key" }, ""), ("6b2-computer-on-rows", .phone, with("h1") { $0.pcLink = "https://home.example.invalid/?k=not-a-real-key" }, "document.querySelector('main').scrollTop = 999"), ("6i2-off-rows", .phone, with("p1") { _ in }, "document.querySelector('main').scrollTop = 999"), ("6l2-stuck-rows", .phone, with("b1") { _ in }, "document.querySelector('main').scrollTop = 999"), ("6c-getting-its-code", .phone, with("h1") { _ in }, ""),
              ("6d-not-set-up", .phone, with("w1") { _ in }, ""), ("6e-install-asks", .phone, with("w1") { _ in }, "document.querySelector('[data-act=ask][data-arg=setup]').click()"),
              ("6f-setting-up", .phone, with("w1") { $0.doing = ["w1": .init(what: "setup", steps: ["copy", "download"])] }, ""), ("6g-setup-failed", .phone, with("w1") { $0.failed = ["w1": .init(what: "setup", trouble: T(code: "linger", say: "The phone companion app on workshop stops when dev logs out. This keeps it on.", run: "sudo loginctl enable-linger dev"))] }, ""),
              ("6h-update-failed-kept", .phone, with("h1") { $0.pcLink = "https://home.example.invalid/?k=not-a-real-key"; $0.failed = ["h1": .init(what: "update", trouble: T(code: "download", say: "Couldn’t download what it needs. The version it had still works.", kept: true))] }, ""),
              ("6i-off", .phone, with("p1") { _ in }, ""), ("6j-cant-reach", .phone, with("s1") { _ in }, ""), ("6k-cannot", .phone, with("l1") { _ in }, ""), ("6l-stuck", .phone, with("b1") { _ in }, ""),
              ("6m-reset-asks", .phone, with("h1") { $0.pcLink = "https://home.example.invalid/?k=not-a-real-key" }, "document.querySelector('[data-act=ask][data-arg=reset]').click()"), ("6n-remove-asks", .phone, with("h1") { $0.pcLink = "https://home.example.invalid/?k=not-a-real-key" }, "document.querySelector('[data-act=ask][data-arg=remove]').click(); document.querySelector('main').scrollTop = 999"),
              ("6o-long-names", .phone, with("x1") { $0.computers.append(Computer(id: "x1", name: long, state: .none)); $0.computers[2].name = "<b>workshop</b> & “garage”" }, ""), ("6p-someone-missing", .phone, with("mac") { $0.missing = ["Herdr"] }, "")]
    for (name, page, change, first) in shots {
      var m = n; change(&m); s.page = page == .about ? .general : .about; s.fake = m; s.page = page; s.refresh(); wait(0.2); if !first.isEmpty { _ = js(s, "{ \(first) }") }; wait(0.3)
      // macOS stops drawing a page that's out of sight, so ask for a picture of it and lay that in the window, under its buttons.
      var shot: NSImage?, done = false; s.web!.takeSnapshot(with: nil) { i, _ in shot = i; done = true }; let until = Date() + 5; while !done, Date() < until { wait(0.02) }
      let over = NSImageView(frame: s.web!.bounds); over.image = shot; s.web!.addSubview(over); wait(0.2); defer { over.removeFromSuperview() }
      let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture"); p.arguments = ["-x", "-o", "-l\(w.windowNumber)", "\(out)/\(name).png"]; try? p.run(); p.waitUntilExit()      // this window only
    }
  }
}
