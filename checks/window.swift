// Checks the bar's window (Bar.swift) with its real page: where clicks go, when the x is there, and that none of it takes the
// keyboard. The window is far off the screen, and see-through.
//   mkdir -p .build/w && cp Resources/bar.html .build/w/ && swiftc -swift-version 5 -parse-as-library checks/window.swift Sources/YoLasso/{Bar,Orb}.swift -o .build/w/check && .build/w/check [folder]
// With a folder after it, it also puts pictures of the speaker there: talk back on, speaking, and off.
import AppKit
import WebKit

struct Key { let title = "Right Option" }
enum Settings { static let key = Key(); static var talkBack = true, hinted = false, pos: CGPoint? = CGPoint(x: -30000, y: 100), style = "spotlight" }
enum Paths { static func helper(_ p: String) -> String { "helpers/" + p }; static let data = NSTemporaryDirectory() + "yolasso-window-\(getpid())" }
// Files being dragged: only what the bar asks of a drag is real, the pasteboard with them.
final class Dragged: NSObject, NSDraggingInfo {
  let draggingPasteboard: NSPasteboard
  init(_ urls: [URL]) { draggingPasteboard = NSPasteboard(name: .init("yolasso-check-\(UUID().uuidString)")); draggingPasteboard.clearContents(); draggingPasteboard.writeObjects(urls as [NSURL]) }
  var draggingDestinationWindow: NSWindow? { nil }; var draggingSourceOperationMask: NSDragOperation { .copy }; var draggingLocation: NSPoint { .zero }; var draggedImageLocation: NSPoint { .zero }; var draggedImage: NSImage? { nil }
  var draggingSource: Any? { nil }; var draggingSequenceNumber: Int { 1 }; func slideDraggedImage(to _: NSPoint) {}; var draggingFormation: NSDraggingFormation { get { .default } set {} }; var animatesToDestination: Bool { get { false } set {} }
  var numberOfValidItemsForDrop: Int { get { 1 } set {} }; func enumerateDraggingItems(options _: NSDraggingItemEnumerationOptions = [], for _: NSView?, classes _: [AnyClass], searchOptions _: [NSPasteboard.ReadingOptionKey: Any] = [:], using _: (NSDraggingItem, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
  var springLoadingHighlight: NSSpringLoadingHighlight { .none }; func resetSpringLoading() {}
}

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func main() {
    _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory)
    let bar = Bar(); bar.screens = { [NSRect(x: -40000, y: -40000, width: 80000, height: 80000)] }; let panel = NSApp.windows.first { $0 is NSPanel && $0.contentView is WKWebView }!; var got: [String] = []
    bar.message = { got += $0.keys.filter { !["h", "editable", "right", "bottom", "name", "still", "focused", "rest", "drag", "selected"].contains($0) } }
    var cursors: [NSCursor] = [], keys: [Bool] = []; bar.cursor = { cursors.append($0) }; bar.keyboard = { keys.append($0) }      // yours stay as they are
    panel.alphaValue = 0; panel.orderFrontRegardless(); wait(2)
    (panel.contentView as! WKWebView).evaluateJavaScript("requestAnimationFrame = (f) => setTimeout(f, 8); 1")      // WebKit draws no frames for a window nobody can see
    bar.ui("reset"); bar.ui("who", ["name": "calendar"]); bar.ui("idle", ["stopped": true]); wait(0.5)
    // x and y from the card's top left corner.
    let at = { (x: Double, y: Double) in NSPoint(x: 24 + x, y: panel.frame.height - 24 - y) }
    let mouse = { (x: Double, y: Double) in bar.look(panel.convertPoint(toScreen: at(x, y))) }
    let click = { (x: Double, y: Double, n: Int) in
      for t in [NSEvent.EventType.leftMouseDown, .leftMouseUp] { panel.sendEvent(NSEvent.mouseEvent(with: t, location: at(x, y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil, eventNumber: 0, clickCount: n, pressure: 1)!) }
      wait(0.3); defer { got = [] }; return got
    }
    let x = { panel.contentView!.subviews.first { $0.accessibilityLabel() == "Close" }! }
    let lasso = panel.contentView!.subviews.first { $0.accessibilityLabel() == "Talk" }!
    // The name, at the right end of the top line (640 wide since 0.8.6): where the page has it.
    var wx = 0.0; (panel.contentView as! WKWebView).evaluateJavaScript("(() => { const r = document.getElementById('who').getBoundingClientRect(); return r.x + r.width / 2 - 24 })()") { v, _ in wx = (v as? Double) ?? 0 }; wait(0.3)

    mouse(-10, 60); expect(panel.ignoresMouseEvents, "beside the bar, clicks go to what's under it"); mouse(-4, -4); expect(panel.ignoresMouseEvents && x().isHidden, "also where the x would be")
    mouse(200, 20); expect(!panel.ignoresMouseEvents && !x().isHidden, "on the bar, the x is there"); mouse(-4, -4); expect(!panel.ignoresMouseEvents && !x().isHidden, "and it stays when you go to it")
    expect(click(2, 2, 1) == ["close"], "a click on the x closes"); mouse(28, 22); expect(click(28, 22, 1) == ["talk"], "a click on the lasso talks"); expect(click(28, 22, 2) == [], "the second half of a double click does nothing")
    expect(click(200, 20, 1) == [], "the rest of the top line does nothing"); expect(click(wx, 28, 1) == ["agents"], "the name opens its menu")
    expect(!panel.canBecomeKey && !panel.isKeyWindow, "none of that takes the keyboard")
    bar.ui("listen"); wait(0.3); _ = click(28, 22, 1); expect(!panel.canBecomeKey, "nor does the lasso while you talk"); bar.ui("idle"); wait(0.3)
    expect(lasso.accessibilityRole() == .button && lasso.toolTip == "Talk", "the lasso is a button with a tooltip"); bar.listening(true); expect(lasso.accessibilityLabel() == "Send", "that says what a click does"); bar.listening(false)
    bar.look(nil); expect(x().isHidden, "gone when the mouse is")
    // The speaker by the name, the same switch as in the lasso menu and Settings (Talk.talkBack; checks/conversation.swift): on, reading out loud, and off.
    let tbJS = "(() => { const b = document.getElementById('tb'), r = b.getBoundingClientRect(); return [b.className, b.getAttribute('aria-label'), b.getAttribute('aria-checked'), getComputedStyle(b).color, getComputedStyle(b.querySelector('.slash')).opacity, String(r.x + r.width / 2 - 24), String(r.y + r.height / 2 - 24)] })()"
    let tb = { () -> [String] in var r: [String] = []; (panel.contentView as! WKWebView).evaluateJavaScript(tbJS) { v, _ in r = v as? [String] ?? [] }; wait(0.4); return r }
    let shot = { (name: String) in
      guard CommandLine.arguments.count > 1 else { return }; var done = false; panel.alphaValue = 1; defer { panel.alphaValue = 0; (panel.contentView as! WKWebView).evaluateJavaScript("document.getElementById('card').style.transition = ''; 1") }      // off the screen still, but drawn
      (panel.contentView as! WKWebView).evaluateJavaScript("document.getElementById('card').style.transition = 'none'; 1"); wait(0.6)
      bar.picture { i in if let t = i?.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: CommandLine.arguments[1] + "/bar-\(name).png")) }; done = true }
      while !done { wait(0.05) }
    }
    (panel.contentView as! WKWebView).evaluateJavaScript("document.head.insertAdjacentHTML('beforeend', '<style>#tb, #tb * { transition: none !important; }</style>'); 1")      // no frames are drawn here, so a transition never ends
    bar.ui("chat", ["of": "t1 a", "items": [["kind": "you", "text": "Did the tests pass?"], ["kind": "say", "text": "Not all. Two failed, both in the date parser."]]]); wait(0.5)
    var b = tb(); expect(b.count == 7 && b[0] == "" && b[1] == "Talk back on" && b[2] == "true" && b[3] == "rgb(152, 161, 179)" && b[4] == "0", "the speaker, on: \(b)"); shot("on")
    bar.ui("speaker", ["on": true, "speaking": true]); bar.ui("speaking"); b = tb(); expect(b[0] == "speak" && b[3] == "rgb(177, 140, 255)" && b[4] == "0", "purple while it reads out loud: \(b)"); shot("speaking")
    bar.ui("speaker", ["on": false, "speaking": false]); bar.ui("spoken"); b = tb(); expect(b[0] == "off" && b[1] == "Talk back off" && b[2] == "false" && b[4] == "1", "off: an x for its waves: \(b)"); shot("off")
    let (tx, ty) = (Double(b[5]) ?? 0, Double(b[6]) ?? 0); mouse(tx, ty); expect(click(tx, ty, 1) == ["talkBack"], "a click on it turns talk back over, and doesn't open the agents")
    expect(!panel.canBecomeKey && !panel.isKeyWindow, "nor takes the keyboard")
    bar.ui("speaker", ["on": true, "speaking": false]); bar.ui("reset"); bar.ui("idle", ["stopped": true]); wait(0.3)
    // Press and move: from anywhere but the x, a speaker and the words of an open conversation, and then nothing is clicked. Moving a little is still a click.
    bar.ui("chat", ["of": "t1 a", "items": (1...9).flatMap { [["kind": "you", "text": "Question \($0)"], ["kind": "say", "text": "Answer \($0), long enough to fill a line of the bar and go on to the next one."]] }]); bar.ui("spoken"); wait(1)
    var hand = CGPoint.zero; bar.mouse = { hand }
    let send = { (t: NSEvent.EventType, p: NSPoint) in panel.sendEvent(NSEvent.mouseEvent(with: t, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!) }
    let drag = { (x: Double, y: Double, by: Double, pause: Double) -> (first: Double, moved: Double, got: [String]) in
      let from = panel.frame, p = at(x, y); got = []; hand = .zero; send(.leftMouseDown, p); wait(max(pause, bar.opened ? 0.15 : 0))      // open, it asks the page first
      hand.x = min(by, 2); send(.leftMouseDragged, p); let first = panel.frame.minX - from.minX
      hand.x = by; hand.y = -by; send(.leftMouseDragged, p); let moved = panel.frame.minX - from.minX; expect(abs((from.maxY - panel.frame.maxY) - moved) < 0.01, "up and down too")
      send(.leftMouseUp, p); wait(0.4); return (first, moved, got)
    }
    do { let b = tb(), (tx, ty) = (Double(b[5]) ?? 0, Double(b[6]) ?? 0), home = panel.frame, d = drag(tx, ty, 40, 0.2); expect(d.moved == 0 && panel.frame == home && d.got == ["talkBack"], "pressing on the talk back speaker doesn't drag the bar: \(d)") }
    let speaker = { (x: Double, y: Double) in      // of the last reply
      var r: [Double] = []; (panel.contentView as! WKWebView).evaluateJavaScript("(() => { const r = [...document.querySelectorAll('.again')].at(-1).getBoundingClientRect(); return [r.x + r.width / 2 - 24, r.y + r.height / 2 - 24] })()") { v, _ in r = v as? [Double] ?? [] }; wait(0.3); return (r[0], r[1])
    }
    let middle = { (what: String) in
      var r: [Double] = []; (panel.contentView as! WKWebView).evaluateJavaScript("(() => { const r = [...document.querySelectorAll('\(what)')].at(-1).getBoundingClientRect(); return [r.x + r.width / 2 - 24, r.y + r.height / 2 - 24] })()") { v, _ in r = v as? [Double] ?? [0, 0] }; wait(0.3); return (r[0], r[1])
    }
    // The rim of the last reply, beside its words.
    let bubble = { () -> (Double, Double) in
      var r: [Double] = []; (panel.contentView as! WKWebView).evaluateJavaScript("(() => { const r = [...document.querySelectorAll('.reply')].at(-1).getBoundingClientRect(); return [r.x + 6 - 24, r.y + r.height / 2 - 24] })()") { v, _ in r = v as? [Double] ?? [0, 0] }; wait(0.3); return (r[0], r[1])
    }
    for open in [false, true] {
      let how = open ? "open" : "glance"
      if open { hand = .zero; _ = drag(60, 130, 0, 0); expect(bar.opened, "a click on the conversation opens it"); mouse(200, 20); wait(0.5) }
      for (what, x, y) in [("the top line", 200.0, 20.0), ("the lasso", 28, 22), ("the name", wx, 28), (open ? "a bubble's edge" : "a bubble", open ? bubble().0 : 60, open ? bubble().1 : 130), ("between the bubbles", 30, 60)] {
        let was = panel.frame, d = drag(x, y, 40, 0); expect(d.first == 2 && d.moved == 40, "\(how): \(what) drags, from the first pixel (\(d))"); expect(d.got == [] && bar.opened == open, "\(how): and isn't clicked: \(what) \(d.got)")
        expect(Settings.pos.map { abs($0.x - (was.minX + 64)) < 0.01 } ?? false, "\(how): it stays where you put it, from \(what)")
      }
      let was = panel.frame; expect(drag(28, 22, 2, 0).got == ["talk"] && panel.frame == was, "\(how): a shaky click on the lasso is a click"); expect(drag(wx, 28, 2, 0).got == ["agents"] && panel.frame == was, "\(how): and on the name")
      let (sx, sy) = speaker(0, 0); expect(drag(sx, sy, 0, 0.2).got.contains("again"), "\(how): a speaker is clicked"); bar.ui("again"); let s = drag(sx, sy, 40, 0.2); expect(s.moved == 0 && panel.frame == was, "\(how): it doesn't drag"); bar.ui("again")
      mouse(2, 2); expect(drag(2, 2, 40, 0).moved == 0 && panel.frame == was, "\(how): nor does the x"); mouse(200, 20)
    }
    // It gets taller in your hand.
    hand = .zero; var f = panel.frame; send(.leftMouseDown, at(200, 20)); hand.x = 30; send(.leftMouseDragged, at(200, 20)); bar.ui("event", ["ev": "error", "text": "No."]); bar.ui("reset"); wait(0.5); expect(panel.frame.minX == f.minX + 30 && panel.frame.maxY == f.maxY && panel.frame.height < f.height, "a new height doesn't pull it out of your hand")
    send(.leftMouseUp, at(200, 20))
    expect(!panel.canBecomeKey && !panel.isKeyWindow, "dragging doesn't take the keyboard")
    // Two fingers on the trackpad, slow or a flick, any way: the card stays where it is and stays up. An open conversation scrolls.
    let scroll = { (x: Double, y: Double, dx: Int32, dy: Int32, n: Int) in
      let p = panel.convertPoint(toScreen: at(x, y)), h = NSScreen.screens.first?.frame.maxY ?? 0
      for i in 0..<n {
        let e = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0)!
        e.location = CGPoint(x: p.x, y: h - p.y); e.setIntegerValueField(.scrollWheelEventScrollPhase, value: Int64(i == 0 ? 1 : i == n - 1 ? 4 : 2))
        panel.sendEvent(NSEvent(cgEvent: e)!)
      }
      wait(0.4)
    }
    do {
      bar.ui("chat", ["of": "t1 a", "items": (1...9).flatMap { [["kind": "you", "text": "Question \($0)"], ["kind": "say", "text": "Answer \($0), long enough to fill a line of the bar and go on to the next one."]] }]); bar.ui("spoken"); wait(1)
      expect(bar.opened, "open, to scroll"); let (fx, fy) = middle(".reply"); let home = panel.frame; got = []
      // The page lets a wheel over an open conversation scroll it (WebKit doesn't scroll a window off the screen for an event sent here).
      let wheelKept = { (sel: String) -> Bool in var r: Any?, done = false; (panel.contentView as! WKWebView).evaluateJavaScript("(() => { const e = new WheelEvent('wheel', { cancelable: true, bubbles: true, deltaY: 60 }); document.querySelector('\(sel)').dispatchEvent(e); return e.defaultPrevented ? 0 : 1 })()") { v, _ in r = v; done = true }; while !done { wait(0.01) }; return r as? Int == 1 }
      expect(wheelKept("#feed .reply"), "open: two fingers on the conversation scroll it"); expect(!wheelKept("#row"), "open: and not the page on the top line")
      for (dx, dy, n) in [(Int32(0), Int32(-80), 4), (90, 0, 4), (-200, 0, 2), (0, 300, 2), (150, -150, 6)] {
        scroll(fx, fy, dx, dy, n); scroll(200, 20, dx, dy, n)
        expect(panel.frame == home && panel.alphaValue == 0 && panel.isVisible, "open: a scroll (\(dx), \(dy)) leaves the card where it is: \(panel.frame) \(home)")
      }
      bar.ui("glance"); wait(0.4); let glance = panel.frame; expect(!wheelKept("#feed .reply"), "glancing: the page doesn't scroll")
      for (dx, dy, n) in [(Int32(0), Int32(-80), 4), (90, 0, 4), (-200, 0, 2), (0, 300, 2)] {
        scroll(60, 130, dx, dy, n); scroll(200, 20, dx, dy, n)
        expect(panel.frame == glance && panel.isVisible, "glancing: a scroll (\(dx), \(dy)) leaves the card where it is: \(panel.frame) \(glance)")
      }
      expect(got.isEmpty, "and none of it tells the app anything: \(got)")
    }
    // A screen that's gone.
    let was = Settings.pos!; bar.screens = { [NSRect(x: 0, y: 0, width: 1440, height: 900)] }; expect(bar.seen(was) == nil && bar.seen(.init(x: 1400, y: was.y)) == nil && bar.seen(.init(x: -300, y: 200)) != nil, "it's never out of reach"); bar.screens = { [NSRect(x: -40000, y: -40000, width: 80000, height: 80000)] }; expect(bar.seen(was) == was, "and back where you had it")
    // A link opens, and that's all: the conversation stays closed. Pressing on it and moving is still a drag. The right button is for copying.
    NotificationCenter.default.addObserver(forName: NSMenu.didBeginTrackingNotification, object: nil, queue: nil) { n in let m = n.object as? NSMenu; MainActor.assumeIsolated { m?.cancelTrackingWithoutAnimation(); expect(false, "a web page's menu: \(m?.items.map(\.title) ?? [])") } }
    bar.ui("idle", ["stopped": true])
    for open in [false, true] {
      bar.ui("glance"); wait(0.2); var last: [String: Any] = [:]; let was = bar.message; bar.message = { if $0["link"] != nil || $0["menu"] != nil || $0["opened"] != nil { last = $0 }; was($0) }
      bar.ui("chat", ["of": "t2 a", "items": []]); bar.ui("chat", ["of": "t2 a", "items": [["kind": "you", "text": "See https://example.com/you."], ["kind": "say", "text": "It's **on** [this page](https://example.com/x?a=1&b=2)."]]]); wait(0.6)
      if open { let (lx, ly) = middle(".reply"); _ = drag(lx - 60, ly, 0, 0); wait(0.5); last = [:] }
      for (what, to) in [(".you a", "https://example.com/you"), (".reply a", "https://example.com/x?a=1&b=2")] {
        let (lx, ly) = middle(what), f = panel.frame; last = [:]; expect(drag(lx, ly, 0, 0).got == ["link"] && last["link"] as? String == to && panel.frame == f, "\(open) \(what): a click opens \(last)"); last = [:]
        if open { continue }; let d = drag(lx, ly, 40, 0); expect(d.moved == 40 && d.got == [] && last.isEmpty, "\(open) \(what): drags \(d)")
      }
      let (lx, ly) = middle(".reply a"), right = { (x: Double, y: Double) in last = [:]; for t in [NSEvent.EventType.rightMouseDown, .rightMouseUp] { send(t, at(x, y)) }; wait(0.4) }
      right(lx, ly); expect(last["menu"] as? String == "It's on this page (https://example.com/x?a=1&b=2)." && last["url"] as? String == "https://example.com/x?a=1&b=2", "\(open): the right button on a link: \(last)")
      let (bx, by) = middle(".you"); right(bx - 92, by); expect(last["menu"] as? String == "See https://example.com/you." && last["url"] as? String == "", "\(open): and beside one: \(last)"); right(200, 20); expect(last.isEmpty, "\(open): not on the top line")
      expect(!panel.canBecomeKey && !panel.isKeyWindow, "\(open): none of it takes the keyboard"); bar.message = was
    }
    // The words of an open conversation: dragging selects them, ⌘C copies them, and nothing moves or changes meanwhile.
    let js = { (code: String) -> Any? in var r: Any?, done = false; (panel.contentView as! WKWebView).evaluateJavaScript(code) { v, _ in r = v; done = true }; while !done { wait(0.01) }; return r }
    let long = [["kind": "you", "text": "Did the tests pass?"], ["kind": "say", "text": "Two failed, **both** in the date parser."]]
    bar.ui("chat", ["of": "t3 a", "items": long]); wait(0.5); if !bar.opened { _ = drag(60, 100, 0, 0); wait(0.5) }; keys = []
    var copied: [String] = []; let before = bar.message; bar.message = { if let s = $0["copy"] as? String { copied.append(s) }; before($0) }
    let words = { (_: Int) -> [Double] in js("(() => { const r = [...document.querySelectorAll('.reply .w')].at(-1).getClientRects()[0]; return [r.left - 24, r.right - 24, r.top + r.height / 2 - 24] })()") as! [Double] }
    let select = { (from: Double, to: Double, y: Double) in send(.leftMouseDown, at(from, y)); wait(0.15); for i in 1...6 { hand.x = Double(i) * 10; send(.leftMouseDragged, at(from + (to - from) * Double(i) / 6, y)); wait(0.03) }; send(.leftMouseUp, at(to, y)); wait(0.3) }
    var r = words(0); let home = panel.frame; hand = .zero; select(r[0] + 1, r[1] - 21.5, r[2])
    expect(panel.frame == home, "selecting doesn't move the bar"); expect(bar.selected == "Two failed, both in the date parser.", "selected: \(bar.selected)"); expect(keys == [true], "only then it takes the keyboard: \(keys)")
    bar.ui("chat", ["of": "t3 a", "items": long + [["kind": "you", "text": "And now?"], ["kind": "say", "text": "All of them pass."]]]); bar.ui("event", ["ev": "text", "text": "New."]); wait(0.5)
    expect(js("String(getSelection()).trim() + document.querySelectorAll('.reply').length") as? String == "Two failed, both in the date parser.1", "an update waits")
    let cmdC = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: .command, timestamp: 0, windowNumber: panel.windowNumber, context: nil, characters: "c", charactersIgnoringModifiers: "c", isARepeat: false, keyCode: 8)!
    expect(panel.performKeyEquivalent(with: cmdC) && copied == ["Two failed, both in the date parser."], "⌘C copies the words: \(copied)"); expect(keys == [true, false], "and your app has the keyboard again"); expect(js("String(getSelection()).trim()") as? String != "", "they stay selected")
    got = []; _ = click(r[0] + 60, r[2], 1); expect(bar.opened && got.isEmpty && bar.selected == "", "a click on words only ends that"); wait(0.5); expect(js("[...document.querySelectorAll('.reply')].at(-1).raw") as? String == "New.", "then it catches up")
    _ = js("ui.reset(); ui.idle({ stopped: true })"); bar.ui("chat", ["of": "t3 a", "items": long]); wait(0.5); r = words(0); keys = []; select(r[0] + 1, r[0] + 70, r[2]); expect(!bar.selected.isEmpty, "selected again"); _ = click(8, r[2] + 60, 1); wait(0.2); expect(bar.selected == "" && keys == [true, false] && bar.opened, "a click beside them ends it too")
    select(r[0] + 1, r[0] + 70, r[2]); expect(drag(250, 20, 40, 0).moved == 40 && !bar.selected.isEmpty, "you can move the bar with words selected"); bar.ui("you", ["text": "Go", "of": "t3"]); wait(0.3); expect(bar.selected == "", "sending ends it"); bar.message = before
    // It only borrows the keyboard for ⌘C: another key gives it back, so does another window taking it. The same words again take it again.
    _ = js("ui.reset(); ui.idle({ stopped: true })"); bar.ui("chat", ["of": "t3 a", "items": long]); wait(0.5); r = words(0); keys = []; select(r[0] + 1, r[0] + 70, r[2]); let a = bar.selected
    panel.sendEvent(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: panel.windowNumber, context: nil, characters: "a", charactersIgnoringModifiers: "a", isARepeat: false, keyCode: 0)!); wait(0.2)
    expect(!a.isEmpty && keys == [true, false] && bar.selected == "", "another key gives the keyboard back: \(keys)"); keys = []; _ = js("getSelection().removeAllRanges()"); wait(0.1); select(r[0] + 1, r[0] + 70, r[2]); expect(bar.selected == a && keys == [true], "the same words again: \(keys)")
    panel.resignKey(); wait(0.2); expect(bar.selected == "" && js("String(getSelection())") as? String == "", "another window took the keyboard: nothing selected")
    bar.ui("event", ["ev": "thinking"]); wait(0.1); expect(js("document.getElementById('t').placeholder") as? String == "Working…", "working"); bar.ui("event", ["ev": "error", "text": "Herdr didn’t answer."]); wait(0.2)
    expect(js("document.getElementById('t').placeholder") as? String == "Not sent" && (js("document.querySelector('.err')?.innerText") as? String ?? "").hasSuffix("Hold Right Option to try again."), "not sent: \(js("document.querySelector('.err')?.innerText") ?? "")")
    let link = [["kind": "say", "text": "See [this very page](https://example.com/x) for more."]]; bar.ui("idle", ["stopped": true]); bar.ui("chat", ["of": "t4 a", "items": link]); wait(0.5); r = words(0); let (lx, ly) = middle(".reply a"); got = []; select(lx - 20, lx + 20, ly); expect(got.isEmpty && bar.selected.count > 3 && "this very page".contains(bar.selected), "a drag that starts on a link selects: \(bar.selected) \(got)"); bar.unselect(); wait(0.2)
    // The cursor says what a press does.
    bar.ui("idle", ["stopped": true]); bar.ui("chat", ["of": "t3 a", "items": long]); wait(0.5); r = words(0); let cursor = { (x: Double, y: Double) -> NSCursor? in for _ in 0..<2 { mouse(x, y); wait(0.1) }; mouse(x, y); return cursors.last }
    for (what, x, y, want) in [("the lasso", 23.0, 23.0, NSCursor.pointingHand), ("the name", wx, 28, .pointingHand), ("the x", 2, 2, .pointingHand), ("the top line", 200, 20, .openHand), ("words", r[0] + 40, r[2], .iBeam), ("a bubble's edge", r[0] - 8, r[2], .openHand), ("beside a bubble", 440, r[2], .openHand), ("the app below", -10, 60, .arrow)] { expect(cursor(x, y) == want, "the cursor on \(what)") }
    // Small again: the same place, smoothly, with the newest exchange.
    bar.ui("chat", ["of": "t1 a", "items": (1...9).flatMap { [["kind": "you", "text": "Question \($0)"], ["kind": "say", "text": "Answer \($0)."]] }]); wait(0.5)
    if !bar.opened { _ = drag(60, 100, 0, 0) }; wait(0.5); f = panel.frame; bar.shrink(); var heights: [Double] = [], still = true
    for _ in 0..<50 { wait(0.01); if heights.last != panel.frame.height { heights.append(panel.frame.height) }; still = still && abs(panel.frame.maxY - f.maxY) < 0.01 && panel.frame.minX == f.minX }
    expect(still, "it stays where it is"); expect(heights.last! < f.height - 100 && heights == heights.sorted(by: >), "it only gets smaller: \(heights)"); print("shrinks in \(heights.count) steps"); expect(!bar.opened && !panel.isKeyWindow, "a glance again")
    // Files dragged onto it: it says what a drop does, and a drop hands them over. Then they wait as pictures and badges, each with
    // an x, for your words or the arrow; sent, your message shows them. The pictures come from the attachments folder by id.
    let day = Paths.data + "/attachments/2026-12-21", pid = "PicPicPic012", fid = "DocDocDoc012"; try? FileManager.default.createDirectory(atPath: day, withIntermediateDirectories: true); defer { try? FileManager.default.removeItem(atPath: Paths.data) }
    let img = NSImage(size: .init(width: 300, height: 200), flipped: false) { r in NSColor.systemTeal.setFill(); r.fill(); NSColor.systemYellow.setFill(); NSBezierPath(ovalIn: r.insetBy(dx: 90, dy: 40)).fill(); return true }
    try? NSBitmapImageRep(data: img.tiffRepresentation!)!.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(day)/\(pid)-chart.png"))
    try? JSONSerialization.data(withJSONObject: ["id": pid, "name": "chart.png", "kind": "image", "type": "image/png", "file": "\(day)/\(pid)-chart.png"]).write(to: URL(fileURLWithPath: "\(day)/\(pid).json"))
    let page = panel.contentView as! WKWebView, drop = Dragged([URL(fileURLWithPath: "\(day)/\(pid)-chart.png")]); var dropped: [URL] = []; bar.dropped = { dropped += $0 }
    _ = js("ui.reset(); ui.glance(); ui.idle({ stopped: true })"); bar.ui("chat", ["of": "t5 a", "items": []]); wait(0.4)
    expect(page.draggingEntered(drop) == .copy && bar.dragging && js("document.body.classList.contains('dropping')") as? Bool == true, "files over it: it says what a drop does"); shot("dropping")
    page.draggingExited(drop); _ = page.draggingEntered(Dragged([])); expect(!bar.dragging, "words or nothing: not ours")
    page.draggingExited(drop); expect(!bar.dragging && js("document.body.classList.contains('dropping')") as? Bool == false, "gone again when they leave")
    _ = page.draggingEntered(drop); expect(page.performDragOperation(drop) && dropped.map(\.lastPathComponent) == ["\(pid)-chart.png"] && !bar.dragging, "dropped: they're handed over: \(dropped)")
    let files: [[String: Any]] = [["id": pid, "name": "chart.png", "kind": "image"], ["id": fid, "name": "Q4 trades.pdf", "kind": "pdf"]]
    bar.ui("files", ["files": files, "hint": "Hold Right Option and say what to do with them", "note": ""]); wait(0.8)
    expect(js("[...document.querySelectorAll('#tray .file')].map((e) => e.className + ' ' + (e.querySelector('img')?.naturalWidth ?? e.innerText.trim())).join('|')") as? String == "file pic image 240|file PDF\nQ4 trades.pdf", "a picture, made small, and a badge: \(js("[...document.querySelectorAll('#tray .file')].map((e) => e.className + ' ' + (e.querySelector('img')?.naturalWidth ?? e.innerText.trim())).join('|')") ?? "")")
    expect(js("document.querySelector('#tray .hint').textContent") as? String == "Hold Right Option and say what to do with them", "with what to do"); shot("files")
    var ids: [String] = []; let had = bar.message; bar.message = { if let id = $0["unattach"] as? String { ids.append(id) }; had($0) }
    let (rx, ry) = middle("#tray .file .rm"); mouse(rx, ry); expect(click(rx, ry, 1).contains("unattach") && ids == [fid], "the x takes one away: \(ids)")
    let (gx, gy) = middle("#go"); mouse(gx, gy); expect(click(gx, gy, 1).contains("sendFiles"), "the arrow sends them as they are"); bar.message = had
    let (cx, cy) = middle("#tray .file img"), home2 = panel.frame; expect(drag(cx, cy, 40, 0).moved == 40, "the bar is still dragged by them"); _ = home2
    expect(!panel.canBecomeKey && !panel.isKeyWindow, "none of it takes the keyboard")
    bar.ui("files", ["files": [], "hint": "", "note": ""]); bar.ui("you", ["text": "What do you make of these?", "of": "t5 a", "files": files]); wait(0.8)
    expect(js("document.getElementById('tray').offsetHeight") as? Int == 0, "sent: the tray is gone")
    expect(js("[...document.querySelectorAll('.you .att .file')].length + ' ' + document.querySelector('.you .w').textContent") as? String == "2 What do you make of these?", "and your message has them"); _ = js("document.querySelectorAll('.thrown').forEach((e) => e.classList.remove('thrown'))"); shot("sent")
    bar.ui("chat", ["of": "t6 a", "items": [["kind": "you", "text": "", "files": [files[0]]], ["kind": "say", "text": "A teal chart with a yellow dot."]]]); wait(0.8)
    expect(js("document.querySelectorAll('.you').length + ' ' + document.querySelector('.you .att img')?.naturalWidth") as? String == "1 240", "files alone, from the agent's log"); shot("alone")
    bar.ui("files", ["files": [], "hint": "", "note": "folder: Folders can't go yet. Drop the files in it instead."]); wait(0.4); shot("note")
    // The working card: it works on after its answer. Under the conversation, with what it's doing; not while your words are last.
    bar.ui("files", ["files": [], "hint": "", "note": ""]); _ = js("ui.reset(); ui.idle({ stopped: true })")
    bar.ui("chat", ["of": "t7 a", "items": [["kind": "you", "text": "Run the full checks too."], ["kind": "say", "text": "On it, running them in the background."]]]); wait(0.5)
    let card = { js("document.querySelector('#work .workcard')?.className + ' | ' + document.querySelector('#work')?.textContent") as? String ?? "" }
    let h0 = panel.frame.height; bar.ui("work", ["working": true, "doing": "Run the checks"]); wait(0.5)
    expect(card() == "workcard | WorkingRun the checks", "the working card: \(card())"); expect(panel.frame.height > h0, "the bar grows to show it"); shot("working")
    bar.ui("work", ["working": false, "doing": ""]); wait(0.4); expect(card().hasPrefix("workcard fin | DoneFinished in the background"), "Done, with a check: \(card())"); shot("work-done")
    wait(1.5); expect(card().contains("fading") || card().contains("folding") || card() == "undefined | ", "then it fades: \(card())"); wait(1.0); expect(card() == "undefined | " && abs(panel.frame.height - h0) < 2, "and folds away, the bar with it: \(card())")
    bar.ui("you", ["text": "And?", "of": "t7 a"]); bar.ui("work", ["working": true, "doing": "x"]); wait(0.3); expect(card() == "undefined | ", "not while your words are last: \(card())")
    // One size (0.8.6), Spotlight's way: 640 wide in every state, its top where it was; only what's under the top line grows, down.
    _ = js("ui.reset(); ui.idle({ stopped: true })"); bar.ui("chat", ["of": "t8 a", "items": [["kind": "you", "text": "Hi"], ["kind": "say", "text": "Hello."]]]); wait(0.5)
    let top0 = panel.frame.maxY, lasso0 = lasso.frame
    let states: [(String, () -> Void, () -> Void)] = [
      ("typing", { bar.ui("type", ["key": "Right Option", "name": "calendar"]) }, { bar.ui("untype") }),
      ("hold to talk", { bar.listening(true) }, { bar.listening(false) }),
      ("hands-free", { bar.listening(true); bar.ui("handsFree", true) }, { bar.ui("handsFree", false); bar.listening(false) }),
      ("a question", { bar.ui("ask", ["kind": "choice", "id": "q1", "summary": "Push?", "questions": [["question": "Push it?", "options": [["label": "Yes"], ["label": "No"]]]]]); bar.ui("asking", true) }, { bar.ui("asking", false); bar.ui("ask", ["kind": "none"]) }),
      ("a reply", { bar.ui("you", ["text": "And?", "of": "t8 a"]); bar.ui("event", ["ev": "text", "text": "A reply long enough to take two lines in the bar, which is what a reply arriving does to it, and no more."]); bar.ui("event", ["ev": "done"]) }, {})]
    for (what, on, off) in states {
      on(); wait(0.5)
      expect(panel.frame.width == 640 + 48, "\(what): 640 wide (\(panel.frame.width - 48))"); expect(abs(panel.frame.maxY - top0) < 0.01, "\(what): its top stays put"); expect(lasso.frame == lasso0, "\(what): the lasso stays put")
      expect((js("document.getElementById('row').offsetHeight") as? Int) == 56, "\(what): the same top line")
      if what == "a question" { expect((js("document.getElementById('ask').offsetHeight") as? Int ?? 0) > 40 && !panel.canBecomeKey, "a question shows by itself, without the keyboard"); shot("ask") }
      if what == "typing" { shot("typing") } else if what == "hands-free" { shot("handsfree") } else if what == "a reply" { shot("reply") }
      off(); wait(0.3)
    }
    expect(js("getComputedStyle(document.getElementById('card')).transitionDuration") as? String == "0.12s, 0.12s, 0.12s", "it comes in within 120 ms: \(js("getComputedStyle(document.getElementById('card')).transitionDuration") ?? "")")
    // No flicker when it opens (0.8.6): the window is see-through until the page has drawn what it opens to, at the size that has,
    // then a pure 120 ms fade. Frames every 16 ms: the window's alpha and size, and what the page shows at that moment.
    do {
      bar.ui("chat", ["of": "t9 a", "items": [["kind": "you", "text": "Old question"], ["kind": "say", "text": "Old answer."]]]); bar.show(); wait(0.5); bar.hide(); wait(0.3)
      let new = (1...6).flatMap { [["kind": "you", "text": "New question \($0)"], ["kind": "say", "text": "New answer \($0), long enough to need a second line in the bar when it's shown."]] }
      var frames: [(t: Double, alpha: Double, h: Double, w: Double, page: String)] = []; let t0 = ProcessInfo.processInfo.systemUptime
      bar.ui("reset"); bar.show(); let first = panel.alphaValue; bar.ui("chat", ["of": "t10 a", "items": new]); bar.ui("type", ["key": "Right Option", "name": "calendar"])
      for _ in 0..<25 {
        let a = panel.alphaValue, f = panel.frame, t = ProcessInfo.processInfo.systemUptime - t0
        (panel.contentView as! WKWebView).evaluateJavaScript("document.querySelector('#feed > .you')?.textContent + '|' + document.getElementById('card').className + '|' + getComputedStyle(document.getElementById('card')).opacity") { v, _ in frames.append((t, a, f.height, f.width, v as? String ?? "")) }
        wait(0.016)
      }
      wait(0.2); let end = panel.frame
      let seen = frames.filter { $0.alpha > 0.001 }
      expect(first == 0, "it's put up see-through")
      expect(!seen.isEmpty && seen.allSatisfy { $0.h == end.height && $0.w == 640 + 48 && $0.page.hasPrefix("New question 1|") && !$0.page.contains("away") && $0.page.hasSuffix("|1") }, "once it can be seen, it's already as it ends up: \(frames.map { String(format: "%.0fms a%.2f h%.0f %@", $0.t * 1000, $0.alpha, $0.h, $0.page) })")
      expect(zip(frames, frames.dropFirst()).allSatisfy { $0.alpha <= $1.alpha + 0.001 }, "and only fades in, never back")
      expect(panel.alphaValue == 1 && (frames.first { $0.alpha >= 0.999 }?.t ?? 1) < 0.25, "in full within a quarter second: \(frames.map { String(format: "%.0f:%.2f", $0.t * 1000, $0.alpha) })")
      print("opens: " + frames.map { String(format: "%.0fms %.2f", $0.t * 1000, $0.alpha) }.joined(separator: ", "))
      bar.ui("untype"); bar.hide(); wait(0.3); panel.alphaValue = 0; panel.orderFrontRegardless()
    }
    // Going (0.8.16): as smooth as coming. The window fades over 180 ms in many small steps, never back; its size and what the page
    // shows stay as they were until it's gone (an open conversation stays open), and the Orb's card lifts meanwhile. Then it rests.
    let closes = { (orb: Bool) in
      bar.ui("chat", ["of": "t11 a", "items": (1...4).flatMap { [["kind": "you", "text": "Close question \($0)"], ["kind": "say", "text": "Close answer \($0)."]] }]); bar.show(); wait(0.6)
      _ = js("document.getElementById('feed').click(); 1"); wait(0.5); expect(bar.opened && panel.alphaValue == 1, "\(orb): open, to close")
      let home = panel.frame, t0 = ProcessInfo.processInfo.systemUptime; var frames: [(t: Double, alpha: Double, f: NSRect, shown: Bool, page: String)] = []
      bar.hide()
      for _ in 0..<20 {
        let a = panel.alphaValue, f = panel.frame, v = panel.isVisible, t = ProcessInfo.processInfo.systemUptime - t0
        (panel.contentView as! WKWebView).evaluateJavaScript("document.body.classList.contains('open') + '|' + document.getElementById('card').className") { r, _ in frames.append((t, a, f, v, r as? String ?? "")) }
        wait(0.016)
      }
      wait(0.1); let seen = frames.filter { $0.shown && $0.alpha > 0.001 }
      expect(seen.count >= 6 && Set(seen.map { ($0.alpha * 100).rounded() }).count >= 6, "\(orb): it fades out in many steps: \(frames.map { String(format: "%.0f:%.2f", $0.t * 1000, $0.alpha) })")
      expect(zip(frames, frames.dropFirst()).allSatisfy { $0.alpha >= $1.alpha - 0.001 }, "\(orb): and only fades out, never back")
      expect(seen.allSatisfy { $0.f == home && $0.page.hasPrefix("true|") && !$0.page.contains("away") && $0.page.contains("lift") == orb }, "\(orb): nothing in it changes while it fades\(orb ? ", but the lift" : ""): \(seen.map { "\($0.f.height) \($0.page)" })")
      expect(panel.ignoresMouseEvents || !panel.isVisible, "\(orb): clicks go through it meanwhile")
      expect(!panel.isVisible && (frames.first { !$0.shown }?.t ?? 1) < 0.26, "\(orb): gone in a quarter second: \(frames.map { String(format: "%.0f:%@", $0.t * 1000, $0.shown ? "up" : "gone") })")
      let after = js("document.body.classList.contains('open') + '|' + document.getElementById('card').className") as? String ?? ""
      expect(!bar.opened && after.hasPrefix("false|") && after.contains("away") && !after.contains("lift"), "\(orb): then it rests, glancing: \(after)")
      print("closes\(orb ? " (orb)" : ""): " + frames.map { String(format: "%.0fms %.2f", $0.t * 1000, $0.alpha) }.joined(separator: ", "))
      got = []
    }
    closes(false); panel.alphaValue = 0; panel.orderFrontRegardless()
    // The Orb (0.8.8, Orb.swift), on a made-up screen far off this one: the card at the bottom right above its dot, its line at the
    // bottom; the dot there at rest too; while you talk, a glow over each screen that clicks go through and that never takes the keyboard.
    do {
      let off = NSRect(x: -30000, y: -30000, width: 1440, height: 900); bar.corner = { off }; bar.glow.screens = { [off, off.offsetBy(dx: 1440, dy: 0)] }
      var orbClicks = 0; bar.orbClicked = { orbClicks += 1 }
      bar.ui("reset"); bar.ui("who", ["name": "calendar"]); bar.ui("idle", ["stopped": true]); bar.style = "orb"; bar.show(); wait(0.6)
      expect(js("document.body.classList.contains('orb')") as? Bool == true, "the page is in the Orb's style")
      // 0.8.9: the card grows out of the dot. Its grow animation, held and stepped 16 ms at a time: the first frames sit at the dot
      // (the top of the 52 pt dot, 26 pt in from the card's right), small and clear, then it only gets bigger, up and to the left, to
      // where it stays. Its window is there at once (no window fade). Closing: a fade with a lift, the window going after it.
      do {
        bar.hide(); wait(0.4); bar.show()
        var tries = 0; while js("document.getElementById('card').classList.contains('grow')") as? Bool != true, tries < 100 { wait(0.005); tries += 1 }
        let raw = js("""
          (() => { const c = document.getElementById('card'), a = c.getAnimations().find((x) => x.animationName === 'grow'); if (!a) return '';
            a.pause(); const out = [];
            for (let t = 0; t <= 272; t += 16) { a.currentTime = t; const r = c.getBoundingClientRect(); out.push([t, r.left, r.top, r.right, r.bottom, +getComputedStyle(c).opacity].join(',')); }
            a.finish(); return out.join(';'); })()
          """) as? String ?? ""
        let frames = raw.split(separator: ";").map { $0.split(separator: ",").compactMap { Double($0) } }.filter { $0.count == 6 }
        let p = panel.frame, ox = off.maxX - 46 - p.minX, oy = p.maxY - (off.minY + 46)      // the dot's middle, in the page (from its top left), as in the playground (0.8.11)
        let end = js("(() => { const r = document.getElementById('card').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].join(','); })()") as? String ?? ""
        let fin = end.split(separator: ",").compactMap { Double($0) }
        print("grows: " + frames.map { String(format: "%.0fms %.0fx%.0f@%.0f,%.0f a%.2f", $0[0], $0[3] - $0[1], $0[4] - $0[2], $0[3], $0[4], $0[5]) }.joined(separator: ", "))
        expect(frames.count == 18 && fin.count == 4, "the grow animation runs when it opens: \(frames.count) frames")
        if frames.count == 18, fin.count == 4 {
          let w = { (f: [Double]) in f[3] - f[1] }, W = fin[2] - fin[0]
          let f0 = frames[0], f1 = frames[1]
          expect(abs(f0[3] - ox) < 8 && abs(f0[4] - oy) < 8 && w(f0) < 0.2 * W && f0[5] < 0.05, "its first frame is at the dot, 15 % and clear: \(f0) dot \(ox),\(oy)")
          expect(abs(f1[3] - ox) < 20 && abs(f1[4] - oy) < 20 && w(f1) < 0.6 * W, "and so is the next, 16 ms on: \(f1)")
          let rising = zip(frames, frames.dropFirst()).allSatisfy { a, b in w(b) >= w(a) - 0.5 || w(a) >= W * 0.99 }
          expect(rising, "it only gets bigger until it's full size")
          expect(zip(frames, frames.dropFirst()).allSatisfy { a, b in b[2] <= a[2] + 0.5 || w(a) >= W * 0.99 }, "its top only goes up: it grows away from the dot")
          expect(frames.last.map { abs($0[1] - fin[0]) < 1 && abs($0[4] - fin[3]) < 1 } == true, "and ends where the card stays")
        }
        expect(panel.alphaValue > 0.99, "its window is there at once: \(panel.alphaValue)")
        wait(0.3); closes(true)
        bar.show(); wait(0.6)
      }
      expect(panel.frame.width == 400 + 48 && panel.frame.maxX == off.maxX - 20 + 24 && panel.frame.minY == off.minY + 84 - 24, "orb: 400 wide at the bottom right, 12 over the big dot: \(panel.frame)")
      expect(bar.dot.visible && bar.dot.panel.frame.midX == off.maxX - 46 && bar.dot.panel.frame.midY == off.minY + 46 && !bar.dot.panel.canBecomeKey && bar.dot.panel.styleMask.contains(.nonactivatingPanel), "its dot is there, and never takes the keyboard: \(bar.dot.panel.frame)")
      let line = { () -> Double in lasso.convert(lasso.bounds, to: nil).midY }      // from the window's bottom
      expect(abs(line() - 53) < 1, "the lasso is on its line at the bottom: \(line())")
      let bottom0 = panel.frame.minY
      for (what, on, undo) in states {
        on(); wait(0.5)
        expect(panel.frame.width == 400 + 48, "orb, \(what): 400 wide"); expect(abs(panel.frame.minY - bottom0) < 0.01, "orb, \(what): its bottom stays put"); expect(abs(line() - 53) < 1, "orb, \(what): the lasso stays on its line")
        expect(js("(() => { const c = document.getElementById('card').getBoundingClientRect(), r = document.getElementById('row').getBoundingClientRect(); return Math.abs(c.bottom - 1 - r.bottom) < 1.5 ? 1 : 0 })()") as? Int == 1, "orb, \(what): the line is the card's bottom")
        if what == "a question" { expect(!panel.canBecomeKey, "orb: a question shows by itself, without the keyboard") }
        undo(); wait(0.3)
      }
      // Where clicks go: the lasso on the bottom line talks, the x is at the top left, and the card doesn't move when you drag it.
      let ch = panel.frame.height - 48
      mouse(200, ch - 20); expect(click(30, ch - 28, 1) == ["talk"], "orb: a click on the lasso talks"); mouse(200, ch - 20); expect(click(2, 2, 1) == ["close"], "the x is at the top left")
      let f0 = panel.frame, pos0 = Settings.pos, start = panel.convertPoint(toScreen: at(200, ch - 28)); var m = start; bar.mouse = { m }
      for (t, d) in [(NSEvent.EventType.leftMouseDown, 0.0), (.leftMouseDragged, 30.0), (.leftMouseDragged, 90.0), (.leftMouseUp, 90.0)] {
        m = NSPoint(x: start.x - d, y: start.y + d); panel.sendEvent(NSEvent.mouseEvent(with: t, location: panel.convertPoint(fromScreen: m), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!); wait(0.15)
      }
      bar.mouse = { NSEvent.mouseLocation }; got = []
      expect(panel.frame == f0 && Settings.pos == pos0, "orb: dragging doesn't move it, nor where the Spotlight bar goes: \(panel.frame)")
      // The dot: a click on it comes to Talk (a tap of the talk key); beside it, nothing.
      let dv = bar.dot.panel.contentView!, mid = NSPoint(x: dv.bounds.midX, y: dv.bounds.midY)
      for t in [NSEvent.EventType.leftMouseDown, .leftMouseUp] { bar.dot.panel.sendEvent(NSEvent.mouseEvent(with: t, location: mid, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: bar.dot.panel.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!) }
      expect(orbClicks == 1 && !bar.dot.panel.isKeyWindow, "a click on the dot opens it for typing, and the dot doesn't take the keyboard")
      expect(dv.hitTest(NSPoint(x: 2, y: 2)) == nil, "its corners are see-through to clicks")
      // Talking: the glow.
      expect(!bar.glow.on && bar.glow.windows.allSatisfy { !$0.isVisible }, "no glow until you talk")
      bar.listening(true); bar.handsFree(true); for v in [0.2, 0.7, 0.9] as [Float] { bar.level(v); wait(0.05) }; wait(0.5)
      let g = bar.glow.windows
      expect(bar.glow.on && g.count == 2 && g.map(\.frame) == [off, off.offsetBy(dx: 1440, dy: 0)] && g.allSatisfy { $0.isVisible && $0.alphaValue > 0.99 }, "talking: one glow over each screen: \(g.map(\.frame))")
      g.forEach { $0.makeKey() }
      expect(g.allSatisfy { $0.ignoresMouseEvents && !$0.canBecomeKey && !$0.canBecomeMain && !$0.isKeyWindow && $0.styleMask == [.borderless] && !$0.isOpaque }, "which clicks go through, and which never takes the keyboard")
      expect(bar.dot.live && bar.dot.locked && bar.dot.size == 14, "the dot stays small, with the hands-free lock")
      expect((js("document.getElementById('hf').offsetParent !== null") as? Bool) == true, "and the card's line says hands-free")
      bar.handsFree(false); bar.listening(false); wait(0.6); expect(!bar.glow.on && g.allSatisfy { !$0.isVisible } && !bar.dot.live, "done talking: the glow fades and goes")
      // Back to the Spotlight bar, at once.
      bar.style = "spotlight"; wait(0.5)
      expect(js("document.body.classList.contains('orb')") as? Bool == false && panel.frame.width == 640 + 48 && !bar.dot.visible, "Spotlight again: 640 wide, no dot")
      expect(abs(lasso.convert(lasso.bounds, to: nil).midY - (panel.frame.height - 53)) < 1, "and the lasso on its line at the top again")
      bar.listening(true); wait(0.3); expect(!bar.glow.on, "no glow in the Spotlight bar"); bar.listening(false)
      bar.hide(); wait(0.3); panel.alphaValue = 0; panel.orderFrontRegardless()
    }
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
