// Checks the last step of onboarding (Setup.swift, Resources/setup.html): which computers host the phone companion app, putting it
// on them, and their codes. The computers are pretend: what computers.mjs would say is said by the check, and nothing is run.
// The window is never on the screen. With a folder after it, it also puts a picture of each screen there.
//   cp Resources/{setup.html,look.css,look.js} .build/
//   swiftc -swift-version 5 -parse-as-library checks/onboarding.swift Sources/YoLasso/{Setup,Look,Keys,Gesture,Phone,Computers,Sounds}.swift -o .build/check-onboarding && .build/check-onboarding [folder]
import AppKit
import WebKit

func log(_: String) {}
enum Settings { static var awake = false, phone = true, ready = false, sounds = true, voice = "Harper", key = TalkKey.rightOption; static var step: String? }
enum Bar { static func json(_ v: Any) -> String { String(decoding: try! JSONSerialization.data(withJSONObject: v), as: UTF8.self) } }
enum Paths { static let node = "", data = NSTemporaryDirectory() + "yolasso-check-\(getpid())", hasAgentsApp = true; static func helper(_ p: String) -> String { p }; static func model() -> String? { nil } }
enum Permission { case mic, keys; func openSettings() {} }
struct Agent { var terminal = "t1", name = "calendar"; var app: String?, machine: String?, space: String? }
@MainActor final class Agents { var list = [Agent()], looking = false; var target: Agent? { list.first }; func refresh() {}; func pick(_: Agent) {} }
@MainActor final class Ears { func load(_: String?) {} }
@MainActor final class Talk {
  let agents = Agents(), ears = Ears(); var deaf = false, tryOut: ((String) -> Void)?
  func hush() {}; func keyChanged() {}; func listenForKeys() {}; func sample(_: String) {}
}
@MainActor final class Model { enum State: Equatable { case ready, failed, loading(Double), checking, missing }; var state = State.ready, text = "", changed: () -> Void = {}; func download() {} }
enum Voice { struct One { var name: String, about: String }; static let all: [One] = [], ours: [String] = []; static var standard: String { "Harper" }; static func teach() {} }
// What's run is only written down. The check answers for it: `say` its lines, then `end`.
@MainActor final class Run {
  static var made: [Run] = []; let args: [String], line: (String) -> Void, ended: (Int32) -> Void
  init(_ path: String, _ args: [String], errors: Bool = false, input: Bool = false, line: ((String) -> Void)? = nil, ended: @escaping (Int32) -> Void = { _ in }) { self.args = Array(args.dropFirst()); self.line = line ?? { _ in }; self.ended = ended; Run.made.append(self) }
  func stop() {}; func send(_: String) {}
  static func of(_ a: String...) -> Run? { made.last { $0.args == a } }
  func say(_ o: [String: Any]...) { for o in o { line(Bar.json(o)) } }; func end(_ c: Int32 = 0) { ended(c) }
  static func ran(_ a: String...) -> Bool { made.contains { $0.args == a } }
}

