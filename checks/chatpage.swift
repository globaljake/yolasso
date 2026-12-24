// Checks the chat page as the Mac shows it (Chat.swift): the phone app's page with the Mac's touches (helpers/mac-chat.js
// and .css), in WebKit, from a page server that checks/chat.mjs starts with a pretend Herdr. Far off the screen; it never
// opens the real Character Viewer, it only hears that the page asked for it.
//   mkdir -p .build/w && swiftc -swift-version 5 -parse-as-library checks/chatpage.swift -o .build/w/chatpage && node checks/chat.mjs
import AppKit
import WebKit

@MainActor final class Heard: NSObject, WKScriptMessageHandler {
  var palette = 0
  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) { if (m.body as? [String: Any])?["palette"] != nil { palette += 1 } }
}

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { print(ok ? "✓ \(what)" : "✗ \(what)"); if !ok { failed = true } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  // A script's answer (it may wait on a promise), as a string.
  static func js(_ code: String, _ web: WKWebView) -> String {
    var out: String?, done = false
    web.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { r in
      switch r { case .success(let v): out = "\(v)"; case .failure(let e): out = "error: \(e)" }
      done = true
    }
    let end = Date() + 10; while !done, Date() < end { wait(0.02) }
    return out ?? "timed out"
  }
  // Until the page says yes, for at most `s` seconds.
  static func until(_ code: String, _ web: WKWebView, _ s: Double = 8) -> Bool {
    let end = Date() + s; while Date() < end { if js(code, web) == "1" { return true }; wait(0.1) }
    return false
  }

  static func main() {
    let app = NSApplication.shared; app.setActivationPolicy(.prohibited)
    guard CommandLine.arguments.count > 1, let url = URL(string: CommandLine.arguments[1]) else { print("usage: chatpage <the page's address>"); exit(2) }
    let heard = Heard(), conf = WKWebViewConfiguration(); conf.userContentController.add(heard, name: "mac")
    conf.userContentController.addUserScript(WKUserScript(source: "window.__errs = []; addEventListener('error', (e) => __errs.push(e.message)); addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason))); const ce = console.error; console.error = (...a) => { __errs.push(a.join(' ')); ce(...a); };", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let w = NSWindow(contentRect: .init(x: -30000, y: 100, width: 420, height: 720), styleMask: [.borderless], backing: .buffered, defer: false)
    let web = WKWebView(frame: w.contentView!.bounds, configuration: conf); web.pageZoom = 0.88; let occ = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:"); if web.responds(to: occ) { web.perform(occ, with: nil) }; w.contentView = web;      // far off the screen, but shown: the page is visible, as in the app
    w.orderFrontRegardless()
    web.load(URLRequest(url: url))

    expect(until("return document.documentElement.classList.contains('mac') && document.querySelectorAll('#feed .reply[data-at]').length > 0 ? 1 : 0", web, 15), "the page, with the Mac's touches and the conversation")
    if failed { print(js("return document.visibilityState + ' ' + document.documentElement.className + ' | ' + document.body.innerText.slice(0, 300) + ' | ' + JSON.stringify(window.__errs) + ' | ' + performance.getEntriesByType('resource').map((r) => r.name.replace(/k=\\w+/, 'k=…') + ' ' + r.responseStatus).join(', ')", web)) }
    expect(js("return getComputedStyle(document.querySelector('#orb')).display", web) == "none", "no talk button while the box is empty")

    // Pointing at an answer: when it was said.
    let time = js("""
      const e = document.querySelector('#feed .reply[data-at]'); e.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      const t = document.querySelector('#yl-hover-time'); return t && t.classList.contains('on') ? t.textContent : 'none';
      """, web)
    expect(time.range(of: #"\d:\d\d"#, options: .regularExpression) != nil, "pointing at it says when: \(time)")
    _ = js("document.querySelector('#feed').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))", web)
    expect(js("return document.querySelector('#yl-hover-time').classList.contains('on') ? 'on' : 'off'", web) == "off", "and goes when you point elsewhere")

    // Right-click: the tapback bar. Its +: the Character Viewer. What you pick there goes on the message.
    _ = js("const e = document.querySelector('#feed .reply[data-at]'); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }))", web)
    expect(until("return document.querySelector('.picker .tb.plus') ? 1 : 0", web), "right-click brings the tapback bar")
    _ = js("document.querySelector('.picker .tb.plus').click()", web)
    expect(until("return document.querySelector('yl-emoji-picker') ? 1 : 0", web), "its + asks for the Mac's emoji")
    let end = Date() + 3; while heard.palette == 0, Date() < end { wait(0.05) }
    expect(heard.palette == 1, "the Character Viewer is asked for, once")
    let focused = js("return (document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName) ?? ''", web)
    expect(focused == "yl-palette", "what it types goes to the page's box (\(focused))")
    expect(js("return document.querySelector('.picker .grid') ? 'grid' : 'no grid'", web) == "no grid", "not the phone's own grid")
    _ = js("const b = document.querySelector('#yl-palette'); b.value = '🎉'; b.dispatchEvent(new InputEvent('input', { bubbles: true }))", web)
    expect(until("return [...document.querySelectorAll('#feed .tapback')].some((t) => t.textContent.includes('🎉')) ? 1 : 0", web), "🎉 is on the message")

    // Esc in the Viewer's box closes the bar, as Esc on the bar does.
    _ = js("document.querySelector('#feed .reply[data-at]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }))", web)
    expect(until("return document.querySelector('.picker .tb.plus') ? 1 : 0", web), "right-click again")
    _ = js("document.querySelector('.picker .tb.plus').click()", web)
    expect(until("return document.querySelector('yl-emoji-picker') && document.activeElement?.id === 'yl-palette' ? 1 : 0", web), "the Viewer's box again")
    _ = js("document.querySelector('#yl-palette').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))", web)
    expect(until("return document.querySelector('.picker') ? 0 : 1", web, 3), "Esc closes the tapback bar")

    // Typing: the button is Send, and Enter sends.
    _ = js("document.querySelector('.scrim')?.click()", web); wait(0.3)
    _ = js("const t = document.querySelector('#t'); t.focus(); t.value = 'Typed on the Mac'; t.dispatchEvent(new InputEvent('input', { bubbles: true }))", web)
    expect(until("return getComputedStyle(document.querySelector('#orb')).display !== 'none' ? 1 : 0", web), "words in the box: the Send button")
    _ = js("document.querySelector('#t').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))", web)
    expect(until("return [...document.querySelectorAll('#feed .you')].some((e) => e.textContent.includes('Typed on the Mac')) && document.querySelector('#t').value === '' ? 1 : 0", web), "Enter sends it")
    _ = js("const t = document.querySelector('#t'); t.value = 'two'; t.dispatchEvent(new InputEvent('input', { bubbles: true })); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))", web)
    wait(0.3)
    expect(js("return document.querySelector('#t').value", web) == "two", "Shift-Enter doesn't")
    exit(failed ? 1 : 0)
  }
}
