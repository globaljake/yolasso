import AppKit
import WebKit

// The top of the window, to drag it by: the page covers everything and would keep the mouse to itself.
private final class Handle: NSView {
  override var mouseDownCanMoveWindow: Bool { true }
  override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
  override func mouseDown(with e: NSEvent) { window?.performDrag(with: e) }
}

// A window that is one page from Resources, dark and up to its edges. Setup and Settings are both this: they own the state, send
// all of it to the page, and hear what's clicked.
@MainActor enum Look {
  // `top`: how much of it you can drag the window by.
  static func window(_ title: String, _ size: NSSize, top: CGFloat, page name: String, _ heard: WKScriptMessageHandler) -> (NSWindow, WKWebView) {
    let w = NSWindow(contentRect: .init(origin: .zero, size: size), styleMask: [.titled, .closable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
    w.title = title; w.titleVisibility = .hidden; w.titlebarAppearsTransparent = true; w.isReleasedWhenClosed = false
    w.backgroundColor = NSColor(red: 0.059, green: 0.067, blue: 0.086, alpha: 1); w.appearance = NSAppearance(named: .darkAqua)
    let conf = WKWebViewConfiguration(); conf.userContentController.add(heard, name: "app"); conf.preferences.tabFocusesLinks = true      // Tab goes to every button
    let p = WKWebView(frame: .zero, configuration: conf); p.setValue(false, forKey: "drawsBackground")      // no white while it loads
    w.contentView = p; w.center()
    let handle = Handle(frame: NSRect(x: 0, y: p.isFlipped ? 0 : p.bounds.height - top, width: p.bounds.width, height: top))
    handle.autoresizingMask = [.width, p.isFlipped ? .maxYMargin : .minYMargin]; p.addSubview(handle)
    if let u = Bundle.main.url(forResource: name, withExtension: "html") { p.loadFileURL(u, allowingReadAccessTo: u.deletingLastPathComponent()) }
    return (w, p)
  }
  static func forget(_ p: WKWebView?) { p?.configuration.userContentController.removeScriptMessageHandler(forName: "app") }      // it would keep its owner alive
}
