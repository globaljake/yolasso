// Yo Lasso: rope one agent out of the herd and talk to it.
// Hold the talk key, speak, let go. Your words go to an agent in a Herdr or Rex terminal; its steps and reply stream into a
// floating bar and can be read aloud.
//
//   Ears   microphone -> words (on this Mac)          Bar     the floating window and its page (Resources/bar.html)
//   Keys   the talk key and Esc                       Agents  who you can talk to
//   Voice  reads replies out loud               Skill   (helpers/skill) teaches agents to answer that way
//   Talk   the conversation: press, release, send     Menu    the menu-bar icon
//   Setup  the first-launch window (Resources/setup.html)   Model  downloads the speech model
//   SettingsWindow  everything you can change (Resources/settings.html), with Voices for its voices
//   Look   the kind of window both of those are: a page (Resources/look.css and look.js)
//   Phone  the phone companion app, while it's turned on     Computers  your other computers, and the phone companion app on each
//   Chat   the phone app's conversation on this Mac (helpers/app): under the menu-bar icon, or in a window
import AppKit

// `--see`: the helper that reads a live call's screen with Vision for the page server (See.swift), not the app.
if CommandLine.arguments.dropFirst().first == "--see" { See.serve() }

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
app.run()

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
  var talk: Talk!, menu: Menu!, demo: Demo?
  let phone = Phone(), model = Model(), computers = Computers(), update = Update()
  private var real = false      // the app itself, not one of its demos
  var setup: Setup!, settings: SettingsWindow!, chat: Chat!
  func applicationDidFinishLaunching(_: Notification) {
    // A demo or a download is asked for with a word that starts with --. Anything else is the app, and there is only one of it.
    real = !["--demo", "--get-model", "--setup-demo"].contains(where: CommandLine.arguments.contains)
    if real { onlyOne(); Runs.began() }
    talk = Talk(); Sounds.prepare()
    setup = Setup(talk, model, phone, computers)
    if Settings.ready { Voice.teach() }      // keeps the skill up to date with the app
    settings = SettingsWindow(talk, phone, setup, computers, update)
    chat = Chat(phone); menu = Menu(talk, phone, setup, settings, computers, update, chat); NSApp.mainMenu = menu.keys()
    // Your phone can go from this Mac's page to your other computers': the page server holds their links, from here.
    phone.others = { [computers] in computers.forPhone }; phone.wanted = { [computers, phone] in computers.fetchLinks { phone.tell() } }; computers.changed = { [phone] in phone.tell() }; computers.net = { [phone] in phone.net }
    if let i = CommandLine.arguments.firstIndex(of: "--demo") { demo = Demo(talk, Array(CommandLine.arguments[(i + 1)...])) }
    else if CommandLine.arguments.contains("--get-model") {   // only the download, then quit
      model.changed = { [model] in print(model.text); if model.state == .ready { exit(0) }; if case .failed = model.state { exit(1) } }
      if model.state == .ready { print("already here"); exit(0) }; model.download()
    }
    else if let i = CommandLine.arguments.firstIndex(of: "--setup-demo") { SetupDemo(setup, CommandLine.arguments[i + 1]) }
    else {
      let landed = Update.landed()
      if Settings.ready, model.state == .ready {
        talk.listenForKeys()
        if let landed { update.say(back: landed == "back"); settings.open(.about) } else if !atLogin, !CommandLine.arguments.contains("--no-window") { settings.openAgain() }      // --no-window: (re)started by a script, as at login
      } else { setup.open() }
      update.start(); ChatPage.start()
      if Settings.phone { phone.start() } else { phone.learnNet() }      // the check on your other computers' links needs this Mac's network
      if Bundle.main.bundlePath.contains("/Applications/") { Login.first() }
    }
  }
  // Opened again while it's running: always something to see, also when the icon is hidden or gone.
  func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows _: Bool) -> Bool {
    guard real else { return true }
    log("opened again"); menu.again()
    if setup.window != nil || !Settings.ready || model.state != .ready { setup.open() } else { settings.openAgain() }
    return false
  }
  // macOS opened it because you logged in: then only the icon shows.
  private var atLogin: Bool {
    let e = NSAppleEventManager.shared().currentAppleEvent
    return e?.eventID == kAEOpenApplication && e?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
  }
  // Another copy, from another folder: both would hear the talk key. The one you just opened stays.
  private func onlyOne() {
    guard let id = Bundle.main.bundleIdentifier else { return }
    let others = NSRunningApplication.runningApplications(withBundleIdentifier: id).filter { $0.processIdentifier != ProcessInfo.processInfo.processIdentifier }
    guard !others.isEmpty else { return }
    log("another copy is running: quitting it"); others.forEach { $0.terminate() }
    for _ in 0..<30 where others.contains(where: { !$0.isTerminated }) { RunLoop.current.run(until: Date() + 0.1) }
    others.filter { !$0.isTerminated }.forEach { $0.forceTerminate() }
  }
  func applicationWillTerminate(_: Notification) { phone.stop(); talk.ears.unload(); if real { Runs.ended() } }
}
