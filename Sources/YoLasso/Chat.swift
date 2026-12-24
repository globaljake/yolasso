import AppKit
import WebKit

// The chat on this Mac: the phone app's own conversation (helpers/app, the built files of the iPhone app's page), with the
// Mac's touches (helpers/mac-chat.js and .css), from this Mac's page server (helpers/server.mjs /app/?mac=1). Everything
// the phone has, the Mac has: the status bar, questions to answer, reactions, commands, times, banners from other agents.
// Two ways to see it, one page: a popover under the menu-bar icon, and a window of its own. The page moves between them.
@MainActor final class Chat: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate, NSPopoverDelegate {
  private let phone: Phone
  private var web: WKWebView?, window: NSWindow?, popover: NSPopover?
  private var loaded = false, tries = 0, idle: DispatchWorkItem?
  static let zoom = 0.88      // the phone's sizes are for a finger; a pointer wants them smaller
  init(_ phone: Phone) { self.phone = phone }

  var isOpen: Bool { window?.isVisible == true || popover?.isShown == true }

  // ---- the two ways to see it ----

  // Under the menu-bar icon, compact. Click anywhere else and it goes.
  func pop(from button: NSView) {
    if popover?.isShown == true { return popover!.performClose(nil) }
    let page = ready(); window?.orderOut(nil)
    let p = popover ?? NSPopover(); popover = p
    p.behavior = .transient; p.animates = true; p.delegate = self; p.appearance = NSAppearance(named: .darkAqua)
    let vc = p.contentViewController ?? NSViewController(); vc.view = page; p.contentViewController = vc
    p.contentSize = NSSize(width: 380, height: 600)
    NSApp.activate(ignoringOtherApps: true)
    p.show(relativeTo: button.bounds, of: button, preferredEdge: .minY); placed(true)
    p.contentViewController?.view.window?.makeKey()
    stay()
  }
  // A window of its own, as big as you like. Where you left it.
  func open() {
    popover?.close()
    let page = ready()
    if window == nil {
      let w = NSWindow(contentRect: .init(x: 0, y: 0, width: 420, height: 720), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
      w.title = "Yo Lasso"; w.titleVisibility = .hidden; w.titlebarAppearsTransparent = true; w.isReleasedWhenClosed = false
      w.backgroundColor = NSColor(red: 0.059, green: 0.067, blue: 0.086, alpha: 1); w.appearance = NSAppearance(named: .darkAqua)
      w.minSize = NSSize(width: 340, height: 460); w.delegate = self
      w.contentView = NSView(); w.center(); w.setFrameAutosaveName("Yo Lasso chat")
      window = w
    }
    guard let w = window, let box = w.contentView else { return }
    if page.superview !== box { page.removeFromSuperview(); page.frame = box.bounds; page.autoresizingMask = [.width, .height]; box.addSubview(page); handle(on: box) }
    w.deminiaturize(nil); NSApp.activate(ignoringOtherApps: true); w.makeKeyAndOrderFront(nil)
    placed(false); stay()
  }
  // The top of the window, to drag it by: the page would keep the mouse to itself. Over the title bar only, above the header.
  private func handle(on box: NSView) {
    box.subviews.filter { $0 is Handle }.forEach { $0.removeFromSuperview() }
    let h = Handle(frame: NSRect(x: 0, y: box.isFlipped ? 0 : box.bounds.height - 28, width: box.bounds.width, height: 28))
    h.autoresizingMask = [.width, box.isFlipped ? .maxYMargin : .minYMargin]; box.addSubview(h)
  }
  func windowWillClose(_: Notification) { later() }
  func popoverDidClose(_: Notification) { if window?.isVisible != true { later() } }

  // Closed: the page stays a while, so it's back at once (with where you were). Then it goes, and the page server with it if
  // only the chat wanted it.
  private func stay() { idle?.cancel(); idle = nil }
  private func later() {
    let w = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.drop() } }
    idle?.cancel(); idle = w; DispatchQueue.main.asyncAfter(deadline: .now() + 300, execute: w)
  }
  private func drop() {
    guard !isOpen else { return }
    web?.configuration.userContentController.removeScriptMessageHandler(forName: "mac"); web?.removeFromSuperview(); web = nil; loaded = false
    popover?.contentViewController = nil; popover = nil
    phone.doneHere()
  }

  // ---- the page ----

  private func ready() -> WKWebView {
    if let web { return web }
    let conf = WKWebViewConfiguration()
    conf.userContentController.add(self, name: "mac")
    conf.mediaTypesRequiringUserActionForPlayback = []      // replies read out loud when talk back is on, as on the phone
    let p = WKWebView(frame: NSRect(x: 0, y: 0, width: 380, height: 600), configuration: conf)
    p.setValue(false, forKey: "drawsBackground"); p.pageZoom = Self.zoom
    p.navigationDelegate = self; p.uiDelegate = self
    web = p; phone.serveHere(); tries = 0; load()
    return p
  }
  static func address(_ key: String) -> URL? { URL(string: "http://127.0.0.1:\(Phone.port)/app/?mac=1&k=\(key)") }
  // The page server may be starting: its key and its answer can take a moment.
  private func load() {
    guard let web, !loaded else { return }
    let key = (try? String(contentsOfFile: phone.keyFile, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !key.isEmpty, let url = Self.address(key) else { return again() }
    web.load(URLRequest(url: url))
  }
  private func again() {
    tries += 1; guard tries < 120 else { return log("chat: the page server didn't answer") }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in MainActor.assumeIsolated { self?.load() } }
  }
  func webView(_: WKWebView, didFinish _: WKNavigation!) { loaded = true; placed(window?.isVisible != true && popover?.isShown == true) }
  // In the popover there are no window buttons to make room for (helpers/mac-chat.css).
  private func placed(_ inPopover: Bool) { web?.evaluateJavaScript("document.documentElement.classList.toggle('popover', \(inPopover))") }
  func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError _: Error) { loaded = false; again() }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { loaded = false; tries = 0; load() }

  // Only this page stays in here. Any other link opens in your browser; so does a file the page opens in a new tab.
  static func here(_ url: URL?) -> Bool {
    guard let url, let c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }      // its path as written: URL's drops the last /
    return c.scheme == "http" && c.host == "127.0.0.1" && c.port == Phone.port && c.path.hasPrefix("/app/")
  }
  func webView(_: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
    let url = a.request.url
    if Self.here(url) || url?.scheme == "about" || url?.scheme == "blob" || url?.scheme == "data" { return decisionHandler(.allow) }
    decisionHandler(.cancel); if let url, ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
  }
  func webView(_: WKWebView, createWebViewWith _: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures _: WKWindowFeatures) -> WKWebView? {
    if let url = a.request.url, ["http", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
    return nil
  }
  // The + by the box: photos and files from this Mac.
  func webView(_: WKWebView, runOpenPanelWith o: WKOpenPanelParameters, initiatedByFrame _: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
    let p = NSOpenPanel(); p.allowsMultipleSelection = o.allowsMultipleSelection; p.canChooseDirectories = false
    p.begin { completionHandler($0 == .OK ? p.urls : nil) }
  }

  // The page asks for the Character Viewer: the tapback bar's +. What you pick is typed into the page (mac-chat.js).
  func userContentController(_: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let b = m.body as? [String: Any] else { return }
    if b["palette"] != nil { NSApp.orderFrontCharacterPalette(nil) }
  }
}

