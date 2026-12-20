import AppKit

// The menu-bar icon: what you need all the time. The rest is in Settings. Built fresh each time it opens.
@MainActor final class Menu: NSObject, NSMenuDelegate {
  private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength), talk: Talk, phone: Phone, setup: Setup, settings: SettingsWindow

  init(_ talk: Talk, _ phone: Phone, _ setup: Setup, _ settings: SettingsWindow) {
    self.talk = talk; self.phone = phone; self.setup = setup; self.settings = settings
    super.init()
    let icon = Bundle.main.url(forResource: "menubar", withExtension: "png").flatMap(NSImage.init(contentsOf:))
    icon?.size = NSSize(width: 18, height: 18); icon?.isTemplate = true
    item.button?.image = icon; item.button?.toolTip = "Yo Lasso"
    if icon == nil { item.button?.title = "Yo Lasso" }
    let m = NSMenu(); m.delegate = self; item.menu = m
    talk.agentsMenu = { [weak self] in self?.agentsMenu() }
  }

  func menuNeedsUpdate(_ m: NSMenu) {
    talk.agents.refresh(); if Settings.phone { phone.check() }   // for next time; the menu shows what we have
    m.removeAllItems(); m.autoenablesItems = false
    for fix in missing() { m.addItem(fix) }
    let target = talk.agents.target
    m.addItem(sub("Talking to: \(target?.name ?? "nobody")\(target.map { $0.place.isEmpty ? "" : "   \($0.place)" } ?? "")", agents(target)))
    m.addItem(sub("Open on your phone", phoneItems()))
    m.addItem(.separator())
    if talk.isSpeaking { m.addItem(row("Stop speaking") { [talk] in talk.hush() }) }
    m.addItem(talk.isUp ? row("Close convo") { [talk] in talk.close() } : row("Open convo") { [talk] in talk.openToType() })
    m.addItem(.separator())
    m.addItem(row("Settings…", key: ",") { [settings] in settings.open() })
    m.addItem(row("Quit Yo Lasso", key: "q") { NSApp.terminate(nil) })
  }

  // The shortcuts in the app's own windows. The bar at the top of the screen only shows this while setup is open.
  func keys() -> NSMenu {
    let m = NSMenu(), close = NSMenuItem(title: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    m.addItem(sub("Yo Lasso", [row("Settings…", key: ",") { [settings] in settings.open() }, close, .separator(), row("Quit Yo Lasso", key: "q") { NSApp.terminate(nil) }]))
    // For the box you type in.
    m.addItem(sub("Edit", [("Undo", Selector(("undo:")), "z"), ("Cut", #selector(NSText.cut(_:)), "x"), ("Copy", #selector(NSText.copy(_:)), "c"), ("Paste", #selector(NSText.paste(_:)), "v"), ("Select All", #selector(NSText.selectAll(_:)), "a")].map { NSMenuItem(title: $0, action: $1, keyEquivalent: $2) }))
    return m
  }

  // What's in the way of talking, as things to click.
  private func missing() -> [NSMenuItem] {
    var out: [NSMenuItem] = []
    if !Permission.mic.ok { out.append(row("Allow the microphone…") { Permission.mic.ask() }) }
    if !Permission.keys.ok { out.append(row("Allow the talk key (Accessibility)…") { Permission.keys.ask() }) }
    if !Settings.ready { out.append(row("Finish setting up…") { [setup] in setup.open() }) }
    return out.isEmpty ? [] : out + [.separator()]
  }

  // The same list on its own, for the name in the bar.
  private func agentsMenu() -> NSMenu {
    let m = NSMenu(); m.autoenablesItems = false; agents(talk.agents.target).forEach(m.addItem)
    talk.agents.refresh(); return m      // the menu shows the list we have; this is to know who's still there when you pick
  }
  private func agents(_ target: Agent?) -> [NSMenuItem] {
    var out: [NSMenuItem] = [], place: String?
    for a in talk.agents.list {
      let space = [a.machine ?? "", a.space ?? "no workspace"].filter { !$0.isEmpty }.joined(separator: " / ")
      if space != place { if place != nil { out.append(.separator()) }; place = space; out.append(label(space)) }
      let note = ["working": "   working…", "blocked": "   needs you"][a.status ?? ""] ?? ""
      let name = a.name.count > 40 ? a.name.prefix(39) + "…" : a.name
      let i = row(name + (a.app.map { "   \($0)" } ?? "") + note, on: a.terminal == target?.terminal) { [talk] in talk.choose(a) }
      i.indentationLevel = 1; out.append(i)
    }
    return out.isEmpty ? [label("No agents found")] : out
  }

  // The phone page's QR code. The link holds a secret key.
  private func phoneItems() -> [NSMenuItem] {
    let more = [.separator(), row("Phone settings…") { [settings] in settings.open(.phone) }]
    guard Settings.phone, let link = phone.link, let qr = Phone.picture(link) else {
      return [Settings.phone && phone.state == .working ? label("Connecting…") : row("Set up your phone…") { [settings] in settings.setUpPhone() }] + more
    }
    let picture = row("") { [settings] in settings.copyLink() }; picture.image = qr; picture.setAccessibilityLabel("QR code for your phone. Copies the link")
    return [picture, row("Copy the link") { [settings] in settings.copyLink() }] + more
  }

  // ---- menu pieces ----
  private final class Action: NSObject { let run: () -> Void; init(_ r: @escaping () -> Void) { run = r }; @objc func go() { run() } }
  private func row(_ title: String, on: Bool = false, key: String = "", _ run: @escaping () -> Void) -> NSMenuItem {
    let a = Action(run), i = NSMenuItem(title: title, action: #selector(Action.go), keyEquivalent: key)
    i.target = a; i.representedObject = a; i.state = on ? .on : .off; return i      // representedObject keeps the action alive
  }
  private func label(_ title: String) -> NSMenuItem { let i = NSMenuItem(title: title, action: nil, keyEquivalent: ""); i.isEnabled = false; return i }
  private func sub(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: nil, keyEquivalent: ""), m = NSMenu()
    m.autoenablesItems = false; items.forEach(m.addItem); i.submenu = m; return i
  }
}
