import AppKit
import AVFoundation

// The menu-bar icon. All settings live here, not in the bar. Built fresh each time it opens.
@MainActor final class Menu: NSObject, NSMenuDelegate {
  private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength), talk: Talk, phone: Phone, setup: Setup

  init(_ talk: Talk, _ phone: Phone, _ setup: Setup) {
    self.talk = talk; self.phone = phone; self.setup = setup
    super.init()
    let icon = Bundle.main.url(forResource: "menubar", withExtension: "png").flatMap(NSImage.init(contentsOf:))
    icon?.size = NSSize(width: 18, height: 18); icon?.isTemplate = true
    item.button?.image = icon; item.button?.toolTip = "Yo Lasso"
    if icon == nil { item.button?.title = "Yo Lasso" }
    let m = NSMenu(); m.delegate = self; item.menu = m
  }

  func menuNeedsUpdate(_ m: NSMenu) {
    talk.agents.refresh(); if Settings.phone { phone.check() }   // for next time; the menu shows the list we have
    m.removeAllItems(); m.autoenablesItems = false
    for fix in missing() { m.addItem(fix) }
    let target = talk.agents.target
    m.addItem(sub("Talking to: \(target?.name ?? "nobody")\(target.map { $0.place.isEmpty ? "" : "   \($0.place)" } ?? "")", agents(target)))
    m.addItem(.separator())
    m.addItem(row("Conversation mode", on: Settings.speak) { [talk] in Settings.speak.toggle(); if !Settings.speak { talk.hush() } })
    m.addItem(sub("Voice: \(Settings.voice)", voices()))
    m.addItem(row("Show every step", on: !Settings.compact) { [talk] in Settings.compact.toggle(); talk.bar.ui("compact", ["on": Settings.compact]) })
    m.addItem(sub("Open on your phone", phoneItems()))
    m.addItem(.separator())
    if talk.isSpeaking { m.addItem(row("Stop speaking") { [talk] in talk.hush() }) }
    m.addItem(talk.isUp ? row("Close the bar") { [talk] in talk.close() } : row("Open the bar to type") { [talk] in talk.openToType() })
    m.addItem(row("Set up Yo Lasso…") { [setup] in setup.open() })
    m.addItem(row("Quit Yo Lasso") { NSApp.terminate(nil) })
  }

  static func privacy(_ pane: String) { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?\(pane)")!) }

  // What still has to be allowed, as things to click.
  private func missing() -> [NSMenuItem] {
    var out: [NSMenuItem] = []
    let settings = Menu.privacy
    if AVCaptureDevice.authorizationStatus(for: .audio) != .authorized {
      out.append(row("Allow the microphone…") {
        if AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined { AVCaptureDevice.requestAccess(for: .audio) { _ in } } else { settings("Privacy_Microphone") }
      })
    }
    if !AXIsProcessTrusted() {
      out.append(row("Allow the talk key (Accessibility)…") {
        AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary); settings("Privacy_Accessibility")
      })
    }
    return out.isEmpty ? [] : out + [.separator()]
  }

  private func agents(_ target: Agent?) -> [NSMenuItem] {
    var out: [NSMenuItem] = [], place: String?
    for a in talk.agents.list {
      let space = [a.machine ?? "", a.space ?? "no workspace"].filter { !$0.isEmpty }.joined(separator: " / ")
      if space != place { if place != nil { out.append(.separator()) }; place = space; out.append(label(space)) }
      let note = ["working": "   working…", "blocked": "   needs you"][a.status ?? ""] ?? ""
      let i = row(a.name + (a.app.map { "   \($0)" } ?? "") + note, on: a.terminal == target?.terminal) { [talk] in talk.agents.pick(a); talk.meet(a) }
      i.indentationLevel = 1; out.append(i)
    }
    return out.isEmpty ? [label("No agents found")] : out
  }

  private func voices() -> [NSMenuItem] {
    Voice.all.map { v in row("\(v.name)   \(v.about)", on: v.name == Settings.voice) { [talk] in Voice.pick(v.name); talk.sample() } }
      + [.separator(), row("Say “still working on it”", on: Settings.fill) { Settings.fill.toggle() }]
  }

  // The phone page and its QR code. The link holds a secret key.
  private func phoneItems() -> [NSMenuItem] {
    guard let link = phone.link, let qr = phone.picture() else { return [row("Set up your phone…") { [setup] in setup.open("phone") }] }
    let copy = { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(link, forType: .string); return }
    let picture = row("", copy); picture.image = qr
    return [picture, row("Copy the link", copy), .separator(),
            row("Keep this Mac awake while plugged in", on: Settings.awake) { [phone] in Settings.awake.toggle(); phone.keepAwake() },
            row("Reset the link (signs out every phone)") { [phone] in phone.reset() }, row("Turn off the phone page") { [phone] in phone.turnOff() }]
  }

  // ---- menu pieces ----
  private final class Action: NSObject { let run: () -> Void; init(_ r: @escaping () -> Void) { run = r }; @objc func go() { run() } }
  private func row(_ title: String, on: Bool = false, _ run: @escaping () -> Void) -> NSMenuItem {
    let a = Action(run), i = NSMenuItem(title: title, action: #selector(Action.go), keyEquivalent: "")
    i.target = a; i.representedObject = a; i.state = on ? .on : .off; return i      // representedObject keeps the action alive
  }
  private func label(_ title: String) -> NSMenuItem { let i = NSMenuItem(title: title, action: nil, keyEquivalent: ""); i.isEnabled = false; return i }
  private func sub(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: nil, keyEquivalent: ""), m = NSMenu()
    m.autoenablesItems = false; items.forEach(m.addItem); i.submenu = m; return i
  }
}
