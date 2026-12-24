// Checks the bar opened for typing (Resources/bar.html in Bar.swift, as a tap of the talk key opens it): the last messages, the
// / and @ lists, answering a question with keys, words being put together by an input method, hands-free, and that the panel
// takes the keyboard and hears when it's taken away. The window is far off the screen, and see-through.
//   mkdir -p .build/q && cp Resources/bar.html .build/q/ && swiftc -swift-version 5 -parse-as-library checks/quickbar.swift Sources/YoLasso/Bar.swift -o .build/q/check && .build/q/check [folder]
// With a folder after it, it also puts pictures there: typing, the / list, a question, hands-free.
import AppKit
import WebKit

struct Key { let title = "Right Option" }
enum Settings { static let key = Key(); static var talkBack = true, pos: CGPoint? = CGPoint(x: -30000, y: 100) }
enum Paths { static func helper(_ p: String) -> String { "helpers/" + p }; static let data = NSTemporaryDirectory() + "yolasso-quickbar-\(getpid())" }

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func main() {
    _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory)
    let bar = Bar(); bar.screens = { [NSRect(x: -40000, y: -40000, width: 80000, height: 80000)] }
    let panel = NSApp.windows.first { $0 is NSPanel }!, web = panel.contentView as! WKWebView
    var got: [[String: Any]] = [], lost = 0
    bar.message = { m in if m["h"] == nil, m["editable"] == nil, m["name"] == nil, m["rest"] == nil, m["drag"] == nil, m["still"] == nil, m["selected"] == nil { got.append(m) } }
    bar.lostKeyboard = { lost += 1 }
    panel.alphaValue = 0; panel.orderFrontRegardless(); wait(2)
    let js = { (code: String) -> String in var out = "", done = false; web.evaluateJavaScript(code) { v, e in out = v.map { "\($0)" } ?? (e.map { "error: \($0)" } ?? ""); done = true }; let end = Date() + 5; while !done, Date() < end { wait(0.02) }; return out }
    _ = js("requestAnimationFrame = (f) => setTimeout(f, 8); 1")      // WebKit draws no frames for a window nobody can see
    let key = { (k: String, composing: Bool) in _ = js("window.dispatchEvent(new KeyboardEvent('keydown', { key: '\(k)', isComposing: \(composing), bubbles: true, cancelable: true })); 1"); wait(0.15) }
    let type = { (v: String) in _ = js("(() => { const t = document.getElementById('t'); t.value = \(Bar.json(v)); t.setSelectionRange(t.value.length, t.value.length); t.dispatchEvent(new Event('input')); return 1 })()"); wait(0.15) }
    let shown = { (sel: String) in js("(() => { const e = document.querySelector('\(sel)'); return e && e.offsetParent !== null ? 1 : 0 })()") == "1" }
    let last = { (k: String) in got.last { $0[k] != nil }?[k] }
    let shot = { (name: String) in
      guard CommandLine.arguments.count > 1 else { return }; var done = false; panel.alphaValue = 1; defer { panel.alphaValue = 0 }      // off the screen still, but drawn
      _ = js("document.getElementById('card').style.animation = 'none'; document.getElementById('card').style.transition = 'none'; 1"); wait(0.6)
      bar.picture { i in if let t = i?.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: CommandLine.arguments[1] + "/quickbar-\(name).png")) }; done = true }
      while !done { wait(0.05) }
    }

    bar.ui("reset"); bar.ui("who", ["name": "trading"]); bar.ui("idle", ["stopped": true])
    bar.ui("chat", ["of": "t1 a", "items": (1...4).flatMap { [["kind": "you", "text": "Question \($0)"], ["kind": "say", "text": "Answer \($0)."]] }]); wait(0.4)
    bar.ui("type", ["key": "Right Option", "name": "trading"]); bar.takeKeyboard(); wait(0.4)
    expect(js("document.getElementById('t').readOnly ? 0 : 1") == "1" && js("document.activeElement.id") == "t", "opened: the cursor is in the field")
    expect(js("document.getElementById('t').placeholder") == "Message trading…", "it says who to")
    expect(js("[...document.querySelectorAll('#feed > *')].filter((e) => e.offsetParent !== null).length") == "3", "the last three messages: \(js("[...document.querySelectorAll('#feed > *')].filter((e) => e.offsetParent !== null).map((e) => e.textContent).join('|')"))")
    expect(shown("#keys") && js("document.getElementById('keys').textContent").contains("Right Option"), "and what the keys do")
    // Whether it really becomes key needs the app to have been in front once, which a check mustn't do on your screen: that it may.
    expect(panel.canBecomeKey && panel.styleMask.contains(.nonactivatingPanel), "the panel may take the keyboard, and doesn't bring the app forward")
    bar.ui("agents", ["current": "t1", "list": [["terminal": "t1", "name": "trading", "status": "idle", "place": ""], ["terminal": "t12", "name": "notes", "status": "working", "place": "server"], ["terminal": "t13", "name": "yolasso-phone", "status": "blocked", "place": ""]]])
    bar.ui("skills", ["of": "t1", "list": [["name": "tldr", "description": "A brief", "source": "user"], ["name": "ste", "description": "Plain words", "source": "user"]]])
    expect(shown("#status") && js("document.getElementById('status').textContent") == "Ready", "the status line: \(js("document.getElementById('status').textContent"))")
    bar.ui("work", ["working": true, "doing": "Run the checks"]); expect(js("document.querySelector('#status .cap').textContent + ' · ' + document.querySelector('#status .q').textContent") == "Working · Run the checks", "working, and on what")
    shot("typing"); bar.ui("work", ["working": false, "doing": ""])

    // /
    type("/"); expect(shown("#menu") && js("document.querySelectorAll('#menu .it').length") == "5", "/ lists the commands and skills")
    expect(!shown("#feed"), "in place of the messages")
    shot("slash"); type("/tl"); expect(js("document.querySelector('#menu .it.sel .nm').textContent") == "/tldr", "fuzzy: tl is tldr")
    key("Escape", false); expect(!shown("#menu") && last("escape") == nil, "Esc first leaves the list, and nothing closes")
    type("/sd"); expect(js("document.querySelector('#menu .it.sel .nm')?.textContent") == "/ste" || js("document.querySelectorAll('#menu .it').length") == "0", "letters in order only")
    type("/tl"); key("Enter", false); expect(js("document.getElementById('t').value") == "/tldr ", "Enter takes it into the field")
    type("/tldr make it short"); got = []; key("Enter", false)
    let c = last("command") as? [String: Any]; expect(c?["action"] as? String == "skill" && c?["name"] as? String == "tldr" && c?["args"] as? String == "make it short" && last("submit") == nil, "and Enter runs it as a command, not a message: \(got)")
    type("/stop"); got = []; key("Enter", false); expect((last("command") as? [String: Any])?["action"] as? String == "stop", "stop from the list at once")
    type("/nothere hi"); got = []; key("Enter", false); expect(last("submit") as? String == "/nothere hi", "a / that isn't one is a message")

    // @
    type("hey @no"); expect(shown("#menu") && js("document.querySelector('#menu .it.sel .nm').textContent") == "notes", "@ lists the agents, fuzzy")
    got = []; key("Enter", false); expect(last("pick") as? String == "t12" && js("document.getElementById('t').value") == "hey", "Enter switches to it, and the @ goes")
    type("@"); key("ArrowDown", false); key("ArrowDown", false); got = []; key("Tab", false); expect(last("pick") as? String == "t13", "arrows and Tab too")

    // a question
    type(""); bar.ui("ask", ["kind": "choice", "id": "q1", "summary": "Push it?", "questions": [["question": "Push the bundle now?", "options": [["label": "Yes"], ["label": "Not yet"], ["label": "Type something else", "other": true]]]]]); wait(0.2)
    expect(shown("#ask") && js("document.querySelectorAll('#ask .opt').length") == "3", "it needs you: the question with its answers")
    expect(js("document.getElementById('status').textContent").hasPrefix("Needs you"), "and the status line says so"); shot("ask")
    got = []; key("2", false); expect(((last("answer") as? [String: Any])?["answers"] as? [[String: Any]])?.first?["pick"] as? Int == 2, "2 answers with the second")
    got = []; key("ArrowDown", false); key("Enter", false); expect(((last("answer") as? [String: Any])?["answers"] as? [[String: Any]])?.first?["pick"] as? Int == 2, "↓ ↵ too")
    got = []; key("3", false); expect(last("answer") == nil && js("document.getElementById('t').placeholder") == "Type your answer…", "the type-your-own one asks for words")
    type("tomorrow"); got = []; key("Enter", false); expect(((last("answer") as? [String: Any])?["answers"] as? [[String: Any]])?.first?["text"] as? String == "tomorrow" && last("submit") == nil, "and Enter answers with them")
    bar.ui("ask", ["kind": "none"]); expect(!shown("#ask"), "answered: it goes")

    // words being put together, and Enter
    type("こんにちは"); got = []; key("Enter", true); expect(last("submit") == nil, "Enter while an input method is still composing doesn't send")
    key("Enter", false); expect(last("submit") as? String == "こんにちは", "then it does")
    bar.ui("you", ["text": "こんにちは", "of": "t1 a", "files": []]); wait(0.2)
    expect(js("document.getElementById('t').readOnly ? 0 : 1") == "1" && js("document.activeElement.id") == "t" && js("document.getElementById('t').value") == "", "sent: the field is empty and still yours")

    // hands-free and the level
    bar.listening(true); bar.ui("handsFree", true); bar.ui("level", 0.8); wait(0.2)
    expect(shown("#hf") && shown("#meter"), "hands-free shows, with how loud you are"); expect(js("document.querySelector('#meter i:nth-child(3)').style.height") == "13.4px" || js("parseFloat(document.querySelector('#meter i:nth-child(3)').style.height) > 10 ? 1 : 0") == "1", "loud: tall bars")
    expect(js("document.getElementById('lhint').textContent").contains("tap Right Option"), "and how to send or cancel"); shot("handsfree")
    bar.ui("handsFree", false); bar.listening(false); wait(0.1); expect(!shown("#hf") && !shown("#meter"), "and goes")

    // closing: a draft is kept, the keyboard goes back
    type("half a thought"); bar.ui("untype"); bar.giveKeyboardBack(); wait(0.3)
    expect(!panel.isKeyWindow && js("document.getElementById('t').readOnly ? 1 : 0") == "1" && !shown("#keys"), "closed: the keyboard goes back, the field is the hint again")
    bar.ui("type", ["key": "Right Option", "name": "trading"]); expect(js("document.getElementById('t').value") == "half a thought", "opened again: the draft is there")
    lost = 0; panel.resignKey(); expect(lost == 1, "another window taking the keyboard is heard (a click elsewhere closes it)")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