@main @MainActor struct Check {
  static var failed = false, setup: Setup!, out: String?
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func js(_ code: String) -> String {
    var r: String?; setup.page?.evaluateJavaScript(code) { v, e in r = e.map { "\($0)" } ?? (v is NSNull ? "" : v.map { "\($0)" } ?? "") }
    let until = Date() + 5; while r == nil, Date() < until { wait(0.01) }; return r ?? "no answer"
  }
  static func text(_ q: String = "main") -> String { js("document.querySelector('\(q)')?.innerText ?? ''") }
  static func click(_ q: String) { setup.draw(); wait(0.1); _ = js("(document.querySelector(`\(q)`) ?? { click() { document.title = 'nothing to click' } }).click()"); wait(0.15); expect(js("document.title") != "nothing to click", "to click: \(q)"); _ = js("document.title = 'ok'"); setup.draw(); wait(0.15) }
  static func shot(_ name: String) {
    guard let out else { return }; setup.draw(); wait(0.4); _ = js("document.body.classList.add('still'); for (const e of document.querySelectorAll('main *')) e.style.animation = 'none'"); wait(0.2)
    var done = false; setup.picture { i in if let i, let t = i.tiffRepresentation, let p = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: "\(out)/\(name).png")) }; done = true }
    let until = Date() + 5; while !done, Date() < until { wait(0.02) }; _ = js("document.body.classList.remove('still')")
  }
  static func computer(_ id: String, _ name: String, _ state: String, _ more: [String: Any] = [:]) -> [String: Any] { ["ev": "computer", "id": id, "name": name, "state": state].merging(more) { $1 } }

  static func main() {
    setvbuf(stdout, nil, _IOLBF, 0); _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory); out = CommandLine.arguments.dropFirst().first
    try? FileManager.default.createDirectory(atPath: Paths.data, withIntermediateDirectories: true); defer { try? FileManager.default.removeItem(atPath: Paths.data) }
    let phone = Phone(), computers = Computers(); setup = Setup(Talk(), Model(), phone, computers)
    setup.fake = ["phone": ["at": "on", "qr": Phone.png("https://example.invalid/not-a-real-link") ?? ""]]      // this Mac is connected, with a code that leads nowhere
    setup.build(); let w = setup.window!; w.setFrameOrigin(.init(x: -30000, y: 0)); w.orderFrontRegardless(); wait(0.8)

    // Only this Mac: today's screen, with no question.
    setup.go("phone"); expect(Run.ran("list"), "it looks for your computers"); let first = Run.of("list")!
    first.say(computer("mac", "This Mac", "here")); first.say(["ev": "end", "missing": []]); first.end(); setup.draw(); wait(0.3)
    expect(text("h1") == "Talk from your phone" && !text().contains("Host"), "only this Mac: \(text("h1"))"); shot("7a-only-this-mac")

    // Others: this Mac and the ones that can have it start ticked. One away and a Mac are greyed, with why.
    click("#back"); expect(text("h1") != "Talk from your phone", "back"); setup.go("phone"); computers.look(again: true); let list = Run.made.last!
    let others = [computer("mac", "This Mac", "here"), computer("h1", "home server", "on", ["machines": ["home"], "address": "https://home.tail1.ts.net"]), computer("w1", "workshop", "none"), computer("p1", "printer", "off"), computer("k1", "kiosk", "stuck"), computer("b1", "build box", "busy", ["doing": "update"]),
                  computer("s1", "studio", "gone"), computer("m1", "studio mac", "cannot", ["trouble": ["code": "mac", "say": "studio mac runs the Yo Lasso app itself."]]),
                  computer("i1", "old mac", "cannot", ["trouble": ["code": "intel", "say": "old mac is an Intel Mac."]]), computer("r1", "far mac", "gone", ["trouble": ["code": "remote-login", "say": "Can’t connect."]])]
    for c in others { list.say(c) }; list.say(["ev": "end", "missing": []]); list.end(); setup.draw(); wait(0.3)
    expect(text("h1") == "Host your phone companion app" && text().contains("More than one is fine"), "the question: \(text("h1"))")
    let rows = js("[...document.querySelectorAll('.pick .row')].map((r) => r.querySelector('b').innerText + (r.getAttribute('aria-checked') === 'true' ? ' ✓' : '') + (r.classList.contains('no') ? ' (grey)' : '')).join('|')")
    expect(rows == "This Mac ✓|home server ✓|workshop ✓|printer ✓|kiosk ✓|build box ✓|studio (grey)|studio mac (grey)|old mac (grey)|far mac (grey)", "the boxes: \(rows)")
    expect(Run.ran("follow", "b1"), "one that's busy is followed"); Run.of("follow", "b1")!.say(["ev": "done", "state": "on"]); Run.of("follow", "b1")!.end(); Run.made.last.map { if $0.args.first == "list" { for c in others { $0.say(c["id"] as? String == "b1" ? computer("b1", "build box", "on") : c) }; $0.end() } }; setup.draw(); wait(0.2)
    expect(text().contains("Can’t reach it right now") && text().contains("Already runs Yo Lasso") && text().contains("Needs an Apple silicon Mac") && text().contains("Turn on Remote Login there: System Settings → General → Sharing") && !text().contains("Serves") && !text().contains("around the clock"), "why: only what's in the way")
    expect(text("#next") == "Start hosting" && !Run.made.contains { ["setup", "on"].contains($0.args.first) }, "nothing is put anywhere before Start hosting")
    click(".row[data-arg=s1]"); expect(js("document.querySelector('.row[data-arg=s1]').getAttribute('aria-checked')") == "false", "a grey one can't be ticked")
    click(".row[data-arg=p1]"); click(".row[data-arg=p1]"); click(".row[data-arg=w1]"); shot("7b-pick"); _ = js("document.querySelector('.pick').scrollTop = 999"); shot("7b2-pick-greyed")
    expect(js("document.querySelector('.row[data-arg=w1]').getAttribute('aria-checked')") == "false" && js("document.querySelector('.row[data-arg=w1] small') === null") == "1", "unticked"); click(".row[data-arg=w1]")
    click(".row[data-arg=mac]")      // unticked: its page stays as it is
    // Start hosting: one row each. One that fails doesn't stop you.
    click("#next"); expect(Run.ran("setup", "w1") && Run.ran("on", "p1") && Run.ran("on", "k1") && !Run.ran("setup", "k1") && !Run.ran("setup", "h1") && !Run.ran("on", "h1"), "on the ones that need it, and only them")
    expect(Settings.phone && !Run.made.contains { $0.args.contains("serve") }, "unticking this Mac leaves its page on"); click("#back"); click(".row[data-arg=mac]"); click("#next")
    Run.of("setup", "w1")!.say(["ev": "step", "step": "copy"], ["ev": "step", "step": "download"]); setup.draw(); wait(0.2)
    let busy = js("[...document.querySelectorAll('.steps .row')].map((r) => r.innerText.replace(/\\n+/g, ' ')).join('|')")
    expect(text("h1") == "Setting up your computers…" && busy.contains("This Mac Ready") && busy.contains("home server Ready") && busy.contains("workshop Downloading what it needs") && js("document.querySelector('#next').disabled") == "1", "one row each: \(busy)"); shot("7c-starting")
    // The wait rope (look.js) runs around each busy row, with a yellow dot where the "…" was; none around the ready ones.
    let ropes = { js("[...document.querySelectorAll('.steps .row')].map((r) => r.dataset.ropeId.slice(5) + ':' + r.dataset.rope + ':' + (r.querySelector(':scope > svg.wr path')?.style.stroke ?? '-') + ':' + (r.querySelector(':scope > svg.wr path')?.getAnimations().length ?? 0)).join('|')") }
    expect(ropes() == "mac:done:-:0|h1:done:-:0|w1:busy:rgb(255, 201, 60):1|p1:busy:rgb(255, 201, 60):1|k1:busy:rgb(255, 201, 60):1|b1:done:-:0", "a rope around each busy row: \(ropes())")
    expect(js("String([...document.querySelectorAll('.steps .row[data-rope=busy]')].every((r) => r.querySelector('.num .pip') && !r.querySelector('.num').textContent.includes('…')))") == "true", "and a dot, not …")
    let dash = js("(() => { const p = document.querySelector('.row[data-rope-id=host-w1] > svg.wr path'), L = p.getTotalLength(); return Math.abs(parseFloat(p.style.strokeDasharray) - L * .16) < 1 && p.style.strokeWidth === '2.5' && p.getAnimations()[0].effect.getTiming().duration === 1700 })()")
    expect(dash == "1", "a sixth of the way round, a lap in 1.7 s: \(dash)")
    _ = js("window.mm = matchMedia; matchMedia = (q) => (q.includes('reduced-motion') ? { matches: true } : mm(q)); ropes()")
    expect(js("String([...document.querySelectorAll('.row[data-rope=busy] > svg.wr path')].every((p) => !p.getAnimations().length && !p.style.strokeDasharray && p.style.strokeWidth === '1.5'))") == "true", "reduced motion: a still, thin outline")
    _ = js("matchMedia = mm; ropes()"); expect(ropes().contains("w1:busy:rgb(255, 201, 60):1"), "and moving again")
    click("#back"); expect(text("h1") == "Host your phone companion app", "back while it works"); _ = js("document.querySelector('#next').click()"); wait(0.2)
    expect(Run.made.filter { $0.args == ["setup", "w1"] }.count == 1, "and on again, without starting it twice")
    Run.of("on", "p1")!.say(["ev": "done", "state": "on"]); Run.of("on", "p1")!.end(); Run.of("on", "k1")!.end(); Run.of("follow", "b1")?.end()
    Run.of("setup", "w1")!.say(["ev": "error", "code": "linger", "say": "The phone companion app on workshop stops when dev logs out. This keeps it on.", "run": "sudo loginctl enable-linger dev"]); Run.of("setup", "w1")!.end(1)
    let again = Run.of("list")!; for c in others { again.say(["p1", "k1", "b1"].contains(c["id"] as? String) ? computer(c["id"] as! String, c["name"] as! String, "on") : c) }; again.say(["ev": "end", "missing": []]); again.end(); setup.draw(); wait(0.2)
    expect(ropes().contains("p1:done:rgb(62, 207, 142)") && ropes().contains("w1:failed:rgb(255, 201, 60)"), "done: the rope closes in green; failed: it only fades: \(ropes())")
    expect(js("String(document.querySelector('.row[data-rope-id=host-p1] .num').getAnimations().length === 1)") == "true", "and the check pops in"); wait(0.5)
    expect(!ropes().contains("rgb"), "then they're gone: \(ropes())")
    expect(text("h1") == "One computer needs a hand" && text().contains("stops when dev logs out") && js("document.querySelector('#next').disabled") == "0" && text("#hint").contains("Settings"), "a failure: say why, and carry on: \(text())"); shot("7d-one-failed")
    var copied: [String] = []; setup.copy = { copied.append($0) }; click("[data-act=copyText]"); expect(copied == ["sudo loginctl enable-linger dev"] && text().contains("Copied"), "its command, to copy: \(copied)")
    // The codes: another computer's first, with the others to pick.
    click("#next"); expect(text("h1") == "Talk from your phone" && text("main p") == "Scan the code to open the companion app hosted on home server." && text(".codes .on") == "home server" && text(".facts").contains("Point your phone’s camera here") && text(".facts").contains("Then tap the link that pops up.") && text(".facts").contains("It goes over your Tailscale. Your phone needs Tailscale too.") && text("#hint") == "" && text(".store").contains("Prefer an app? Get Yo Lasso for iPhone") && text(".store button") == "App Store", "the codes: \(text())")
    expect(Run.ran("link", "h1") && !Run.ran("link", "p1"), "only the code on screen is asked for")
    // A code that can't be had: no asking again and again, and it says so.
    Run.of("link", "h1")!.end(1); wait(0.3); for _ in 0..<5 { setup.draw(); wait(0.1) }; expect(Run.made.filter { $0.args == ["link", "h1"] }.count == 1 && text().contains("Can’t reach it right now"), "asked once, then it says so: \(Run.made.filter { $0.args.first == "link" }.count)")
    click(".codes [data-arg=mac]"); click(".codes [data-arg=h1]"); expect(Run.made.filter { $0.args == ["link", "h1"] }.count == 1, "not again within half a minute"); setup.again = 0
    click(".codes [data-arg=mac]"); click(".codes [data-arg=h1]"); expect(Run.made.filter { $0.args == ["link", "h1"] }.count == 2, "then it is"); Run.made.last { $0.args == ["link", "h1"] }!.say(["ev": "link", "link": "https://home.tail1.ts.net/?k=not-a-real-key"]); Run.made.last { $0.args == ["link", "h1"] }!.end(); setup.draw(); wait(0.3)
    expect(js("document.querySelector('img#qr')?.src.slice(0, 22) ?? ''") == "data:image/png;base64,", "its code"); expect(js("[...document.querySelectorAll('.codes button')].map((b) => b.innerText).join('|')") == "This Mac|home server|printer|kiosk|build box", "the others"); shot("7e-codes")
    click(".codes [data-arg=p1]"); expect(text(".codes .on") == "printer" && text("main p").contains("hosted on printer.") && Run.ran("link", "p1"), "another one's code")
    // A name in the sentence stays on one line, whatever it's called, and a very long one is cut off inside the page.
    for (n, long) in [("4070-box", false), ("a-very-long-computer-name-for-the-studio", true)] {
      computers.list = computers.list.map { var c = $0; if c.id == "p1" { c.name = n }; return c }; setup.draw(); wait(0.2)
      let fits = js("(() => { const e = document.querySelector('.lead .name'), p = document.querySelector('.lead'), r = e.getBoundingClientRect(), q = p.getBoundingClientRect(); return [e.innerText === '\(n)', e.getClientRects().length, r.height < 30, r.left >= q.left && r.right <= q.right, document.documentElement.scrollWidth <= innerWidth].join() })()")
      expect(fits == "true,1,true,true,true", "the name \(n): \(fits)"); shot(long ? "7f-long-name" : "7f-name")
    }
    click("#back"); expect(text("h1") == "Host your phone companion app", "back from the codes"); setup.draw(); wait(0.2)
    // The talk key is tried last, so the speech model has all of setup to arrive. Without a computer picked you can go on, too.
    for r in js("[...document.querySelectorAll('.host .sel')].map((r) => r.dataset.arg).join()").split(separator: ",") { click("[data-arg='\(r)']") }
    expect(text("#next") == "Skip", "none picked: \(text("#next"))"); click("#next"); expect(text("h1") == "Give it a try", "the last step: \(text("h1"))"); shot("8-try")
    click("#back"); expect(text("h1") == "Host your phone companion app", "back from the last step: \(text("h1"))"); click("#back"); expect(text("h1") != "Host your phone companion app", "and back to the step before")
    // Names are only names.
    setup.go("phone"); let odd = Run.of("list") ?? Run.made.last!; _ = odd; computers.list[2].name = "<img src=x onerror=\"document.title='bad'\">"; setup.draw(); wait(0.2); expect(js("document.title") != "bad" && js("document.querySelector('main img')") == "", "a name is a name")
    // How talking works is told, and there's nothing to turn off here.
    setup.go("voice"); setup.draw(); wait(0.3); expect(text().contains("answer in a sentence or two") && text().contains("Talk back") && !text().contains("Conversation mode") && js("document.querySelector('main [role=switch]')") == "", "short answers, without a switch: \(text())")
    // You're all set: the send sound as the window goes, and none with sounds off. (Trying the key sounds as talking does: checks/conversation.swift.)
    var played: [Cue] = []; Sounds.out = { played.append($0) }
    Settings.sounds = false; setup.go("try"); _ = js("post('next')"); wait(0.3); expect(Settings.ready && setup.window == nil && played.isEmpty, "with sounds off, done quietly: \(played)")
    Settings.ready = false; Settings.sounds = true; setup.build(); setup.window!.setFrameOrigin(.init(x: -30000, y: 0)); setup.window!.orderFrontRegardless(); wait(0.8)
    setup.go("phone"); expect(played.isEmpty, "no sound for a step"); setup.go("try"); _ = js("post('next')"); wait(0.3); expect(Settings.ready && setup.window == nil && played == [.send], "all set: the send sound: \(played)")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
