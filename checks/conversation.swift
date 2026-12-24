// Checks the conversation in the Mac app (Talk.swift) with a made-up bar, voice, microphone and agents: no window, no sound.
//   swiftc -swift-version 5 -parse-as-library checks/conversation.swift Sources/YoLasso/{Talk,Sounds,Gesture}.swift -o .build/check-conversation && .build/check-conversation
import AppKit

struct NSSound { init?(named: String) { nil }; func play() {}; static func beep() {} }
func log(_: String) {}
// Nothing here may ask for a permission.
func AXIsProcessTrusted() -> Bool { true }
enum AVCaptureDevice { enum Status { case authorized, notDetermined }; enum Kind { case audio }; static func authorizationStatus(for _: Kind) -> Status { .authorized }; static func requestAccess(for _: Kind, completionHandler _: @escaping (Bool) -> Void) {} }
struct Agent { var terminal: String, name: String; var app: String? = nil, machine: String? = nil, space: String? = nil; var hello: String? = nil; var status: String? = nil; var place: String { space ?? "" } }
struct Key { let title = "key", rawValue = "key" }
enum Settings { static var talkBack = true, fill = false, sounds = true, hinted = false, last: String? = "mac", style = "spotlight"; static let key = Key() }
enum Paths { static let node = "node"; static func helper(_ p: String) -> String { p }; static func model() -> String? { nil } }
// The talk key, through the real Gesture, on a made-up clock. down(): a press held long enough to talk.
@MainActor final class Keys {
  var gesture: (Gesture.Out) -> Void = { _ in }, escape = {}, busy: () -> Bool = { false }
  private var g = Gesture(), clock = 1000.0
  func start() {}; func restart() {}; func escape(on _: Bool) {}; func reset() { g.reset(down: false) }
  private func say(_ o: [Gesture.Out]) { o.forEach(gesture) }
  func press() { clock += 1; say(g.down(clock, busy: busy())) }      // only down, before it's anything
  func down() { press(); if let d = g.deadline { clock = d; say(g.tick(clock)) } }
  func up() { clock += 0.05; say(g.up(clock)) }
  func shortcut() { say(g.other()) }
  func tapOnly() { press(); up() }      // pressed and let go: what it is waits for the double-tap time
  func wait() { if let d = g.deadline { clock = d; say(g.tick(clock)) } }
  func tap() { tapOnly(); wait() }
  func doubleTap() { tapOnly(); clock += 0.05; say(g.down(clock, busy: busy())); up() }
}
@MainActor final class Ears { var on = false, quiet = -1.0, done: (String) -> Void = { _ in }, failed: (String) -> Void = { _ in }; func load(_: String?) {}; func cancel() { on = false }; func finish(_ f: @escaping (String) -> Void) { on = false; done = f }; var starts = 0, hushed = 0.0, words: (String) -> Void = { _ in }
  func start(file _: URL? = nil, quiet: Double, heard _: @escaping () -> Void, words: @escaping (String) -> Void, failed: @escaping (String) -> Void, level _: @escaping (Float) -> Void = { _ in }) { on = true; starts += 1; self.quiet = quiet; self.failed = failed; self.words = words }
  func hush(_ s: Double) { hushed = s } }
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
  static var hint: String { Settings.hinted ? "" : "Hold key to talk" }
  var message: ([String: Any]) -> Void = { _ in }, swipedAway = {}, hasKeyboard = false, menuOpen = false, mouseOver = false, opened = false, up = false, did: [String] = []
  var dropped: ([URL]) -> Void = { _ in }, dragging = false, last: [String: [String: Any]] = [:]      // last: what each ui call was given last
  var lostKeyboard = {}, keyboard: [Bool] = [], lastArg: [String: Any] = [:]
  func ui(_ fn: String, _ a: Any? = nil) { let d = a as? [String: Any]; did.append(fn + (d?["of"].map { " \($0)" } ?? "")); if let d { last[fn] = d }; if let a { lastArg[fn] = a } }
  var typed = ""; func value(_ got: @escaping (String) -> Void) { got(typed) }
  var selected = ""; func unselect() { selected = ""; did.append("unselect") }; func show() { up = true }; func hide() { up = false; opened = false }; func shrink() { opened = false; did.append("shrink") }; func listening(_: Bool) {}; var orbClicked = {}, style = "spotlight", status = ""; func handsFree(_ on: Bool) { ui("handsFree", on) }; func level(_ v: Float) { ui("level", v) }; func status(_ s: String) { status = s }; func keyChanged() {}; func takeKeyboard() { keyboard.append(true); hasKeyboard = true }; func giveKeyboardBack() { keyboard.append(false); hasKeyboard = false }; func open(_: NSMenu, right _: Double, bottom _: Double) {}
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
    Run.all = []; Settings.last = "mac"; let t = Talk(); t.openToType(); Run.running("follow")?.say(chat("a")); t.bar.message(["submit": "hi"]); t.bar.lostKeyboard(); t.bar.did = []; return t      // typed, then went back to your app
  }
  static func answer(_ t: Talk) { let b = Run.running("bridge.mjs")!; b.say(["ev": "text", "text": "Hello."]); b.say(["ev": "done"]); b.end() }

  static func main() {
    var t = start(); answer(t); expect(speech == ["t1", "Hello."], "the answer is read out in that agent's voice"); Run.running("voice")!.end()
    // Picked another agent: you're there at once, and then you hear its name and what it said last, once.
    t.bar.did = []; t.choose(t.agents.list[1]); expect(t.bar.did.contains("chat t12 ") && t.agents.target?.name == "notes" && speech == nil, "notes is there before anything is said")
    Run.running("follow")!.say(chat("b")); expect(t.bar.did.contains("chat t12 b") && speech == ["t12", "Notes. Last."], "then it speaks, in its own voice"); Run.running("voice")!.end(); wait(0.1); expect(speech == nil && t.bar.did.last != "speaking", "once")
    Run.running("follow")!.say(chat("b", news: ["News."])); expect(speech == ["t12", "News."], "what it says later is news")
    t = start(); t.choose(t.agents.list[1]); expect(Run.running("bridge.mjs") == nil, "picking another agent stops following the one you left")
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
    // Talk back off: replies, news, hellos and "still working" are shown, never said. The agent is sent the same thing: it always answers short (bridge.mjs).
    Settings.talkBack = false; Settings.fill = true; t = start(); expect(Run.running("bridge.mjs")?.args == ["bridge.mjs", "t1", "hi"], "your words go out the same with talk back off")
    let b = Run.running("bridge.mjs")!; b.say(["ev": "queued"]); b.say(["ev": "text", "text": "Hello."]); b.say(["ev": "done"]); b.end(); expect(t.bar.did.contains("event") && !t.bar.did.contains("speaking"), "the answer is shown")
    Run.running("follow")!.say(chat("a", news: ["News."])); t.choose(t.agents.list[1]); Run.running("follow")!.say(chat("b")); wait(4.3)
    expect(!Run.all.contains { $0.args.first == "voice" }, "and nothing is said: \(Run.all.filter { $0.args.first == "voice" }.map(\.args))")
    t.bar.message(["again": "Hello."]); expect(speech == ["t12", "Hello."], "a reply's speaker still reads it once more, as on the phone"); t.bar.message(["again": ""])
    Settings.talkBack = true; Settings.fill = false
    t = start(); answer(t); expect(speech == ["t1", "Hello."], "read out"); t.talkBack(false); expect(speech == nil && !Settings.talkBack, "turned off while it's read: it stops at once")
    Run.running("follow")!.say(chat("a", news: ["Later."])); expect(speech == nil, "and stays quiet"); t.talkBack(true); expect(speech == nil, "on again: nothing old comes back")
    // The speaker in the bar: the same switch (the lasso menu and Settings read Settings.talkBack), and it hears when this Mac starts and stops reading.
    t = start(); t.bar.did = []; answer(t); expect(t.bar.did.filter { $0 == "speaker" }.count == 1, "the bar's speaker hears it starts reading: \(t.bar.did)"); t.bar.did = []
    t.bar.message(["talkBack": true]); expect(!Settings.talkBack && speech == nil && t.bar.did.contains("speaker"), "a click on it turns talk back off, and stops the reading")
    t.bar.message(["talkBack": true]); expect(Settings.talkBack && speech == nil, "and on again, with nothing old coming back")
    // An agent turns it off or on ([lasso: talk back off], or conversation off from an older skill: both come as `conversation`, checks/chats.mjs). Off waits until that reply was read out.
    let asked = { (on: Bool, talkFirst: Bool) in t = start(); Settings.talkBack = !on; let b = Run.running("bridge.mjs")!; b.say(["ev": "text", "text": "Sure."]); b.say(["ev": "set", "what": "conversation", "to": on]); if talkFirst { t.press() }; b.say(["ev": "done"]); b.end() }
    asked(false, false); expect(Settings.talkBack && speech == ["t1", "Sure."], "asked for quiet: the reply is still read out"); t.bar.did = []; Run.running("voice")!.end(); expect(!Settings.talkBack && t.bar.did.contains("speaker"), "then it's off, and the bar shows it")
    asked(false, false); t.press(); expect(!Settings.talkBack && speech == nil, "cut short: off right then"); asked(false, true); expect(!Settings.talkBack && speech == nil, "or never read out, as you were talking")
    asked(false, false); t.talkBack(true); Run.running("voice")!.end(); expect(Settings.talkBack, "what you choose yourself meanwhile stays")
    Settings.talkBack = true; t = start(); Run.running("bridge.mjs")!.say(["ev": "set", "what": "conversation", "to": false]); t.bar.message(["submit": "more"]); expect(!Settings.talkBack, "nor is it lost when you say something else")
    Settings.talkBack = true; t = start(); let mv = Run.running("bridge.mjs")!; moved(mv); mv.on = true; mv.say(["ev": "set", "what": "conversation", "to": false]); Run.running("follow")!.say(chat("b")); expect(!Settings.talkBack && speech == nil, "off along with a move: quiet at once, as on the phone")
    asked(true, false); expect(Settings.talkBack && speech == ["t1", "Sure."], "asked to talk again: that reply is already read out")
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
    // The sounds (Sounds.swift), each at its moment: nothing is played, only written down.
    var played: [Cue] = []; Sounds.out = { played.append($0) }
    let talked = { (words: String) in t.press(); t.release(); t.bar.typed = words; t.ears.done(words) }
    t = start(); played = []; t.press(); expect(played == [.start] && t.ears.quiet == Sounds.length, "start, as the microphone opens, and what it hears while that plays is left out: \(played)")
    t.release(); expect(played == [.start], "nothing yet while the microphone is still open"); t.bar.typed = "hello"; t.ears.done("hello"); expect(played == [.start, .send] && Run.running("bridge.mjs")?.args[2] == "hello", "send, once your words are on their way: \(played)")
    answer(t); expect(played.last == .reply && played.count == 3, "reply, when the answer is there"); Run.running("voice")!.end()
    t.bar.typed = ""; Run.running("follow")!.say(chat("a", news: ["Later."])); expect(played.last == .reply && played.count == 4, "and when it speaks up later"); Run.running("voice")!.end()
    t = start(); played = []; t.bar.message(["submit": "typed"]); expect(played == [.send], "typed words too")
    t = start(); played = []; t.press(); answer(t); expect(played == [.start], "no reply while you talk, nor for what you said before: \(played)"); t.keys.escape()
    t = start(); played = []; t.agents.pick(t.agents.list[1]); answer(t); expect(played.isEmpty, "nor in a conversation you've since left: \(played)"); t.agents.pick(t.agents.list[0])
    t = start(); played = []; Settings.last = "1234"; answer(t); expect(played.isEmpty, "nor when you've since talked on your phone: \(played)"); Settings.last = "mac"
    t = start(); played = []; Run.running("bridge.mjs")!.say(["ev": "error", "text": "Can't reach it"]); expect(played == [.error], "error, when sending went wrong")
    t = start(); played = []; Run.running("bridge.mjs")!.end(); expect(played == [.error], "error, when it was cut off")
    t = start(); played = []; t.press(); t.ears.failed("No microphone"); expect(played == [.start, .error], "error, when the microphone can't be had: \(played)")
    t = start(); played = []; t.agents.target = nil; t.bar.message(["submit": "anyone?"]); expect(played == [.error], "error, with no agent to talk to"); t.agents.target = t.agents.list[0]
    t = start(); t.listenForKeys(); played = []; t.keys.down(); t.keys.escape(); expect(played == [.start, .back], "back, on Esc: \(played)")
    t = start(); t.listenForKeys(); answer(t); Run.running("voice")!.end(); t.bar.opened = true; played = []; t.keys.down(); t.keys.escape(); expect(played == [.start, .back] && t.bar.up, "back, when Esc drops your words in an open conversation")
    t = start(); t.listenForKeys(); played = []; t.keys.down(); t.keys.shortcut(); expect(played == [.start, .back], "back, when the key was part of a shortcut")
    t = start(); played = []; talked(""); expect(played == [.start, .back], "back, when nothing was heard: \(played)")
    t = start(); played = []; t.bar.message(["escape": true]); expect(played.isEmpty, "closing a bar you're not talking in is quiet")
    var tried: [String] = []; t = start(); t.tryOut = { tried.append($0) }; played = []; talked("howdy"); expect(played == [.start, .send] && tried == ["howdy"], "trying the key in setup sounds the same: \(played)"); t.tryOut = nil
    // Turned off in Settings: none of them, and the microphone leaves nothing out.
    Settings.sounds = false; t = start(); played = []; t.listenForKeys(); talked("hello"); answer(t); Run.running("voice")?.end(); t.bar.typed = ""; Run.running("follow")!.say(chat("a", news: ["Later."])); t.keys.down(); expect(t.ears.quiet == 0, "with sounds off it hears from the start"); t.ears.failed("No microphone"); t.keys.down(); t.keys.escape(); Run.running("bridge.mjs")?.say(["ev": "error"])
    expect(played.isEmpty, "with sounds off, none: \(played)"); Settings.sounds = true
    // Files dropped on the bar or the icon: copied in by files.mjs, shown, sent with your next words by id (as the server does
    // for the phone's, bridge.mjs makes the "(Attached: …)" line), then cleared. Or sent alone with the arrow.
    let shownFiles = { (t: Talk) in (t.bar.last["files"]?["files"] as? [[String: Any]] ?? []).compactMap { $0["id"] as? String } }
    let dropped = { (t: Talk, ids: [String]) in t.bar.dropped(ids.map { URL(fileURLWithPath: "/Users/me/Desktop/\($0).png") }); let r = Run.running("files.mjs")!; ids.forEach { r.say(["id": $0, "name": "\($0).png", "kind": "image", "type": "image/png", "size": 9]) }; r.end() }
    t = start(); answer(t); Run.running("voice")!.end(); dropped(t, ["a1", "b2"])
    expect(Run.all.last { $0.args.contains("files.mjs") }?.args == ["files.mjs", "add", "/Users/me/Desktop/a1.png", "/Users/me/Desktop/b2.png"], "dropped files are copied in by files.mjs")
    expect(shownFiles(t) == ["a1", "b2"] && (t.bar.last["files"]?["hint"] as? String)?.hasPrefix("Hold key and say") == true, "and shown, with what to do: \(shownFiles(t))")
    t.bar.message(["unattach": "a1"]); expect(shownFiles(t) == ["b2"], "the x takes one away")
    t.bar.message(["rest": true]); wait(0.5); expect(t.bar.up, "waiting files keep the bar there")
    t.bar.message(["submit": "look at this"]); expect(Run.running("bridge.mjs")?.args == ["bridge.mjs", "t1", "look at this", "--files=b2"], "your next words take them: \(Run.running("bridge.mjs")?.args ?? [])")
    expect((t.bar.last["you"]?["files"] as? [[String: Any]])?.compactMap { $0["id"] as? String } == ["b2"] && shownFiles(t).isEmpty, "your message shows them, and they're cleared")
    answer(t); Run.running("voice")?.end(); t.bar.message(["submit": "and now?"]); expect(Run.running("bridge.mjs")?.args == ["bridge.mjs", "t1", "and now?"], "only once")
    t = start(); answer(t); t.listenForKeys(); dropped(t, ["c3"]); t.keys.down(); t.keys.up(); t.bar.typed = "what is it"; t.ears.done("what is it"); expect(Run.running("bridge.mjs")?.args == ["bridge.mjs", "t1", "what is it", "--files=c3"], "said with the talk key too")
    t = start(); answer(t); dropped(t, ["d4"]); t.bar.typed = ""; t.bar.message(["sendFiles": true]); expect(Run.running("bridge.mjs")?.args == ["bridge.mjs", "t1", "", "--files=d4"], "the arrow sends them alone")
    t = start(); answer(t); dropped(t, ["e5"]); t.bar.typed = "typed first"; t.bar.message(["sendFiles": true]); expect(Run.running("bridge.mjs")?.args.dropFirst(2) == ["typed first", "--files=e5"], "with what you typed, if anything")
    t = start(); answer(t); t.bar.message(["sendFiles": true]); t.bar.message(["submit": ""]); expect(Run.running("bridge.mjs") == nil, "no files, no words: nothing goes")
    t = start(); answer(t); t.listenForKeys(); dropped(t, ["f6"]); t.keys.down(); t.keys.up(); t.bar.typed = ""; t.ears.done(""); expect(Run.running("bridge.mjs") == nil && shownFiles(t) == ["f6"], "nothing heard: they wait, not sent by a slip of the key")
    t.bar.message(["close": true]); expect(shownFiles(t).isEmpty && !t.bar.up, "the x drops them with the conversation")
    t = start(); answer(t); t.close(); t.bar.did = []; t.bar.dropped([URL(fileURLWithPath: "/x/Folder")]); Run.running("files.mjs")!.say(["error": "Folders can't go yet.", "name": "Folder"])
    expect(t.bar.up && t.bar.did.contains("reset") && t.bar.last["files"]?["note"] as? String == "Folder: Folders can't go yet." && shownFiles(t).isEmpty, "dropped on the icon with the bar away: it comes, and says what went wrong")
    // The working card: it works on after its answer (helpers/working.mjs). Its news goes to the bar, but not while a reply to
    // you is on its way: then the bar has its dots, and it gets the newest once the reply is done.
    t = start(); answer(t); Run.running("voice")?.end(); t.bar.did = []
    let worker = Run.all.last { $0.on && $0.args == ["working.mjs", "t1"] }; expect(worker != nil, "it follows how trading works")
    worker?.say(["working": true, "doing": "Run the checks"]); expect(t.bar.last["work"]?["doing"] as? String == "Run the checks" && t.bar.did.contains("work"), "the bar hears it")
    t.bar.message(["submit": "and?"]); t.bar.did = []; worker?.say(["working": false, "doing": ""]); expect(!t.bar.did.contains("work"), "not while a reply is on its way")
    answer(t); expect(t.bar.did.contains("work") && t.bar.last["work"]?["working"] as? Bool == false, "then the newest")
    t.choose(t.agents.list[1]); expect(worker?.on == false && t.bar.last["work"]?["gone"] as? Bool == true, "another agent: the card goes, and so does its follower")
    // ---- the talk key's gestures (Gesture.swift): hold talks, a tap types, a double tap talks hands-free ----
    played = []
    t = start(); answer(t); Run.running("voice")?.end(); t.close(); t.listenForKeys(); t.bar.keyboard = []; played = []
    t.keys.press(); expect(t.ears.on && !t.bar.up && played.isEmpty, "the press opens the microphone at once, unseen and unheard")
    t.keys.wait(); expect(t.bar.up && played == [.start] && t.ears.hushed == Sounds.length, "held: the bar and the start sound, and that sound is heard as silence")
    t.keys.up(); t.bar.typed = "held"; t.ears.done("held"); expect(Run.running("bridge.mjs")?.args[2] == "held", "let go: it sends")
    t = start(); answer(t); Run.running("voice")?.end(); t.close(); t.listenForKeys(); t.bar.keyboard = []; played = []
    t.keys.press(); t.ears.words("hel"); t.keys.wait(); expect(t.bar.last["words"] == nil && (t.bar.did.last { $0.hasPrefix("words") } != nil), "words heard before it was sure are shown once it is")
    t.keys.up(); t.ears.done("hello"); t.bar.did = []
    t = start(); answer(t); Run.running("voice")?.end(); t.close(); t.listenForKeys(); t.bar.keyboard = []; played = []; t.bar.did = []
    t.keys.tapOnly(); expect(t.bar.up && t.bar.did.contains("type") && t.bar.keyboard == [true] && played.isEmpty, "a tap opens the bar for typing at once, with the keyboard, quietly")
    expect(t.ears.on, "the microphone stays warm a moment, for a second press"); t.keys.wait(); expect(!t.ears.on && t.bar.hasKeyboard, "then it's dropped, and the bar stays open")
    expect(Run.all.contains { $0.on && $0.args == ["quick.mjs", "skills", "t1"] }, "and asks for its skills, for /")
    expect((t.bar.last["agents"]?["list"] as? [[String: Any]])?.count == 2 && t.bar.last["agents"]?["current"] as? String == "t1", "and gives it the agents, for @")
    t.bar.message(["submit": "typed it"]); expect(Run.running("bridge.mjs")?.args[2] == "typed it" && t.bar.keyboard == [true], "Enter sends, and it keeps the keyboard for more")
    answer(t); Run.running("voice")?.end()
    t.keys.down(); expect(t.ears.on && t.bar.hasKeyboard, "holding while typing talks, the bar stays yours"); t.keys.up(); t.bar.typed = "more"; t.ears.done("more"); expect(Run.running("bridge.mjs")?.args[2] == "more", "and sends"); answer(t); Run.running("voice")?.end()
    t.keys.tap(); expect(!t.bar.up && t.bar.keyboard.last == false && t.bar.did.contains("untype"), "another tap closes it, and the keyboard goes back")
    t.keys.tap(); expect(t.bar.up && t.bar.hasKeyboard, "and opens it again"); t.bar.message(["escape": true]); expect(!t.bar.up && !t.bar.hasKeyboard, "Esc closes it")
    t.keys.tap(); t.bar.lostKeyboard(); expect(!t.bar.up && !t.bar.hasKeyboard, "so does a click somewhere else")
    t.keys.tap(); t.bar.message(["submit": "slow one"]); t.bar.message(["escape": true]); expect(t.bar.up && Run.running("bridge.mjs") != nil && !t.bar.hasKeyboard, "closed while a reply is on its way: it stays in sight"); answer(t); Run.running("voice")?.end()
    t.bar.did = []; t.keys.tap(); t.bar.message(["command": ["action": "skill", "name": "tldr", "args": "x"]])
    expect(Run.all.last { $0.args.contains("command") }?.args == ["quick.mjs", "command", "t1", #"{"action":"skill","args":"x","name":"tldr"}"#] || Run.all.last { $0.args.contains("command") }?.args.prefix(3) == ["quick.mjs", "command", "t1"], "a / command goes through quick.mjs, not as a message")
    Run.all.last { $0.args.contains("command") }!.say(["ok": true, "sent": "/tldr x"]); Run.all.last { $0.args.contains("command") }!.end(); expect(t.bar.last["note"]?["text"] as? String == "Sent /tldr x", "and says it went")
    t.bar.message(["pick": "t12"]); expect(t.agents.target?.name == "notes", "@ picks another agent"); expect(Run.all.contains { $0.on && $0.args == ["quick.mjs", "skills", "t12"] }, "and the / list follows it")
    t.agents.list[1].status = "blocked"; t.agents.target = t.agents.list[1]; t.agents.changed(); t.bar.message(["escape": true]); t.keys.tap()
    let p = Run.all.last { $0.args == ["quick.mjs", "prompt", "t12"] }; expect(p != nil, "it needs you: what it asks is read")
    p?.say(["ok": true, "kind": "choice", "id": "q1", "questions": [["question": "Push?", "options": [["label": "Yes"], ["label": "No"]]]]]); p?.end(); expect(t.bar.last["ask"]?["id"] as? String == "q1", "and shown")
    t.bar.message(["answer": ["id": "q1", "answers": [["pick": 1]]]]); let a = Run.all.last { $0.args.contains("answer") }; expect(a?.args == ["quick.mjs", "answer", "t12", "q1", #"[{"pick":1}]"#], "an answer goes as the phone's does: \(a?.args ?? [])")
    a?.say(["ok": true, "prompt": ["kind": "none"]]); a?.end(); expect(t.bar.last["ask"]?["kind"] as? String == "none" && t.bar.last["note"]?["text"] as? String == "Answered", "and it's gone")
    t.agents.list[1].status = nil; t.agents.pick(t.agents.list[0]); t.close()
    // Hands-free: a double tap. One more press sends; Esc drops it.
    t = start(); answer(t); Run.running("voice")?.end(); t.close(); t.listenForKeys(); played = []; t.bar.did = []
    t.ears.starts = 0; t.keys.doubleTap(); expect(t.ears.on && t.ears.starts == 1 && t.bar.lastArg["handsFree"] as? Bool == true && played == [.start], "a double tap talks hands-free, with the microphone of the first press, and the bar says so")
    expect(t.bar.hasKeyboard && t.bar.did.contains("type"), "the bar the first tap opened is the one that listens")
    t.keys.wait(); expect(t.ears.on, "it keeps listening")
    t.keys.shortcut(); expect(t.ears.on, "a shortcut later doesn't stop it")
    t.keys.tapOnly(); expect(!t.ears.on, "one more press ends it"); t.bar.typed = "free"; t.ears.done("free"); expect(Run.running("bridge.mjs")?.args[2] == "free" && t.bar.lastArg["handsFree"] as? Bool == false, "and sends"); t.bar.did = []; t.keys.wait(); expect(!t.bar.did.contains("type") && !t.bar.did.contains("untype"), "that press isn't a tap")
    answer(t); Run.running("voice")?.end(); t.close(); played = []
    t.keys.doubleTap(); t.keys.escape(); expect(!t.ears.on && t.bar.up && played == [.start, .back] && Run.all.filter { $0.args.contains("bridge.mjs") && $0.on }.isEmpty, "Esc drops it without sending, and you can type")
    t.bar.message(["escape": true]); expect(!t.bar.up, "Esc again closes it")
    t.keys.press(); t.keys.shortcut(); expect(!t.ears.on && !t.bar.up, "a press that was a shortcut (Option-E) drops the microphone, nothing shows")
    // It needs you (0.8.6): the bar comes up by itself with the question, no keyboard, and stays until it's answered or you press Esc.
    t = start(); answer(t); Run.running("voice")?.end(); t.close(); t.bar.did = []
    let needs = { () -> Run? in Run.all.last { $0.on && $0.args == ["working.mjs", "t1"] } }
    let asks = { (id: String) in let p = Run.all.last { $0.args == ["quick.mjs", "prompt", "t1"] && $0.on }; p?.say(["ok": true, "kind": "choice", "id": id, "questions": [["question": "Push?", "options": [["label": "Yes"], ["label": "No"]]]]]); p?.end() }
    needs()?.say(["working": false, "doing": "", "needs": true]); asks("q7")
    expect(t.bar.up && t.bar.lastArg["asking"] as? Bool == true && t.bar.last["ask"]?["id"] as? String == "q7" && !t.bar.hasKeyboard, "it needs you: the bar shows the question by itself, and leaves your keyboard alone")
    t.bar.message(["rest": true]); wait(0.4); expect(t.bar.up, "and doesn't fade while it waits")
    t.bar.message(["answer": ["id": "q7", "answers": [["pick": 1]]]]); let ans = Run.all.last { $0.args.contains("answer") }; ans?.say(["ok": true, "prompt": ["kind": "none"]]); ans?.end()
    expect(t.bar.lastArg["asking"] as? Bool == false && t.bar.did.last == "rest", "answered: it fades as a reply does")
    t.bar.message(["rest": true]); wait(0.4); expect(!t.bar.up, "and goes")
    needs()?.say(["working": false, "doing": "", "needs": true, "x": 1]); asks("q8"); expect(t.bar.up, "the next question shows it again")
    t.bar.message(["escape": true]); expect(!t.bar.up, "Esc puts it away")
    needs()?.say(["working": true, "doing": ""]); needs()?.say(["working": false, "doing": "", "needs": true]); asks("q8"); expect(!t.bar.up, "that question doesn't come back")
    t.bar.did = []; t.keys.tap(); t.keys.tap(); expect(!t.bar.up, "typing isn't held open by it")
    t.close(); t.press(); needs()?.say(["working": true, "doing": ""]); needs()?.say(["working": false, "doing": "", "needs": true]); expect(Run.all.last { $0.args == ["quick.mjs", "prompt", "t1"] && $0.on } == nil, "not while you talk"); t.close()
    do { Run.all = []; let t0 = Talk(); t0.agents.changed(); expect(Run.running("follow") != nil && !t0.bar.up, "it follows the agent from the start, so the bar opens with its messages at once") }
    do { t = start(); answer(t); Run.running("voice")?.end(); t.close(); t.listenForKeys(); t.bar.did = []; t.keys.tapOnly(); let opened = t.bar.did, up = t.bar.up; t.keys.wait()
      expect(up && opened.contains("type") && t.bar.did == opened && t.bar.up, "a tap opens it at once, and the end of the double-tap wait (280 ms) changes nothing on screen: \(t.bar.did)"); t.close() }
    // The Orb's dot (0.8.8): how it is at rest, from how the agent works; a click on it is a tap of the talk key.
    do { t = start(); answer(t); Run.running("voice")?.end(); t.close()
      let w = { () -> Run? in Run.all.last { $0.on && $0.args == ["working.mjs", "t1"] } }
      w()?.say(["working": true, "doing": "Run the checks"]); expect(t.bar.status == "working", "the dot: working")
      w()?.say(["working": false, "doing": ""]); expect(t.bar.status == "idle", "then idle")
      w()?.say(["working": false, "doing": "", "needs": true]); expect(t.bar.status == "needs", "it needs you")
      w()?.say(["working": false, "doing": ""]); expect(t.bar.status == "idle", "answered elsewhere: idle again"); t.close()
      t.bar.did = []; t.bar.orbClicked(); expect(t.bar.did.contains("type") && t.bar.hasKeyboard && t.bar.up, "a click on the dot opens it for typing")
      t.bar.did = []; t.bar.orbClicked(); expect(t.bar.did.contains("untype"), "another closes it"); t.close() }
    // The first-run hint: only until you've talked to an agent from this Mac.
    Settings.hinted = false; t = start(); expect(Settings.hinted && (t.bar.lastArg["hint"] as? [String: Any])?["hint"] as? String == "", "talked once: the hint goes for good")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
