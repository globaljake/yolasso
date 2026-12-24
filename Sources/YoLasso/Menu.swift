import AppKit

// The menu-bar icon: what you need all the time. The rest is in Settings. Built fresh each time it opens.
@MainActor final class Menu: NSObject, NSMenuDelegate, NSWindowDelegate {
  private var item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
  private let talk: Talk, phone: Phone, setup: Setup, settings: SettingsWindow, computers: Computers, update: Update, chat: Chat

  init(_ talk: Talk, _ phone: Phone, _ setup: Setup, _ settings: SettingsWindow, _ computers: Computers, _ update: Update, _ chat: Chat) {
    self.talk = talk; self.phone = phone; self.setup = setup; self.settings = settings; self.computers = computers; self.update = update; self.chat = chat
    super.init(); dress()
    talk.agentsMenu = { [weak self] in self?.agentsMenu() }
  }
  // The icon again, new: the app was opened while it was already running, so maybe it can't be seen.
  func again() { NSStatusBar.system.removeStatusItem(item); item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength); dress() }
  private func dress() {
    let icon = Bundle.main.url(forResource: "menubar", withExtension: "png").flatMap(NSImage.init(contentsOf:))
    icon?.size = NSSize(width: 18, height: 18); icon?.isTemplate = true
    item.button?.image = icon; item.button?.toolTip = "Yo Lasso"
    if icon == nil { item.button?.title = "Yo Lasso" }
    let m = NSMenu(); m.delegate = self; item.menu = m
    item.button?.window?.registerForDraggedTypes(Drop.types); item.button?.window?.delegate = self      // its window hands drops to us
  }

  // Files dropped on the icon go with what you say next, as on the bar, which shows them. The icon lights up while they're over it.
  @objc func draggingEntered(_ s: NSDraggingInfo) -> NSDragOperation { let ok = Drop.has(s); item.button?.highlight(ok); return ok ? .copy : [] }
  @objc func draggingUpdated(_ s: NSDraggingInfo) -> NSDragOperation { Drop.has(s) ? .copy : [] }
  @objc func draggingExited(_: NSDraggingInfo?) { item.button?.highlight(false) }
  @objc func performDragOperation(_ s: NSDraggingInfo) -> Bool {
    item.button?.highlight(false); guard Drop.has(s) else { return false }
    Drop.files(s) { [talk] in talk.attach($0) }; return true
  }

  func menuNeedsUpdate(_ m: NSMenu) {
    talk.agents.refresh(); if Settings.phone { phone.check() }; computers.look()   // for next time; the menu shows what we have
    m.removeAllItems(); m.autoenablesItems = false
    for fix in missing() { m.addItem(fix) }
    if let n = update.new { m.addItem(row("Update ready: Yo Lasso \(n.version)…") { [settings] in settings.open(.about) }); m.addItem(.separator()) }
    let target = talk.agents.target
    m.addItem(sub("Talking to: \(target?.name ?? "nobody")\(target.map { $0.place.isEmpty ? "" : "   \($0.place)" } ?? "")", agents(target)))
    m.addItem(sub("Open on your phone", phoneItems()))
    m.addItem(row("Talk back", on: Settings.talkBack) { [talk] in talk.talkBack(!Settings.talkBack) })      // the same switch as in Settings > Talking
    m.addItem(.separator())
    if talk.isSpeaking { m.addItem(row("Stop speaking") { [talk] in talk.hush() }) }
    m.addItem(talk.isUp ? row("Close convo") { [talk] in talk.close() } : row("Open convo") { [talk] in talk.openToType() })
    // The whole conversation, as on the phone (Chat.swift): under this icon, or in a window of its own.
    m.addItem(row("Chat") { [weak self] in RunLoop.main.perform { MainActor.assumeIsolated { if let self, let b = self.item.button { self.chat.pop(from: b) } } } })      // once the menu has gone
    m.addItem(row("Chat in a Window") { [chat] in chat.open() })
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

  // The phone companion app's QR code. The link holds a secret key. With your other computers set up too, each one has its own.
  private func phoneItems() -> [NSMenuItem] {
    let more = [.separator(), row("Phone settings…") { [settings] in settings.open(.phone) }], others = computers.others.filter(\.setUp)
    if others.isEmpty { return macItems() + more }
    return [sub("This Mac", macItems())] + others.map { c in
      if c.state == .gone { let i = label(c.name); away(i); return i }
      // Its code is only asked for when you open it.
      let i = NSMenuItem(title: c.name, action: nil, keyEquivalent: ""), m = NSMenu(), later = Later { [weak self] m in self?.fill(m, c.id) }
      m.autoenablesItems = false; m.delegate = later; m.addItem(label("…")); i.submenu = m; i.representedObject = later; return i
    } + more
  }
  private func macItems() -> [NSMenuItem] {
    guard Settings.phone, let link = phone.link, let qr = Phone.picture(link) else {
      return [Settings.phone && phone.state == .working ? label("Connecting…") : row("Set up your phone…") { [settings] in settings.setUpPhone() }]
    }
    let picture = row("") { [settings] in settings.copyLink() }; picture.image = qr; picture.setAccessibilityLabel("QR code for your phone. Copies the link")
    return [picture, row("Copy the link") { [settings] in settings.copyLink() }]
  }
  private func away(_ i: NSMenuItem) { if #available(macOS 14.4, *) { i.subtitle = "Can’t reach it" } else { i.title += "   Can’t reach it" } }
  // Another computer's part, as it opens, and again when its link comes.
  func fill(_ m: NSMenu, _ id: String, tried: Bool = false) {
    m.removeAllItems(); guard let c = computers.list.first(where: { $0.id == id }) else { return }
    let copy = row("Copy the link") { [settings] in settings.copyLink(of: id) }
    switch c.state {
    case .on:
      if let l = computers.cached(id), let qr = Phone.picture(l) {
        let picture = row("") { [settings] in settings.copyLink(of: id) }; picture.image = qr; picture.setAccessibilityLabel("QR code for \(c.name). Copies the link"); m.addItem(picture); m.addItem(copy)
      } else if tried { let i = label("Can’t reach it right now"); m.addItem(i) }
      else { m.addItem(label("Getting its code…")); m.addItem(copy); computers.link(id) { [weak self, weak m] _ in if let m { self?.fill(m, id, tried: true) } } }
    case .off: m.addItem(label("Its phone companion is off"))
    case .busy: m.addItem(label("Busy for a moment…"))
    default: let say = c.trouble?.say ?? "It needs a hand"; m.addItem(label(say.count > 60 ? say.prefix(59) + "…" : say))
    }
    m.addItem(.separator()); m.addItem(row("Phone settings…") { [settings] in settings.pc = id; settings.open(.phone) })
  }

  // ---- menu pieces ----
  private final class Later: NSObject, NSMenuDelegate { let fill: (NSMenu) -> Void; init(_ f: @escaping (NSMenu) -> Void) { fill = f }; func menuNeedsUpdate(_ m: NSMenu) { fill(m) } }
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
