// Checks the lasso menu (Menu.swift) with made-up agents and phone: no icon in the menu bar, and a link that leads nowhere.
//   swiftc -swift-version 5 -parse-as-library checks/lassomenu.swift Sources/YoLasso/Menu.swift -o .build/check && .build/check
import AppKit

final class NSStatusItem { static let variableLength = CGFloat(-1); var button: NSButton?, menu: NSMenu? }
final class NSStatusBar { static let system = NSStatusBar(), one = NSStatusItem(); func statusItem(withLength _: CGFloat) -> NSStatusItem { Self.one } }
var did: [String] = []
enum Settings { static var phone = false, ready = true }
enum Permission { case mic, keys; static var missing: [Permission] = []; var ok: Bool { !Self.missing.contains(self) }; func ask() { did.append("ask") } }
struct Agent { var terminal = "t1", name = "calendar", place = "work"; var app: String?, machine: String?, space: String?, status: String? }
@MainActor final class Agents { let list = [Agent()]; var target: Agent? { list[0] }; func refresh() {} }
@MainActor final class Talk { let agents = Agents(); var isSpeaking = false, isUp = false, agentsMenu: () -> NSMenu? = { nil }; func hush() {}; func close() {}; func openToType() {}; func choose(_ a: Agent) { did.append(a.name) } }
@MainActor final class Phone { enum State: Equatable { case off, working, on(String) }; var state = State.off; var link: String? { if case .on(let l) = state { l } else { nil } }; func check() { did.append("check") }; static func picture(_: String) -> NSImage? { NSImage(size: .init(width: 220, height: 220)) } }
@MainActor final class Setup { func open() { did.append("setup") } }
@MainActor final class SettingsWindow { enum Page: String { case phone }; func open(_ p: Page? = nil) { did.append("settings \(p?.rawValue ?? "")") }; func copyLink() { did.append("copy") }; func setUpPhone() { did.append("set up phone") } }

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ got: [String], _ want: [String]) { if got != want { failed = true; print("✗ \(got)\n  not \(want)") } }
  static func main() {
    let talk = Talk(), phone = Phone(), menu = Menu(talk, phone, Setup(), SettingsWindow()), m = NSStatusBar.one.menu!
    func names(_ m: NSMenu) -> [String] { m.items.map { $0.isSeparatorItem ? "-" : $0.image != nil ? "QR" : $0.title } }
    func click(_ i: NSMenuItem) -> String { did = []; _ = i.target?.perform(i.action, with: nil); return did.joined() }
    func phoneMenu() -> NSMenu { menu.menuNeedsUpdate(m); return m.items.first { $0.title == "Open on your phone" }!.submenu! }
    let end = ["-", "Settings…", "Quit Yo Lasso"], top = ["Talking to: calendar   work", "Open on your phone", "-"]
    menu.menuNeedsUpdate(m); expect(names(m), top + ["Open convo"] + end)
    talk.isSpeaking = true; talk.isUp = true; menu.menuNeedsUpdate(m); expect(names(m), top + ["Stop speaking", "Close convo"] + end)
    Permission.missing = [.mic, .keys]; Settings.ready = false; menu.menuNeedsUpdate(m); expect(names(m), ["Allow the microphone…", "Allow the talk key (Accessibility)…", "Finish setting up…", "-"] + top + ["Stop speaking", "Close convo"] + end)
    expect(menu.keys().items.flatMap { $0.submenu!.items.map(\.keyEquivalent) }.filter { !$0.isEmpty }, [",", "w", "q", "z", "x", "c", "v", "a"])
    // The phone: not on yet, on its way, on, and turned off a moment ago.
    var p = phoneMenu(); expect(names(p), ["Set up your phone…", "-", "Phone settings…"]); expect(p.items.filter { !$0.isSeparatorItem }.map(click), ["set up phone", "settings phone"])
    Settings.phone = true; phone.state = .working; p = phoneMenu(); expect(names(p), ["Connecting…", "-", "Phone settings…"])
    phone.state = .on("https://example.invalid/not-a-real-link"); p = phoneMenu(); expect(names(p), ["QR", "Copy the link", "-", "Phone settings…"]); expect(p.items.filter { !$0.isSeparatorItem }.map(click), ["copy", "copy", "settings phone"])
    Settings.phone = false; expect(names(phoneMenu()), ["Set up your phone…", "-", "Phone settings…"])
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
