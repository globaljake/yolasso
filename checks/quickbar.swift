// Checks the bar opened for typing (Resources/bar.html in Bar.swift, as a tap of the talk key opens it): the last messages, the
// / and @ lists, answering a question with keys, words being put together by an input method, hands-free, and that the panel
// takes the keyboard and hears when it's taken away. The window is far off the screen, and see-through.
//   mkdir -p .build/q && cp Resources/{bar.html,menubar.png} .build/q/ && swiftc -swift-version 5 -parse-as-library checks/quickbar.swift Sources/YoLasso/{Bar,Orb}.swift -o .build/q/check && .build/q/check [folder]
// With a folder after it, it also puts pictures there: typing, the / list, a question, hands-free.
import AppKit
import WebKit

struct Key { let title = "Right Option" }
enum Settings { static let key = Key(); static var talkBack = true, hinted = false, pos: CGPoint? = CGPoint(x: -30000, y: 100), style = "spotlight" }
enum Paths { static func helper(_ p: String) -> String { "helpers/" + p }; static let data = NSTemporaryDirectory() + "yolasso-quickbar-\(getpid())" }

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func main() {
    _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory)
    let bar = Bar(); bar.screens = { [NSRect(x: -40000, y: -40000, width: 80000, height: 80000)] }
    let panel = NSApp.windows.first { $0 is NSPanel && $0.contentView is WKWebView }!, web = panel.contentView as! WKWebView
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
      _ = js("document.getElementById('card').style.animation = 'none'; document.getElementById('card').style.transition = 'none'; document.querySelectorAll('.thrown').forEach((e) => e.classList.remove('thrown')); 1"); wait(0.6)      // a rope as it ends up: no frames are drawn off the screen
      bar.picture { i in if let t = i?.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: CommandLine.arguments[1] + "/quickbar-\(name).png")) }; done = true }
      while !done { wait(0.05) }
    }

    bar.ui("reset"); bar.ui("who", ["name": "trading"]); bar.ui("idle", ["stopped": true])
    bar.ui("chat", ["of": "t1 a", "items": (1...4).flatMap { [["kind": "you", "text": "Question \($0)"], ["kind": "say", "text": "Answer \($0)."]] }]); wait(0.4)
    bar.ui("type", ["key": "Right Option", "name": "trading"]); bar.takeKeyboard(); wait(0.4)
    expect(js("document.getElementById('t').readOnly ? 0 : 1") == "1" && js("document.activeElement.id") == "t", "opened: the cursor is in the field")
    expect(js("document.getElementById('t').placeholder") == "Message trading…", "it says who to")
    expect(js("[...document.querySelectorAll('#feed > :is(.you, .reply)')].filter((e) => e.offsetParent !== null).length") == "8", "all of the conversation, to scroll: \(js("[...document.querySelectorAll('#feed > *')].filter((e) => e.offsetParent !== null).map((e) => e.textContent).join('|')"))")
    expect(js("[...document.querySelectorAll('#feed > *')].every((e) => getComputedStyle(e).opacity === '1') ? 1 : 0") == "1", "none of it faded")
    expect(js("(() => { const f = document.getElementById('feed'); return f.scrollHeight - f.scrollTop - f.clientHeight < 2 ? 1 : 0 })()") == "1", "scrolled to its end")
    expect(shown("#keys") && js("document.getElementById('keys').textContent").contains("Right Option"), "and what the keys do")
    // Whether it really becomes key needs the app to have been in front once, which a check mustn't do on your screen: that it may.
    expect(panel.canBecomeKey && panel.styleMask.contains(.nonactivatingPanel), "the panel may take the keyboard, and doesn't bring the app forward")
    bar.ui("agents", ["current": "t1", "list": [["terminal": "t1", "name": "trading", "status": "idle", "place": ""], ["terminal": "t12", "name": "notes", "status": "working", "place": "server"], ["terminal": "t13", "name": "yolasso-phone", "status": "blocked", "place": ""]]])
    bar.ui("skills", ["of": "t1", "list": [["name": "tldr", "description": "A brief", "source": "user"], ["name": "ste", "description": "Plain words", "source": "user"]]])
    expect(!shown("#status"), "ready: no status line, as on the phone: \(js("document.getElementById('status').textContent"))")
    bar.ui("work", ["working": true, "doing": "Run the checks"]); expect(js("document.querySelector('#status .cap').textContent + ' · ' + document.querySelector('#status .q').textContent") == "Working · Run the checks", "working, and on what")
    shot("typing"); bar.ui("work", ["working": false, "doing": ""]); wait(0.1)
    expect(js("document.querySelector('#status .cap')?.textContent") == "Done", "it stopped: Done for a moment")
    wait(2.1); expect(!shown("#status"), "then it fades and goes")

    // the phone's look: times after 15 minutes, a command as a line, your reaction as a badge, how your words are doing
    let now = Date().timeIntervalSince1970 * 1000, min = 60000.0
    bar.ui("chat", ["of": "t1 b", "items": [
      ["kind": "you", "text": "What's on the calendar today?", "at": now - 95 * min], ["kind": "say", "text": "Two meetings: standup at ten and a review at three.", "at": now - 95 * min + 4000],
      ["kind": "you", "text": "Push the bundle when the checks pass", "at": now - 60 * min], ["kind": "say", "text": "Will do. Running them now.", "at": now - 60 * min + 5000],
      ["kind": "command", "text": "/compact", "at": now - 58 * min], ["kind": "you", "text": "👍 to \"Will do. Running them now.\": Yes, go ahead.", "at": now - 57 * min],
      ["kind": "say", "text": "Thanks.", "at": now - 57 * min + 3000], ["kind": "you", "text": "Is it live?", "at": now - 20 * min],
      ["kind": "say", "text": "Yes, it's live. Version 20261224 went out a minute ago.", "at": now - 20 * min + 4000]]]); wait(0.4); wait(0.4)
    expect(js("document.querySelectorAll('#feed > .stamp').length") == "3", "a time over the first, and after each 15 minutes: \(js("[...document.querySelectorAll('#feed > .stamp')].map((e) => e.textContent).join('|')"))")
    expect(js("document.querySelector('#feed > .sysline')?.textContent") == "You sent /compact", "a command is a line")
    expect(js("[...document.querySelectorAll('#feed > .you')].filter((e) => e.offsetParent !== null).some((e) => e.textContent.includes(' to \"')) ? 1 : 0") == "0", "your reaction's words aren't shown")
    expect(js("[...document.querySelectorAll('#feed > .reply')].find((e) => e.querySelector('.tapback'))?.textContent.startsWith('Will do') ? 1 : 0") == "1", "its badge is on the message")
    expect(js("document.querySelectorAll('#feed .rope').length && [...document.querySelectorAll('#feed > :is(.you, .reply)')].some((e) => e.classList.contains('roped')) ? 1 : 0") == "0", "no rope on any of them")
    bar.ui("you", ["text": "Did the phone get it?", "of": "t1 b", "files": []]); wait(0.15)
    expect(js("document.querySelector('#feed > .dlv')?.textContent") == "Sending…", "under your words: Sending…")
    bar.ui("event", ["ev": "sent"]); wait(0.15); expect(js("document.querySelector('#feed > .dlv')?.textContent") == "Delivered", "then Delivered")
    bar.ui("event", ["ev": "queued"]); wait(0.15); expect(js("document.querySelector('#feed > .dlv')?.textContent") == "Up next", "or Up next")
    bar.ui("event", ["ev": "thinking"]); wait(0.15); expect(js("document.querySelector('#feed > .dlv')?.textContent") == "Read", "and Read once it's on it")
    expect(js("document.querySelector('#feed > .wait.roped') && document.querySelector('#feed > .dlv').nextElementSibling === document.querySelector('#feed > .wait') ? 1 : 0") == "1", "the dots in their rope, after it")
    shot("chat")
    bar.ui("event", ["ev": "text", "text": ""]); wait(0.15)
    expect(js("document.querySelector('#feed > .wait') ? 1 : 0") == "0" && js("document.querySelector('#feed > :is(.you, .reply):last-of-type').textContent") == "Did the phone get it?", "nothing new: no bubble")
    bar.ui("event", ["ev": "text", "text": "Yes, it has it."]); bar.ui("event", ["ev": "done"]); wait(0.15)
    expect(js("document.querySelector('#feed > .dlv') ? 1 : 0") == "0" && js("document.querySelector('#feed > .reply:last-of-type').textContent").hasPrefix("Yes, it has it."), "its answer: filled, and the status goes")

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
    // 0.8.6: a question it came up with by itself, not opened for typing: there to click, and Esc closes it.
    bar.ui("untype"); bar.ui("ask", ["kind": "choice", "id": "q9", "summary": "Push it?", "questions": [["question": "Push the bundle now?", "options": [["label": "Yes"], ["label": "Not yet"]]]]]); bar.ui("asking", true); wait(0.3)
    expect(shown("#ask") && js("document.querySelector('#ask .hint').textContent").contains("Click an answer") && js("document.getElementById('t').placeholder") == "trading needs you", "asking by itself: \(js("document.querySelector('#ask .hint')?.textContent"))")
    got = []; _ = js("document.querySelector('#ask .opt[data-i=\"1\"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); 1"); wait(0.15)
    expect(((last("answer") as? [String: Any])?["answers"] as? [[String: Any]])?.first?["pick"] as? Int == 2, "a click answers")
    bar.ui("asking", false); bar.ui("ask", ["kind": "none"]); expect(!shown("#ask"), "and it goes")
    // No conversation through Yo Lasso with it yet: where it left off, dim, in its place. Never waits for anything.
    bar.ui("reset"); bar.ui("chat", ["of": "t9 a", "items": [], "said": "Shipped the fix; the checks pass."]); wait(0.3)
    expect(shown("#lately") && js("document.getElementById('lately').textContent") == "Lately: Shipped the fix; the checks pass.", "lately: \(js("document.getElementById('lately').textContent"))"); shot("lately")
    bar.ui("chat", ["of": "t9 a", "items": [["kind": "you", "text": "Hi"], ["kind": "say", "text": "Hello."]], "said": "Hello."]); wait(0.3); expect(!shown("#lately"), "a conversation takes its place")
    // 0.8.7, as on the phone: a question you answered, and what was typed straight into its terminal, with Catch me up.
    bar.ui("reset"); bar.ui("chat", ["of": "t11 a", "items": [["kind": "you", "text": "Can we hide the bar?"], ["kind": "say", "text": "Yes, in 0.8.6."], ["kind": "answer", "text": "Ship it", "question": "Release 0.8.6?"],
      ["kind": "outside", "text": "Add the switcher", "messages": 5, "summary": "Added the @ switcher and shipped 0.8.6."], ["kind": "you", "text": "Catch me up"], ["kind": "say", "text": "Here's where things are."],
      ["kind": "outside", "text": "Fix the bar", "messages": 3]]]); bar.ui("type", ["key": "Right Option", "name": "trading"]); wait(0.4)
    expect(js("document.querySelector('#feed > .answer')?.textContent") == "You answered “Ship it” · Release 0.8.6?", "you answered: \(js("document.querySelector('#feed > .answer')?.textContent"))")
    expect(js("[...document.querySelectorAll('#feed > .outside')].map((e) => e.textContent).join('|')") == "5 messages in the terminal“Added the @ switcher and shipped 0.8.6.”|3 messages in the terminal↻ Catch me up" && js("document.querySelector('#feed > .outside .catch').offsetParent === null ? 1 : 0") == "1", "the terminal's lines: \(js("[...document.querySelectorAll('#feed > .outside')].map((e) => e.textContent).join('|')"))"); shot("catchup")
    expect(js("document.querySelectorAll('#feed > .sysline .back').length") == "0", "no bubble behind those lines")
    got = []; _ = js("document.querySelector('#feed > .outside:last-of-type .catch').click(); 1"); wait(0.15)
    expect(last("submit") as? String == "Catch me up" && js("document.querySelector('#feed > .outside:last-of-type .catch').offsetParent === null ? 1 : 0") == "1", "a click sends Catch me up, and the button goes; the line stays")
    bar.ui("chat", ["of": "t11 a", "items": [["kind": "outside", "text": "More", "messages": 2]]]); wait(0.3); got = []
    _ = js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true })); 1"); wait(0.15)
    expect(last("submit") as? String == "Catch me up", "⌘↵ does it too, while it's there"); bar.ui("untype")

    // ---- The Orb (0.8.8): the same page, gestures and data; the card at the bottom right above its dot, its line at the bottom and
    // the rest above it. On a made-up screen far off this one. With a folder, a picture of each state as it looks on a screen.
    let off = NSRect(x: -30000, y: -30000, width: 1440, height: 900); bar.corner = { off }; bar.glow.screens = { [off] }
    var rests = 0; let told = bar.message; bar.message = { m in if m["rest"] != nil { rests += 1 }; told(m) }
    let above = { (a: String, b: String) in js("(() => { const x = document.querySelector('\(a)').getBoundingClientRect(), y = document.querySelector('\(b)').getBoundingClientRect(); return x.height > 0 && x.bottom <= y.top + 1 ? 1 : 0 })()") == "1" }
    let atBottom = { js("(() => { const c = document.getElementById('card').getBoundingClientRect(), r = document.getElementById('row').getBoundingClientRect(); return Math.abs(c.bottom - 1 - r.bottom) < 1.5 ? 1 : 0 })()") == "1" }
    // What it looks like on a screen: a desktop, the glow's windows and the dot (as the window server has them), and the card.
    typealias Grab = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
    let grabber = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage").map { unsafeBitCast($0, to: Grab.self) }
    let grab = { (w: NSWindow) -> CGImage? in grabber?(.null, 1 << 3, UInt32(w.windowNumber), 1 | 1 << 3)?.takeRetainedValue() }      // just that window, as drawn, at full resolution
    let orbShot = { (name: String) in
      guard CommandLine.arguments.count > 1 else { return }
      _ = js("document.getElementById('card').style.animation = 'none'; document.getElementById('card').style.transition = 'none'; document.getElementById('dot').style.transition = 'none'; document.querySelectorAll('.thrown').forEach((e) => e.classList.remove('thrown')); 1"); wait(0.7)
      var card: NSImage?, done = !bar.visible; if bar.visible { bar.picture { card = $0; done = true } }; while !done { wait(0.05) }
      let pic = NSImage(size: off.size); pic.lockFocus(); let all = NSRect(origin: .zero, size: off.size)
      NSGradient(colors: [NSColor(srgbRed: 0.08, green: 0.1, blue: 0.18, alpha: 1), NSColor(srgbRed: 0.04, green: 0.05, blue: 0.09, alpha: 1)])!.draw(in: all, angle: -70)
      for (x, y, r, c) in [(430.0, 90.0, 700.0, NSColor(srgbRed: 0.23, green: 0.16, blue: 0.42, alpha: 0.9)), (1220, 680, 560, NSColor(srgbRed: 0.11, green: 0.31, blue: 0.48, alpha: 0.8)), (930, 40, 480, NSColor(srgbRed: 0.48, green: 0.18, blue: 0.31, alpha: 0.6))] {
        NSGradient(colors: [c, c.withAlphaComponent(0)])!.draw(fromCenter: NSPoint(x: x, y: y), radius: 0, toCenter: NSPoint(x: x, y: y), radius: r, options: [])
      }
      let win = NSRect(x: 150, y: 170, width: 860, height: 560); NSColor(srgbRed: 0.106, green: 0.118, blue: 0.153, alpha: 1).setFill(); NSBezierPath(roundedRect: win, xRadius: 12, yRadius: 12).fill()      // an editor behind it
      NSColor(srgbRed: 0.137, green: 0.149, blue: 0.184, alpha: 1).setFill(); NSBezierPath(roundedRect: NSRect(x: win.minX, y: win.maxY - 30, width: win.width, height: 30), xRadius: 12, yRadius: 12).fill()
      for (i, c) in [NSColor.systemRed, .systemYellow, .systemGreen].enumerated() { c.setFill(); NSBezierPath(ovalIn: NSRect(x: win.minX + 14 + Double(i) * 20, y: win.maxY - 21, width: 12, height: 12)).fill() }
      for i in 0..<16 { NSColor(srgbRed: 0.45, green: 0.5, blue: 0.62, alpha: 0.35).setFill(); NSBezierPath(roundedRect: NSRect(x: win.minX + 24 + Double(i % 3) * 18, y: win.maxY - 60 - Double(i) * 28, width: Double([300, 420, 220, 360, 180][i % 5]), height: 9), xRadius: 4, yRadius: 4).fill() }
      let put = { (img: CGImage?, f: NSRect) in if let img { NSImage(cgImage: img, size: f.size).draw(in: f.offsetBy(dx: -off.minX, dy: -off.minY)) } }
      if bar.glow.on { bar.glow.windows.forEach { put(grab($0), $0.frame) } }
      if let card, let f = NSApp.windows.first(where: { $0 is NSPanel && $0.contentView is WKWebView })?.frame { card.draw(in: f.offsetBy(dx: -off.minX, dy: -off.minY)) }
      if bar.dot.visible { put(grab(bar.dot.panel), bar.dot.panel.frame) }
      pic.unlockFocus()
      if let t = pic.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: CommandLine.arguments[1] + "/orb-\(name).png")) }
      _ = js("document.getElementById('card').style.animation = ''; document.getElementById('card').style.transition = ''; document.getElementById('dot').style.transition = ''; 1")
    }
    let with = { (name: String) in bar.ui("who", ["name": name]); bar.ui("agents", ["current": name, "list": [["terminal": name, "name": name, "status": "idle", "place": ""]]]); type("") }
    bar.ui("reset"); with("yolasso"); bar.ui("idle", ["stopped": true]); bar.hide(); wait(0.2)
    bar.style = "orb"; wait(0.3)
    expect(js("document.body.classList.contains('orb') ? 1 : 0") == "1", "orb: the page knows")
    expect(bar.dot.visible && !bar.visible && bar.dot.size == 14, "at rest: only the dot, small"); orbShot("1-rest")
    expect(!bar.dot.wearsLasso, "at rest: a plain dot, no lasso")
    bar.dot.point(true); wait(0.3); expect(bar.dot.size == 52 && bar.dot.wearsLasso, "pointed at: it grows into the orb, with the lasso"); orbShot("1b-hover")
    bar.dot.point(false); wait(0.3); expect(bar.dot.size == 14 && !bar.dot.wearsLasso, "and back to the dot")
    bar.status("working"); wait(0.4); expect(bar.dot.size == 14 && !bar.dot.wearsLasso, "an agent working: the small plain dot, blue"); orbShot("2-rest-working")
    bar.status("needs"); wait(0.4); expect(bar.dot.size == 14 && !bar.dot.wearsLasso, "it needs you: the small plain dot, yellow"); orbShot("2b-rest-needs"); bar.status("idle")
    // A reply: a card above the dot, your words and its answer, that asks to go after the time to read it (Talk.putAway, unless the mouse is on it).
    bar.ui("chat", ["of": "t1 o", "items": [["kind": "you", "text": "Is 0.8.7 up on the website yet?"], ["kind": "say", "text": "Yes. **0.8.7** has been on yolasso.app since 9:30, and the appcast points at it."]]]); bar.show(); wait(0.5)
    expect(atBottom() && above("#feed", "#row") && shown("#feed"), "a reply: the card's line at the bottom, the conversation above it")
    expect(bar.dot.size == 14 && !bar.dot.wearsLasso, "the card up: the dot stays small and plain")
    rests = 0; bar.ui("rest", 300); wait(0.5); expect(rests == 1, "it asks to go once the reply's been read")
    orbShot("3-reply"); bar.ui("away"); wait(0.3); expect(js("document.getElementById('card').classList.contains('away') ? 1 : 0") == "1", "and fades"); bar.hide(); wait(0.2)
    // The terminal's line with Catch me up (0.8.16): as much room over the line and between it and the button as between two
    // bubbles, and a clear 12 under the button, before the Working card, so it reads as part of the conversation.
    bar.ui("reset"); with("yolasso")
    bar.ui("chat", ["of": "t3 o", "items": [["kind": "you", "text": "Swap the build?"], ["kind": "say", "text": "Good news, Apple already approved 0.7.1, so there was nothing to swap. Should I release it now?"], ["kind": "outside", "text": "Sign the commit", "messages": 11]]])
    bar.ui("type", ["key": "Right Option", "name": "yolasso"]); bar.ui("work", ["working": true, "doing": "Check if the commit carries a signature"]); bar.show(); wait(0.8)
    let gaps = js("(() => { document.getElementById('card').style.animation = 'none'; const l = document.querySelector('#feed > .outside'), r = (e) => e.getBoundingClientRect(), b = r(l.querySelector('.catch')), w = r(document.querySelector('#status .workcard')), p = r([...document.querySelectorAll('#feed > :is(.you, .reply)')].at(-1)), g = document.createRange(); g.selectNodeContents(l.firstChild); const x = r(g); const out = [x.top - p.bottom, b.top - x.bottom, w.top - b.bottom, Math.abs((b.left + b.right) / 2 - (r(document.getElementById('card')).left + r(document.getElementById('card')).right) / 2) < 2 ? 1 : 0].map(Math.round).join(' '); document.getElementById('card').style.animation = ''; return out })()").split(separator: " ").compactMap { Int($0) }
    expect(gaps.count == 4 && (6...10).contains(gaps[0]) && (6...9).contains(gaps[1]) && (11...14).contains(gaps[2]) && gaps[3] == 1, "the catch-up line: room over it, under its words, a clear gap before Working, centred: \(gaps)")
    orbShot("3b-catch-up"); bar.ui("work", ["working": false, "doing": ""]); bar.ui("untype"); bar.hide(); wait(0.3)
    // It needs you: the question, to click or answer with 1–9; it doesn't ask to go.
    bar.ui("reset"); with("yolasso-phone"); bar.status("needs")
    bar.ui("chat", ["of": "t2 o", "items": [["kind": "you", "text": "Publish the phone bundle when the tests pass"], ["kind": "say", "text": "All 214 tests pass. The bundle is signed."]]])
    bar.ui("ask", ["kind": "choice", "id": "q20", "summary": "Push it?", "questions": [["question": "Push the signed bundle to yolasso.app/phone now?", "options": [["label": "Yes, push it", "description": "live for every phone"], ["label": "Not yet", "description": "keep it local"], ["label": "Something else…", "other": true]]]]]); bar.ui("asking", true); bar.show(); wait(0.5)
    expect(shown("#ask") && above("#ask", "#row") && atBottom() && js("document.querySelectorAll('#ask .opt').length") == "3", "needs you: the choices above the line")
    expect(js("document.querySelector('#ask .hint').textContent").contains("Click an answer"), "to click, without the keyboard"); rests = 0; wait(0.4); expect(rests == 0, "and it stays"); orbShot("4-needs-you")
    got = []; _ = js("document.querySelector('#ask .opt[data-i=\"0\"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); 1"); wait(0.15)
    expect(((last("answer") as? [String: Any])?["answers"] as? [[String: Any]])?.first?["pick"] as? Int == 1, "a click answers")
    bar.ui("asking", false); bar.ui("ask", ["kind": "none"]); bar.status("idle"); bar.hide(); wait(0.2)
    // Holding the key: the screen's edges glow with your voice, and the card is only its line, with your words.
    bar.ui("reset"); with("daytrading-hub"); bar.ui("listen"); bar.show(); bar.listening(true); bar.ui("live"); bar.ui("words", "run noise trend on one year")
    for v in [0.3, 0.6, 0.75] as [Float] { bar.level(v); wait(0.05) }; wait(0.5)
    expect(bar.glow.on && bar.glow.windows.count == 1 && bar.glow.windows.allSatisfy { $0.isVisible && $0.ignoresMouseEvents && !$0.canBecomeKey }, "talking: the edges glow, click-through, never key")
    expect(!shown("#feed") && atBottom() && js("document.getElementById('t').value") == "run noise trend on one year", "the card is only its line, with what you're saying"); orbShot("5-hold-to-talk")
    bar.handsFree(true); bar.ui("words", "okay next, make the bar keep an unsent draft for five minutes"); bar.level(0.5); wait(0.4)
    expect(bar.dot.locked && shown("#hf"), "hands-free: the lock, on the dot and the line"); orbShot("6-hands-free")
    // 0.8.11: a screen plugged in mid-talk glows too, and unplugged it's gone; "Hide Others" leaves the glow and the dot.
    let screensChanged = { NotificationCenter.default.post(name: NSApplication.didChangeScreenParametersNotification, object: nil); wait(0.1) }
    bar.glow.screens = { [off, off.offsetBy(dx: 1440, dy: 0)] }; screensChanged()
    expect(bar.glow.windows.count == 2 && bar.glow.windows.allSatisfy { $0.isVisible && $0.alphaValue > 0.99 && !$0.canHide } && !bar.dot.panel.canHide, "a screen plugged in mid-talk: it glows too, and Hide Others leaves it")
    bar.glow.screens = { [off] }; screensChanged()
    expect(bar.glow.windows.map(\.frame) == [off] && bar.glow.windows[0].isVisible, "and unplugged: only the one that's left")
    bar.handsFree(false); bar.listening(false); bar.ui("idle", ["stopped": true]); wait(0.5); expect(!bar.glow.on, "the glow goes"); bar.hide(); wait(0.2)
    // 0.8.11, timing: talk for under 200 ms and the glow comes and goes cleanly; back while it's fading out, it goes on from where it
    // was, with no blink to nothing.
    bar.listening(true); wait(0.05); bar.listening(false); wait(0.5)
    expect(!bar.glow.on && bar.glow.windows.allSatisfy { !$0.isVisible }, "a 50 ms talk: no glow left behind")
    bar.listening(true); wait(0.3); bar.listening(false); wait(0.1); let fadingAt = bar.glow.windows.first?.alphaValue ?? 0
    bar.listening(true); let backAt = bar.glow.windows.first?.alphaValue ?? 0; wait(0.4)
    expect(fadingAt > 0.05 && backAt >= fadingAt - 0.01 && bar.glow.windows.allSatisfy { $0.isVisible && $0.alphaValue > 0.99 }, "back while it fades: from \(fadingAt), not from nothing (\(backAt))")
    bar.listening(false); bar.ui("idle", ["stopped": true]); wait(0.5)
    // The card: a reply in the middle of its grow, shown again while it fades out, the talk key while it fades, a question over a
    // reply, two replies at once, and a long one. Its bottom stays by the dot throughout, it never goes back into the dot, and the
    // long one scrolls inside its height.
    let orbPanel = NSApp.windows.first { $0 is NSPanel && $0.contentView is WKWebView }!
    let byDot = { orbPanel.frame.minY == off.minY + 84 - 24 && orbPanel.frame.maxX == off.maxX - 20 + 24 }
    let isAway = { js("document.getElementById('card').classList.contains('away') ? 1 : 0") == "1" }
    let reply = { (n: Int, t: String) in bar.ui("chat", ["of": "t\(n) o", "items": [["kind": "you", "text": "how's the build?"], ["kind": "say", "text": t]]]) }
    // (The page's animations don't advance in a window this far off the screen: window.swift steps the grow frame by frame.)
    bar.ui("reset"); with("yolasso"); bar.show(); wait(0.05); reply(30, "It's **green**. All 41 checks pass."); wait(0.5)
    expect(bar.visible && byDot() && !isAway() && orbPanel.alphaValue > 0.99, "a reply mid-grow: it grows on, by the dot")
    bar.hide(); wait(0.05); bar.show(); wait(0.5)
    expect(bar.visible && orbPanel.isVisible && orbPanel.alphaValue > 0.99 && !isAway() && byDot(), "shown again while it fades out: back, whole")
    bar.ui("away"); wait(0.05); bar.ui("listen"); wait(0.25); expect(!isAway(), "the talk key while it fades: it stays"); bar.ui("idle", ["stopped": true])
    let before = orbPanel.frame.height
    bar.ui("ask", ["kind": "choice", "id": "q31", "summary": "Ship it?", "questions": [["question": "Ship 0.8.11 now?", "options": [["label": "Yes"], ["label": "Not yet"]]]]]); bar.ui("asking", true); wait(0.4)
    expect(shown("#ask") && !isAway() && byDot() && orbPanel.frame.height > before, "a question over a reply: the card grows up from the dot")
    bar.ui("asking", false); bar.ui("ask", ["kind": "none"]); wait(0.2)
    reply(32, "First."); reply(33, "Second, right after."); wait(0.4)
    expect(byDot() && !isAway() && js("document.getElementById('feed').textContent").contains("Second"), "two quick replies: the newest, in place")
    reply(34, String(repeating: "A long reply that streams in and keeps going. ", count: 60)); wait(0.5)
    expect(byDot() && orbPanel.frame.height <= 620 + 48 && js("(() => { const f = document.getElementById('feed'); return f.scrollHeight > f.clientHeight + 20 && f.clientHeight <= 420 ? 1 : 0 })()") == "1", "a long reply: inside its height, \(orbPanel.frame.height)")
    bar.hide(); wait(0.3)
    // A tap: the card opens into a compact chat with the cursor in it; / and @ and Catch me up work as in the bar.
    bar.ui("reset"); with("yo lasso building")
    bar.ui("chat", ["of": "t3 o", "items": [["kind": "you", "text": "is 0.8.3 ready?"], ["kind": "say", "text": "Yes. **0.8.3** is built, signed and notarised. The chat bundle now updates itself every 3 hours."],
      ["kind": "you", "text": "does it keep the draft if I close the window?"], ["kind": "say", "text": "It does. The page stays loaded for 5 minutes after you close it, so your draft and scroll position are still there."],
      ["kind": "outside", "text": "Fix the bar", "messages": 3, "summary": "Moved the bar to the top centre and made it one size."]]])
    bar.show(); bar.ui("type", ["key": "Right Option", "name": "yo lasso building"]); bar.takeKeyboard(); type(""); wait(0.5)
    expect(js("document.activeElement.id") == "t" && js("document.getElementById('t').readOnly ? 0 : 1") == "1", "a tap: the cursor is in the field")
    expect(above("#feed", "#row") && above("#keys", "#row") && atBottom() && shown("#keys"), "the chat above the line, and what the keys do")
    expect(js("document.querySelector('#feed > .outside .catch')?.textContent") == "↻ Catch me up", "Catch me up is there"); orbShot("7-typing")
    bar.ui("agents", ["current": "t3", "list": [["terminal": "t3", "name": "yo lasso building", "status": "idle", "place": ""], ["terminal": "t4", "name": "daytrading-hub", "status": "working", "place": ""], ["terminal": "t5", "name": "yolasso-phone", "status": "blocked", "place": ""]]])
    type("@day"); expect(shown("#menu") && above("#menu", "#row") && js("document.querySelector('#menu .it.sel .nm').textContent") == "daytrading-hub", "@ lists the agents above the line"); orbShot("8-at-switch")
    got = []; key("Enter", false); expect(last("pick") as? String == "t4", "and Enter switches")
    type("/"); expect(shown("#menu") && js("document.querySelectorAll('#menu .it').length") != "0", "/ lists the commands"); type("")
    got = []; _ = js("document.querySelector('#feed > .outside .catch').click(); 1"); wait(0.15); expect(last("submit") as? String == "Catch me up", "and Catch me up sends")
    bar.ui("untype"); bar.giveKeyboardBack(); bar.hide(); wait(0.2)
    // Back to the Spotlight bar, at once: the same page.
    bar.style = "spotlight"; wait(0.3); expect(js("document.body.classList.contains('orb') ? 1 : 0") == "0" && !bar.dot.visible, "Spotlight again")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
