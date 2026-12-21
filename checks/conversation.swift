// Checks the conversation in the Mac app (Talk.swift) with a made-up bar, voice, microphone and agents: no window, no sound.
//   swiftc -swift-version 5 -parse-as-library checks/conversation.swift Sources/YoLasso/Talk.swift -o .build/check-conversation && .build/check-conversation
import AppKit

struct NSSound { init?(named: String) { nil }; func play() {}; static func beep() {} }
func log(_: String) {}
// Nothing here may ask for a permission.
func AXIsProcessTrusted() -> Bool { true }
enum AVCaptureDevice { enum Status { case authorized, notDetermined }; enum Kind { case audio }; static func authorizationStatus(for _: Kind) -> Status { .authorized }; static func requestAccess(for _: Kind, completionHandler _: @escaping (Bool) -> Void) {} }
struct Agent { var terminal: String, name: String; var app: String? = nil, machine: String? = nil, space: String? = nil; var hello: String? = nil }
struct Key { let title = "key", rawValue = "key" }
enum Settings { static var speak = true, fill = false, last: String? = "mac"; static let key = Key() }
enum Paths { static let node = "node"; static func helper(_ p: String) -> String { p }; static func model() -> String? { nil } }
@MainActor final class Keys { var down = {}, up = {}, shortcut = {}, escape = {}; func start() {}; func restart() {}; func escape(on _: Bool) {} }
@MainActor final class Ears { var on = false, done: (String) -> Void = { _ in }; func load(_: String?) {}; func cancel() { on = false }; func finish(_ f: @escaping (String) -> Void) { on = false; done = f }; func start(file _: URL?, heard _: @escaping () -> Void, words _: @escaping (String) -> Void, failed _: @escaping (String) -> Void) { on = true } }
@MainActor final class Agents {
  var changed: () -> Void = {}, list = [Agent(terminal: "t1", name: "trading", hello: "Trading."), Agent(terminal: "t12", name: "notes", hello: "Notes.")]
  lazy var target: Agent? = list[0]
  func refresh() {}; func pick(_ a: Agent) { target = a; changed() }
}
@MainActor final class Run {
  static var all: [Run] = []
  let args: [String], line: (String) -> Void, ended: (Int32) -> Void; var on = true
  init(_ path: String, _ args: [String], errors: Bool = false, line: ((String) -> Void)? = nil, ended: @escaping (Int32) -> Void = { _ in }) { self.args = args; self.line = line ?? { _ in }; self.ended = ended; Run.all.append(self) }
  func stop() { on = false }
  func say(_ o: [String: Any]) { if on { line(String(decoding: try! JSONSerialization.data(withJSONObject: o), as: UTF8.self)) } }
  func end() { if on { on = false; ended(0) } }
  static func running(_ what: String) -> Run? { all.last { $0.on && $0.args.contains(what) } }
}
enum Voice {
  static func of(_ t: String?) -> String { t ?? "nobody" }
  @MainActor static func say(_ text: String, in voice: String, ended: @escaping (Int32) -> Void = { _ in }) -> Run { Run("", ["voice", voice, text], ended: ended) }
}
@MainActor final class Bar {
  var message: ([String: Any]) -> Void = { _ in }, swipedAway = {}, hasKeyboard = false, menuOpen = false, mouseOver = false, opened = false, up = false, did: [String] = []
  func ui(_ fn: String, _ a: Any? = nil) { let d = a as? [String: Any]; did.append(fn + (d?["of"].map { " \($0)" } ?? "")) }
  var typed = ""; func value(_ got: @escaping (String) -> Void) { got(typed) }
  var selected = ""; func unselect() { selected = ""; did.append("unselect") }; func show() { up = true }; func hide() { up = false; opened = false }; func shrink() { opened = false; did.append("shrink") }; func listening(_: Bool) {}; func takeKeyboard() {}; func giveKeyboardBack() {}; func open(_: NSMenu, right _: Double, bottom _: Double) {}
}

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func chat(_ id: String, news: [String] = [], said: String = "Last.") -> [String: Any] { ["id": id, "chat": [["kind": "you", "text": "q"]], "said": said, "news": news] }
  static func moved(_ b: Run, hello: String = "Notes.") { b.say(["ev": "switch", "to": ["terminal": "t12", "name": "notes", "hello": hello]]); b.say(["ev": "text", "text": "Moving you."]); b.say(["ev": "done"]); b.end() }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static var speech: [String]? { Run.running("voice").map { Array($0.args.dropFirst()) } }
  // A bar with a question sent to trading, whose chat it shows.
  static func start() -> Talk {
    Run.all = []; Settings.last = "mac"; let t = Talk(); t.openToType(); Run.running("follow")?.say(chat("a")); t.bar.message(["submit": "hi"]); t.bar.did = []; return t
  }
  static func answer(_ t: Talk) { let b = Run.running("bridge.mjs")!; b.say(["ev": "text", "text": "Hello."]); b.say(["ev": "done"]); b.end() }

  static func main() {
    var t = start(); answer(t); expect(speech == ["t1", "Hello."], "the answer is read out in that agent's voice"); Run.running("voice")!.end()
    // Picked another agent: you're there at once, and then you hear its name and what it said last, once.
    t.bar.did = []; t.choose(t.agents.list[1]); expect(t.bar.did.contains("chat t12 ") && t.agents.target?.name == "notes" && speech == nil, "notes is there before anything is said")
    Run.running("follow")!.say(chat("b")); expect(t.bar.did.contains("chat t12 b") && speech == ["t12", "Notes. Last."], "then it speaks, in its own voice"); Run.running("voice")!.end(); wait(0.1); expect(speech == nil && t.bar.did.last != "speaking", "once")
    Run.running("follow")!.say(chat("b", news: ["News."])); expect(speech == ["t12", "News."], "what it says later is news")
    t = start(); t.choose(t.agents.list[1]); expect(Run.running("bridge.mjs") == nil, "picking another agent stops following the one you left")
    Settings.speak = false; t = start(); t.choose(t.agents.list[1]); expect(speech == nil && t.agents.target?.name == "notes", "no voice outside conversation mode"); Settings.speak = true
    // Moved by an agent: the same, and what the old one said isn't read out.
    t = start(); moved(Run.running("bridge.mjs")!); expect(t.agents.target?.name == "notes" && t.bar.did.contains("chat t12 ") && !t.bar.did.contains("event") && speech == nil, "moved before anything is said")
    Run.running("follow")!.say(chat("b")); expect(t.bar.did.last == "speaking" && speech == ["t12", "Notes. Last."], "then its last message"); expect(!Run.all.contains { $0.args.last == "Moving you." }, "never the old one's")
    t.bar.did = []; t.bar.message(["submit": "quick"]); expect(speech == nil && Run.running("bridge.mjs")?.args[1] == "t12", "you can cut in, and your words go there")
    t = start(); moved(Run.running("bridge.mjs")!); Run.running("follow")!.say(chat("b", said: "")); expect(speech == ["t12", "Notes."], "nothing said yet: only who it is")
    t = start(); moved(Run.running("bridge.mjs")!); t.hush(); Run.running("follow")!.say(chat("b")); expect(speech == nil && t.bar.did.contains("chat t12 b"), "stopped before it began")
    t = start(); moved(Run.running("bridge.mjs")!); t.choose(t.agents.list[0]); Run.running("follow")!.say(chat("a")); expect(speech == ["t1", "Trading. Last."], "moved again: only the last one"); t.press(); expect(speech == nil, "talking stops it")
    t = start(); t.press(); moved(Run.running("bridge.mjs")!); Run.running("follow")!.say(chat("b")); expect(speech == nil && t.agents.target?.name == "notes", "moved while you talk: nothing is said")
    t = start(); Settings.last = "1234"; moved(Run.running("bridge.mjs")!); Run.running("follow")!.say(chat("b")); expect(speech == nil && t.bar.did.contains("chat t12 b"), "you've since talked on your phone: the bar only follows")
    t = start(); moved(Run.running("bridge.mjs")!); wait(4.3); expect(speech == ["t12", "Notes."], "a slow computer: who it is, first"); Run.running("follow")!.say(chat("b")); Run.running("voice")!.end(); expect(speech == ["t12", "Last."], "and then the rest")
    // Moved on your phone while the bar speaks.
    t = start(); answer(t); t.agents.pick(t.agents.list[1]); expect(speech == nil, "the bar stops"); Run.running("follow")!.say(chat("b")); expect(speech == nil && t.bar.did.contains("chat t12 b"), "and follows, silently")
    // You've since talked on your phone: the answer is shown, not said.
    t = start(); Settings.last = "1234"; answer(t); expect(speech == nil, "only the device you used last speaks")
    // The speaker on a reply.
    t = start(); answer(t); Run.running("voice")!.end(); t.bar.message(["again": "Hello."]); expect(speech == ["t1", "Hello."], "a reply again"); t.bar.message(["again": ""]); expect(speech == nil && t.bar.did.contains("again"), "and stop")
    t.bar.message(["again": "Hello."]); t.press(); expect(speech == nil, "talking stops it"); t.bar.did = []; t.bar.message(["again": "Hello."]); expect(speech == nil && t.bar.did.contains("again"), "not while you talk, and the speaker doesn't stay lit")
    // Links and copying.
    t = start(); var went: [String] = [], copied: [String] = []; t.browse = { went.append($0.absoluteString) }; t.copy = { copied.append($0) }
    for s in ["https://example.com/a?b=1&c=2", "HTTP://example.com", "file:///etc/passwd", "javascript:alert(1)", "x-apple.systempreferences:", "https://", ""] { t.bar.message(["link": s]) }; expect(went == ["https://example.com/a?b=1&c=2", "HTTP://example.com"], "only web pages open: \(went)")
    t.bar.message(["copy": "Some words"]); expect(copied == ["Some words"], "⌘C"); copied = []; var m = t.copyMenu("Hi.", ""); let pick = { (i: Int) in _ = m.items[i].target!.perform(m.items[i].action!) }; expect(m.items.map(\.title) == ["Copy"], "the right button on a message"); pick(0); expect(copied == ["Hi."], "copies it")
    m = t.copyMenu("Hi.", "https://example.com"); expect(m.items.map(\.title) == ["Copy", "Copy Link", "Open Link"], "on a link"); pick(1); pick(2); expect(copied.last == "https://example.com" && went.last == "https://example.com", "that link")
    // News that came together is all read out, one after the other.
    t = start(); answer(t); Run.running("voice")!.end(); Run.running("follow")!.say(chat("a", news: ["One.", "Two."])); expect(speech?.last == "One.", "news"); Run.running("voice")!.end(); wait(1.3); expect(speech?.last == "Two.", "the second news")
    // Talking by a click on the lasso, by the key, and by both.
    for (go, stop) in [("click", "click"), ("click", "key"), ("key", "click"), ("key", "key")] {
      t = start(); t.listenForKeys(); answer(t); expect(speech != nil, "it speaks")
      if go == "click" { t.bar.message(["talk": true]) } else { t.keys.down() }; expect(t.ears.on && speech == nil, "\(go) listens, and stops the speech")
      if stop == "click" { t.bar.message(["talk": true]); t.bar.message(["talk": true]) } else { t.keys.down(); t.keys.up() }; expect(!t.ears.on, "then \(stop) ends it")
      if go == "key" { t.keys.up() }; t.bar.typed = "hello"; t.ears.done("hello"); expect(Run.running("bridge.mjs")?.args[2] == "hello", "\(go), \(stop): sent once"); expect(Run.all.filter { $0.args.contains("hello") }.count == 1, "and not twice")
    }
    t = start(); t.listenForKeys(); answer(t); t.bar.message(["talk": true]); t.keys.shortcut(); expect(t.ears.on, "a shortcut doesn't end what a click started"); t.keys.escape(); expect(!t.ears.on && !t.bar.up, "Esc does, and closes the bar")
    t.deaf = true; t.bar.message(["talk": true]); expect(!t.ears.on, "not while setup doesn't want it")
    // The open conversation: the x closes it, and nothing else does at once.
    t = start(); t.listenForKeys(); answer(t); t.bar.opened = true; t.keys.down(); t.keys.escape(); expect(!t.ears.on && t.bar.up && t.bar.opened, "Esc only drops your words"); t.bar.message(["escape": true]); expect(t.bar.up, "also when you type")
    t.hush(); expect(t.bar.up && t.bar.opened, "Stop speaking leaves it open"); t.bar.message(["rest": true]); wait(0.5); expect(t.bar.up, "it doesn't go away by itself"); t.keys.down(); t.keys.shortcut(); expect(t.bar.up && t.bar.opened, "nor with a shortcut")
    t.bar.message(["again": "Hello."]); t.bar.message(["close": true]); expect(!t.bar.up && speech == nil && Run.running("bridge.mjs") == nil, "the x closes it, and stops the speech")
    // Left alone it becomes a glance, counted from when the last thing was over.
    let opened = { t = start(); t.openFor = 0.6; answer(t); Run.running("voice")!.end(); t.bar.opened = true; t.bar.message(["opened": true]) }
    opened(); t.bar.selected = "words"; t.bar.hasKeyboard = true; wait(0.9); expect(t.bar.opened, "not with words selected"); t.bar.message(["escape": true]); t.bar.hasKeyboard = false; expect(t.bar.did.last == "unselect" && t.bar.opened && t.bar.up, "escape first ends that"); wait(0.8); expect(!t.bar.opened, "then it's small again")
    opened(); t.bar.selected = "words"; wait(1.7); expect(!t.bar.opened, "words left selected after the keyboard went back don't hold it"); t.bar.selected = ""
    opened(); wait(0.4); expect(t.bar.opened, "not too soon"); wait(0.5); expect(!t.bar.opened && t.bar.up && t.bar.did.contains("shrink"), "small again, and still there"); t.bar.message(["rest": true]); wait(0.5); expect(!t.bar.up, "then it goes away as always")
    let holds: [(String, () -> Void, () -> Void)] = [("the mouse", { t.bar.mouseOver = true }, { t.bar.mouseOver = false }), ("the menu", { t.bar.menuOpen = true }, { t.bar.menuOpen = false }), ("typing", { t.bar.hasKeyboard = true }, { t.bar.hasKeyboard = false }),
      ("talking", { t.press() }, { t.bar.message(["escape": true]) }), ("a replay", { t.bar.message(["again": "Hello."]) }, { Run.running("voice")!.end() }), ("the agent working", { t.bar.message(["submit": "go"]) }, { Run.running("bridge.mjs")!.end() })]
    for (what, on, off) in holds { opened(); on(); wait(1); expect(t.bar.opened, "\(what) keeps it open"); off(); wait(0.4); expect(t.bar.opened, "\(what): counted from its end"); wait(0.6); expect(!t.bar.opened, "\(what): then small") }
    opened(); wait(0.4); Run.running("follow")!.say(chat("a")); wait(0.4); expect(t.bar.opened, "a new message keeps it open"); wait(0.5); expect(!t.bar.opened, "for a while")
    t = start(); answer(t); Run.running("voice")!.end(); t.bar.message(["rest": true]); wait(0.5); expect(!t.bar.up, "at a glance it does go away by itself")
    // Something happens while it's fading.
    t = start(); answer(t); Run.running("voice")!.end(); t.bar.message(["rest": true]); wait(0.1); Run.running("follow")!.say(chat("a", news: ["News."])); wait(0.5); expect(t.bar.up && t.isUp && speech?.last == "News.", "news brings it back")
    t = start(); answer(t); Run.running("voice")!.end(); t.bar.did = []; t.bar.message(["rest": true]); wait(0.1); t.bar.mouseOver = true; wait(0.5); expect(t.bar.up && t.bar.did == ["away", "rest"], "so does your mouse: \(t.bar.did)")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
