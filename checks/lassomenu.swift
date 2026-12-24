// Checks the lasso menu (Menu.swift) with made-up agents, phone and computers: no icon in the menu bar, and links that lead nowhere.
//   swiftc -swift-version 5 -parse-as-library checks/lassomenu.swift Sources/YoLasso/{Menu,Computers}.swift -o .build/check-lassomenu && .build/check-lassomenu
import AppKit

final class NSStatusItem { static let variableLength = CGFloat(-1); var button: NSButton? = { let w = NSWindow(), b = NSButton(); w.contentView = b; return b }(), menu: NSMenu? }
final class NSStatusBar { static let system = NSStatusBar(), one = NSStatusItem(); func statusItem(withLength _: CGFloat) -> NSStatusItem { Self.one }; func removeStatusItem(_ i: NSStatusItem) { i.menu = nil } }
var did: [String] = []
enum Settings { static var phone = false, ready = true, talkBack = true }
enum Permission { case mic, keys; static var missing: [Permission] = []; var ok: Bool { !Self.missing.contains(self) }; func ask() { did.append("ask") } }
struct Agent { var terminal = "t1", name = "calendar", place = "work"; var app: String?, machine: String?, space: String?, status: String? }
@MainActor final class Agents { let list = [Agent()]; var target: Agent? { list[0] }; func refresh() {} }
@MainActor final class Talk { let agents = Agents(); var isSpeaking = false, isUp = false, agentsMenu: () -> NSMenu? = { nil }; func hush() {}; func attach(_ urls: [URL]) { did.append("attach " + urls.map(\.lastPathComponent).joined(separator: " ")) }; func talkBack(_ on: Bool) { Settings.talkBack = on; did.append("talk back \(on)") }; func close() {}; func openToType() {}; func choose(_ a: Agent) { did.append(a.name) } }
@MainActor final class Phone { enum State: Equatable { case off, working, on(String) }; var state = State.off; var link: String? { if case .on(let l) = state { l } else { nil } }; func check() { did.append("check") }; static func picture(_: String) -> NSImage? { NSImage(size: .init(width: 220, height: 220)) } }
@MainActor final class Setup { func open() { did.append("setup") } }
@MainActor final class SettingsWindow { enum Page: String { case phone, about }; var pc = "mac"; func open(_ p: Page? = nil) { did.append("settings \(p?.rawValue ?? "") \(pc)") }; func copyLink() { did.append("copy") }; func copyLink(of id: String) { did.append("copy \(id)") }; func setUpPhone() { did.append("set up phone") } }
@MainActor final class Update { struct New { var version: String }; var new: New? }
@MainActor final class Chat { func pop(from _: NSView) { did.append("chat") }; func open() { did.append("chat window") } }
func log(_: String) {}
// What's dragged: here only whether there are files (Bar.swift reads them).
enum Drop { static let types: [NSPasteboard.PasteboardType] = [.fileURL]; static func has(_ s: NSDraggingInfo) -> Bool { (s as? Dragged)?.urls.isEmpty == false }; static func files(_ s: NSDraggingInfo, got: ([URL]) -> Void) { got((s as! Dragged).urls) } }
final class Dragged: NSObject, NSDraggingInfo {
  let urls: [URL]; init(_ u: [URL]) { urls = u }
  var draggingPasteboard: NSPasteboard { .general }; var draggingDestinationWindow: NSWindow? { nil }; var draggingSourceOperationMask: NSDragOperation { .copy }; var draggingLocation: NSPoint { .zero }; var draggedImageLocation: NSPoint { .zero }; var draggedImage: NSImage? { nil }
  var draggingSource: Any? { nil }; var draggingSequenceNumber: Int { 1 }; func slideDraggedImage(to _: NSPoint) {}; var draggingFormation: NSDraggingFormation { get { .default } set {} }; var animatesToDestination: Bool { get { false } set {} }
  var numberOfValidItemsForDrop: Int { get { 1 } set {} }; func enumerateDraggingItems(options _: NSDraggingItemEnumerationOptions = [], for _: NSView?, classes _: [AnyClass], searchOptions _: [NSPasteboard.ReadingOptionKey: Any] = [:], using _: (NSDraggingItem, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
  var springLoadingHighlight: NSSpringLoadingHighlight { .none }; func resetSpringLoading() {}
}
enum Paths { static let node = "", data = NSTemporaryDirectory() + "yolasso-menu-\(getpid())"; static func helper(_ p: String) -> String { p } }
// What's run is only written down, and answered by the check.
@MainActor final class Run {
  static var made: [Run] = []; let args: [String], line: (String) -> Void, ended: (Int32) -> Void
  init(_ path: String, _ args: [String], errors: Bool = false, input: Bool = false, line: ((String) -> Void)? = nil, ended: @escaping (Int32) -> Void = { _ in }) { self.args = Array(args.dropFirst()); self.line = line ?? { _ in }; self.ended = ended; Run.made.append(self) }
  static func of(_ a: String...) -> Run? { made.last { $0.args == a } }
  func say(_ s: String) { line(s) }; func end(_ c: Int32 = 0) { ended(c) }
}

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ got: [String], _ want: [String]) { if got != want { failed = true; print("✗ \(got)\n  not \(want)") } }
  static func main() {
    try? FileManager.default.createDirectory(atPath: Paths.data, withIntermediateDirectories: true); defer { try? FileManager.default.removeItem(atPath: Paths.data) }
    setvbuf(stdout, nil, _IOLBF, 0); let talk = Talk(), phone = Phone(), computers = Computers(), update = Update(), menu = Menu(talk, phone, Setup(), SettingsWindow(), computers, update, Chat()); var m = NSStatusBar.one.menu!
    func names(_ m: NSMenu) -> [String] { m.items.map { $0.isSeparatorItem ? "-" : $0.image != nil ? "QR" : $0.title } }
    func click(_ i: NSMenuItem) -> String { did = []; _ = i.target?.perform(i.action, with: nil); return did.joined() }
    func phoneMenu() -> NSMenu { menu.menuNeedsUpdate(m); return m.items.first { $0.title == "Open on your phone" }!.submenu! }
    let end = ["Chat", "Chat in a Window", "-", "Settings…", "Quit Yo Lasso"], top = ["Talking to: calendar   work", "Open on your phone", "Talk back", "-"]
    menu.menuNeedsUpdate(m); expect(names(m), top + ["Open convo"] + end)
    // The chat: in a window at once; under the icon once the menu has gone.
    expect([click(m.items.first { $0.title == "Chat in a Window" }!)], ["chat window"]); _ = click(m.items.first { $0.title == "Chat" }!); RunLoop.main.run(until: Date() + 0.1); expect(did, ["chat"])
    // A new version is said on top. And a new icon, when the app is opened again, has the menu too.
    update.new = .init(version: "0.7"); menu.again(); m = NSStatusBar.one.menu!; menu.menuNeedsUpdate(m); expect(names(m), ["Update ready: Yo Lasso 0.7…", "-"] + top + ["Open convo"] + end); expect([click(m.items[0])], ["settings about mac"]); update.new = nil
    // Talk back: a checkmark that shows Settings now (as changed in the Settings window too), and turns it off and on through the conversation.
    let back = { menu.menuNeedsUpdate(m); return m.items.first { $0.title == "Talk back" }! }
    expect([back().state == .on ? "on" : "off"], ["on"]); expect([click(back())], ["talk back false"]); expect([Settings.talkBack ? "on" : "off", back().state == .on ? "on" : "off"], ["off", "off"])
    Settings.talkBack = true; expect([back().state == .on ? "on" : "off"], ["on"]); Settings.talkBack = false; expect([click(back())], ["talk back true"]); expect([back().state == .on ? "on" : "off"], ["on"])
    talk.isSpeaking = true; talk.isUp = true; menu.menuNeedsUpdate(m); expect(names(m), top + ["Stop speaking", "Close convo"] + end)
    Permission.missing = [.mic, .keys]; Settings.ready = false; menu.menuNeedsUpdate(m); expect(names(m), ["Allow the microphone…", "Allow the talk key (Accessibility)…", "Finish setting up…", "-"] + top + ["Stop speaking", "Close convo"] + end)
    expect(menu.keys().items.flatMap { $0.submenu!.items.map(\.keyEquivalent) }.filter { !$0.isEmpty }, [",", "w", "q", "z", "x", "c", "v", "a"])
    // The phone: not on yet, on its way, on, and turned off a moment ago.
    var p = phoneMenu(); expect(names(p), ["Set up your phone…", "-", "Phone settings…"]); expect(p.items.filter { !$0.isSeparatorItem }.map(click), ["set up phone", "settings phone mac"])
    Settings.phone = true; phone.state = .working; p = phoneMenu(); expect(names(p), ["Connecting…", "-", "Phone settings…"])
    phone.state = .on("https://example.invalid/not-a-real-link"); p = phoneMenu(); expect(names(p), ["QR", "Copy the link", "-", "Phone settings…"]); expect(p.items.filter { !$0.isSeparatorItem }.map(click), ["copy", "copy", "settings phone mac"])
    Settings.phone = false; expect(names(phoneMenu()), ["Set up your phone…", "-", "Phone settings…"])
    // Other computers: only the ones with Yo Lasso, each with its own code, asked for only when it's opened. Looking doesn't hold the menu up.
    Settings.phone = true; expect(Run.made.map { $0.args.joined(separator: " ") }, ["list"]); _ = phoneMenu(); expect(Run.made.map { $0.args.joined(separator: " ") }, ["list"])      // when it opens, once at a time
    let list = Run.of("list")!; for (id, name, state) in [("mac", "This Mac", "here"), ("h1", "home server", "on\",\"address\":\"https://home.tail1.ts.net"), ("w1", "workshop", "none"), ("s1", "studio", "off"), ("b1", "box", "busy")] { list.say(#"{"ev":"computer","id":"\#(id)","name":"\#(name)","state":"\#(state)"}"#) }
    list.say(#"{"ev":"end","missing":[]}"#); list.end()
    p = phoneMenu(); expect(names(p), ["This Mac", "home server", "studio", "-", "Phone settings…"]); expect(Run.made.filter { $0.args.first == "link" }.map { $0.args.joined(separator: " ") }, [])
    expect(names(p.items[0].submenu!), ["QR", "Copy the link"]); expect(p.items[0].submenu!.items.map(click), ["copy", "copy"])
    func open(_ i: NSMenuItem) -> NSMenu { let s = i.submenu!; s.delegate?.menuNeedsUpdate?(s); return s }
    var home = open(p.items[1]); expect(names(home), ["Getting its code…", "Copy the link", "-", "Phone settings…"]); expect(Run.made.filter { $0.args.first == "link" }.map { $0.args.joined(separator: " ") }, ["link h1"])
    Run.of("link", "h1")!.say(#"{"ev":"link","link":"https://home.tail1.ts.net/?k=not-a-real-key"}"#); Run.of("link", "h1")!.end()
    expect(names(home), ["QR", "Copy the link", "-", "Phone settings…"]); expect(home.items.filter { !$0.isSeparatorItem }.map(click), ["copy h1", "copy h1", "settings phone h1"])
    home = open(p.items[1]); expect(names(home), ["QR", "Copy the link", "-", "Phone settings…"]); expect(Run.made.filter { $0.args.first == "link" }.count == 1 ? [] : ["asked again"], [])
    expect(names(open(p.items[2])), ["Its phone companion is off", "-", "Phone settings…"])
    // One that's away is greyed. One whose link can't be had says so.
    Run.made = []; computers.look(again: true); let l2 = Run.of("list")!
    for (id, name, state) in [("h1", "home server", "gone"), ("s1", "studio", "on")] { l2.say(#"{"ev":"computer","id":"\#(id)","name":"\#(name)","state":"\#(state)"}"#) }; l2.say(#"{"ev":"end","missing":[]}"#); l2.end()
    p = phoneMenu(); expect(names(p), ["This Mac", "home server", "studio", "-", "Phone settings…"]); expect([p.items[1].isEnabled ? "enabled" : "grey", p.items[1].submenu == nil ? "none" : "sub"], ["grey", "none"])
    if #available(macOS 14.4, *) { expect([p.items[1].subtitle ?? ""], ["Can’t reach it"]) }
    let studio = open(p.items[2]); Run.of("link", "s1")!.end(1); expect(names(studio), ["Can’t reach it right now", "-", "Phone settings…"])
    // Files dropped on the icon: its window takes them and hands them to the conversation. Anything else isn't taken.
    let w = NSStatusBar.one.button!.window!, files = Dragged([URL(fileURLWithPath: "/Users/me/a.png"), URL(fileURLWithPath: "/Users/me/b.pdf")])
    func send(_ name: String, _ d: Dragged) -> UInt { let sel = NSSelectorFromString(name); return unsafeBitCast(w.method(for: sel), to: (@convention(c) (AnyObject, Selector, AnyObject) -> UInt).self)(w, sel, d) }      // as AppKit does
    expect([w.delegate === menu ? "ours" : "not"], ["ours"])
    did = []; expect([send("draggingEntered:", files) == NSDragOperation.copy.rawValue ? "copy" : "no", send("performDragOperation:", files) & 0xff != 0 ? "taken" : "no"] + did, ["copy", "taken", "attach a.png b.pdf"])
    did = []; expect([send("draggingEntered:", Dragged([])) == NSDragOperation.copy.rawValue ? "copy" : "no", send("performDragOperation:", Dragged([])) & 0xff != 0 ? "taken" : "no"] + did, ["no", "no"])
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
