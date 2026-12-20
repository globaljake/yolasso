// Checks the bar's window (Bar.swift) with its real page: where clicks go, when the x is there, and that none of it takes the
// keyboard. The window is far off the screen, and see-through.
//   mkdir -p .build/w && cp Resources/bar.html .build/w/ && swiftc -swift-version 5 -parse-as-library checks/window.swift Sources/YoLasso/Bar.swift -o .build/w/check && .build/w/check
import AppKit
import WebKit

struct Key { let title = "Right Option" }
enum Settings { static let key = Key(); static var pos: CGPoint? = CGPoint(x: -30000, y: 100) }
enum Paths { static func helper(_ p: String) -> String { "helpers/" + p } }

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func main() {
    _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory)
    let bar = Bar(); bar.screens = { [NSRect(x: -40000, y: -40000, width: 80000, height: 80000)] }; let panel = NSApp.windows.first { $0 is NSPanel }!; var got: [String] = []
    bar.message = { got += $0.keys.filter { !["h", "editable", "right", "bottom", "name", "still", "focused", "rest"].contains($0) } }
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

    mouse(-10, 60); expect(panel.ignoresMouseEvents, "beside the bar, clicks go to what's under it"); mouse(-4, -4); expect(panel.ignoresMouseEvents && x().isHidden, "also where the x would be")
    mouse(200, 20); expect(!panel.ignoresMouseEvents && !x().isHidden, "on the bar, the x is there"); mouse(-4, -4); expect(!panel.ignoresMouseEvents && !x().isHidden, "and it stays when you go to it")
    expect(click(2, 2, 1) == ["close"], "a click on the x closes"); mouse(28, 22); expect(click(28, 22, 1) == ["talk"], "a click on the lasso talks"); expect(click(28, 22, 2) == [], "the second half of a double click does nothing")
    expect(click(200, 20, 1) == [], "the rest of the top line does nothing"); expect(click(430, 22, 1) == ["agents"], "the name opens its menu")
    expect(!panel.canBecomeKey && !panel.isKeyWindow, "none of that takes the keyboard")
    bar.ui("listen"); wait(0.3); _ = click(28, 22, 1); expect(!panel.canBecomeKey, "nor does the lasso while you talk"); bar.ui("idle"); wait(0.3)
    let lasso = panel.contentView!.subviews.first { $0.accessibilityLabel() == "Talk" }!; expect(lasso.accessibilityRole() == .button && lasso.toolTip == "Talk", "the lasso is a button with a tooltip"); bar.listening(true); expect(lasso.accessibilityLabel() == "Send", "that says what a click does")
    bar.look(nil); expect(x().isHidden, "gone when the mouse is")
    // Press and move: from anywhere but the x and a speaker, and then nothing is clicked. Moving a little is still a click.
    bar.ui("chat", ["of": "t1 a", "items": (1...9).flatMap { [["kind": "you", "text": "Question \($0)"], ["kind": "say", "text": "Answer \($0), long enough to fill a line of the bar and go on to the next one."]] }]); bar.ui("spoken"); wait(1)
    var hand = CGPoint.zero; bar.mouse = { hand }
    let send = { (t: NSEvent.EventType, p: NSPoint) in panel.sendEvent(NSEvent.mouseEvent(with: t, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!) }
    let drag = { (x: Double, y: Double, by: Double, pause: Double) -> (first: Double, moved: Double, got: [String]) in
      let from = panel.frame, p = at(x, y); got = []; hand = .zero; send(.leftMouseDown, p); wait(pause)
      hand.x = min(by, 2); send(.leftMouseDragged, p); let first = panel.frame.minX - from.minX
      hand.x = by; hand.y = -by; send(.leftMouseDragged, p); let moved = panel.frame.minX - from.minX; expect(abs((from.maxY - panel.frame.maxY) - moved) < 0.01, "up and down too")
      send(.leftMouseUp, p); wait(0.4); return (first, moved, got)
    }
    let speaker = { (x: Double, y: Double) in      // of the last reply
      var r: [Double] = []; (panel.contentView as! WKWebView).evaluateJavaScript("(() => { const r = [...document.querySelectorAll('.again')].at(-1).getBoundingClientRect(); return [r.x + r.width / 2 - 24, r.y + r.height / 2 - 24] })()") { v, _ in r = v as? [Double] ?? [] }; wait(0.3); return (r[0], r[1])
    }
    for open in [false, true] {
      let how = open ? "open" : "glance"
      if open { hand = .zero; _ = drag(60, 130, 0, 0); expect(bar.opened, "a click on the conversation opens it"); mouse(200, 20); wait(0.5) }
      for (what, x, y) in [("the top line", 200.0, 20.0), ("the lasso", 28, 22), ("the name", 430, 22), ("a bubble", 60, 130), ("between the bubbles", 30, 60)] {
        let was = panel.frame, d = drag(x, y, 40, 0); expect(d.first == 2 && d.moved == 40, "\(how): \(what) drags, from the first pixel (\(d))"); expect(d.got == [] && bar.opened == open, "\(how): and isn't clicked: \(what) \(d.got)")
        expect(Settings.pos.map { abs($0.x - (was.minX + 64)) < 0.01 } ?? false, "\(how): it stays where you put it, from \(what)")
      }
      let was = panel.frame; expect(drag(28, 22, 2, 0).got == ["talk"] && panel.frame == was, "\(how): a shaky click on the lasso is a click"); expect(drag(430, 22, 2, 0).got == ["agents"] && panel.frame == was, "\(how): and on the name")
      let (sx, sy) = speaker(0, 0); expect(drag(sx, sy, 0, 0.2).got.contains("again"), "\(how): a speaker is clicked"); bar.ui("again"); let s = drag(sx, sy, 40, 0.2); expect(s.moved == 0 && panel.frame == was, "\(how): it doesn't drag"); bar.ui("again")
      mouse(2, 2); expect(drag(2, 2, 40, 0).moved == 0 && panel.frame == was, "\(how): nor does the x"); mouse(200, 20)
    }
    // It gets taller in your hand, and a swipe doesn't count there.
    hand = .zero; var f = panel.frame; send(.leftMouseDown, at(200, 20)); hand.x = 30; send(.leftMouseDragged, at(200, 20)); bar.ui("event", ["ev": "error", "text": "No."]); bar.ui("reset"); wait(0.5); expect(panel.frame.minX == f.minX + 30 && panel.frame.maxY == f.maxY && panel.frame.height < f.height, "a new height doesn't pull it out of your hand")
    got = []; let wheel = { (n: Int) in for _ in 0..<n { panel.sendEvent(NSEvent(cgEvent: CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: 0, wheel2: 9, wheel3: 0)!)!) } }
    wheel(5); wait(0.3); expect(!got.contains("swipe"), "no swipe while you drag"); send(.leftMouseUp, at(200, 20))
    expect(!panel.canBecomeKey && !panel.isKeyWindow, "dragging doesn't take the keyboard")
    // A screen that's gone.
    let was = Settings.pos!; bar.screens = { [NSRect(x: 0, y: 0, width: 1440, height: 900)] }; expect(bar.seen(was) == nil && bar.seen(.init(x: 1400, y: was.y)) == nil && bar.seen(.init(x: -300, y: 200)) != nil, "it's never out of reach"); bar.screens = { [NSRect(x: -40000, y: -40000, width: 80000, height: 80000)] }; expect(bar.seen(was) == was, "and back where you had it")
    // Small again: the same place, smoothly, with the newest exchange.
    bar.ui("chat", ["of": "t1 a", "items": (1...9).flatMap { [["kind": "you", "text": "Question \($0)"], ["kind": "say", "text": "Answer \($0)."]] }]); wait(0.5)
    if !bar.opened { _ = drag(60, 100, 0, 0) }; wait(0.5); f = panel.frame; bar.shrink(); var heights: [Double] = [], still = true
    for _ in 0..<50 { wait(0.01); if heights.last != panel.frame.height { heights.append(panel.frame.height) }; still = still && abs(panel.frame.maxY - f.maxY) < 0.01 && panel.frame.minX == f.minX }
    expect(still, "it stays where it is"); expect(heights.last! < f.height - 100 && heights == heights.sorted(by: >), "it only gets smaller: \(heights)"); print("shrinks in \(heights.count) steps"); expect(!bar.opened && !panel.isKeyWindow, "a glance again")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