// The top of the chat window, to drag it by.
private final class Handle: NSView {
  override var mouseDownCanMoveWindow: Bool { true }
  override func acceptsFirstMouse(for _: NSEvent?) -> Bool { true }
  override func mouseDown(with e: NSEvent) { if e.clickCount == 2 { window?.zoom(nil) } else { window?.performDrag(with: e) } }
}

// The chat's page keeps current the way the iPhone app's does: helpers/web-bundle.mjs fetches a newer signed bundle from
// yolasso.app/phone into Application Support/Yo Lasso/web, checks its signature and every file, and the page server serves it
// from the next page load. At start (after a minute) and every 3 hours; nothing is asked or shown.
@MainActor enum ChatPage {
  static let every: TimeInterval = 3 * 3600
  private static var timer: Timer?, running: Run?
  static func start() {
    DispatchQueue.main.asyncAfter(deadline: .now() + 60) { MainActor.assumeIsolated { check() } }
    timer = Timer.scheduledTimer(withTimeInterval: every, repeats: true) { _ in MainActor.assumeIsolated { check() } }
  }
  static func check() {
    guard running == nil else { return }
    running = Run(Paths.node, [Paths.helper("web-bundle.mjs")], line: { log("chat page: \($0)") }) { _ in running = nil }
  }
}
