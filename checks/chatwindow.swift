// Checks the chat's window and popover (Chat.swift) with a made-up phone that points at the page server checks/chat.mjs starts
// (a pretend Herdr): the page comes once the key is there, it moves between the window and the popover and stays one page,
// links go to your browser, opened again it shows what the agent said while it was closed (within about a second), and once
// closed for long enough the page and the server go.
//   mkdir -p .build/w && swiftc -swift-version 5 -parse-as-library checks/chatwindow.swift Sources/YoLasso/Chat.swift -o .build/w/chatwindow && node checks/chat.mjs
import AppKit
import WebKit

func log(_ s: String) { print("log: \(s)") }
@MainActor final class Phone {
  static var port = 0
  var keyFile = "", served = 0, done = 0
  func serveHere() { served += 1 }
  func doneHere() { done += 1 }
}

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { print(ok ? "✓ \(what)" : "✗ \(what)"); if !ok { failed = true } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func js(_ web: WKWebView?, _ code: String) -> String {
    var out = "", done = false
    web?.evaluateJavaScript(code) { v, _ in out = (v as? Bool).map { $0 ? "1" : "0" } ?? "\(v ?? "")"; done = true }
    let end = Date() + 3; while !done, Date() < end { wait(0.02) }
    return out
  }
  static func until(_ s: Double = 10, _ f: () -> Bool) -> Bool { let end = Date() + s; while Date() < end { if f() { return true }; wait(0.05) }; return false }
  static func main() {
    let app = NSApplication.shared; app.setActivationPolicy(.accessory)
    let a = CommandLine.arguments; guard a.count > 2, let port = Int(a[1]) else { print("usage: chatwindow <port> <key file>"); exit(2) }
    Phone.port = port
    let phone = Phone(), chat = Chat(phone)
    // The key isn't there yet: it waits for it.
    let real = a[2], later = NSTemporaryDirectory() + "yolasso-chatwindow-\(getpid()).key"; phone.keyFile = later
    chat.open()
    let w = NSApp.windows.first { $0.title == "Yo Lasso" }
    expect(w != nil && phone.served == 1, "a window, and the page server is asked for")
    w?.setFrameOrigin(NSPoint(x: -30000, y: 100))
    let web = { () -> WKWebView? in w?.contentView?.subviews.compactMap { $0 as? WKWebView }.first }
    wait(1); expect(web()?.url == nil, "no page before the key")
    try? FileManager.default.copyItem(atPath: real, toPath: later)
    expect(until { web()?.url?.absoluteString.contains(":\(port)/app/?") == true && web()?.isLoading == false }, "the page, once the key is there")
    expect(web()?.url?.query?.contains("mac=1") == true && abs((web()?.pageZoom ?? 0) - Chat.zoom) < 0.001, "with the Mac's touches, at the Mac's size")
    expect(Chat.here(URL(string: "http://127.0.0.1:\(port)/app/?k=x")) && !Chat.here(URL(string: "https://example.com/app/")) && !Chat.here(URL(string: "http://127.0.0.1:\(port)/talk")), "only the chat page stays in it")

    // The popover: the same page, under a button (the menu-bar icon's, here a window's).
    let page = web()
    let occ = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:"); if page?.responds(to: occ) == true { page?.perform(occ, with: nil) }      // far off the screen, but shown: the page is visible, as in the app
    let b = NSWindow(contentRect: .init(x: -30000, y: 300, width: 40, height: 40), styleMask: [.borderless], backing: .buffered, defer: false), button = NSButton(frame: .init(x: 0, y: 0, width: 40, height: 40))
    b.contentView = button; b.orderFrontRegardless()
    chat.pop(from: button)
    expect(until(2) { chat.isOpen && page?.superview != nil && page?.window !== w }, "the popover has the page")
    expect(w?.isVisible == false, "and the window went")
    expect(until(2) { js(page, "document.documentElement.classList.contains('popover')") == "1" }, "the page knows it's in the popover")
    chat.open()
    expect(until(2) { web() === page && w?.isVisible == true }, "back in the window, the same page")
    expect(until(2) { js(page, "document.documentElement.classList.contains('popover')") == "0" }, "and that it's in the window again")
    wait(1); w?.close(); b.close()
    expect(until(2) { !chat.isOpen } && phone.done == 0, "closed: the page stays a while")
    if chat.isOpen { print("  window \(w?.isVisible == true), popover still up") }
    // While it's closed the agent says more: opened again, the newest message is there and in view, within about a second.
    let chatFile = URL(fileURLWithPath: real).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent(".claude/projects/p/chat-t1.jsonl")
    let now = ISO8601DateFormatter().string(from: Date())
    let more = [#"{"type":"user","timestamp":"\#(now)","message":{"content":"/yolasso-converse Anything new?"}}"#, #"{"type":"assistant","timestamp":"\#(now)","message":{"id":"n1","content":[{"type":"text","text":"Newest while closed."}]}}"#, #"{"type":"system","subtype":"turn_duration","timestamp":"\#(now)"}"#].joined(separator: "\n") + "\n"
    if let h = try? FileHandle(forWritingTo: chatFile) { h.seekToEndOfFile(); h.write(Data(more.utf8)); try? h.close() }
    wait(3)
    let opened = Date(); chat.open()
    let shown = "(() => { const t = document.createTreeWalker(document.getElementById('feed') || document.body, NodeFilter.SHOW_TEXT); let n, e; while ((n = t.nextNode())) if (n.data.includes('Newest while closed')) e = n.parentElement; if (!e) return false; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; })()"
    expect(until(3) { js(page, shown) == "1" } && Date().timeIntervalSince(opened) < 1.5, "opened again: the newest message, in view, within about a second (\(String(format: "%.1f", Date().timeIntervalSince(opened))) s)")
    w?.close()
    b.orderOut(nil); w?.orderOut(nil)
    try? FileManager.default.removeItem(atPath: later)
    exit(failed ? 1 : 0)
  }
}
