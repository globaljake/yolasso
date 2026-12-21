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
import AppKit

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
app.run()

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
  var talk: Talk!, menu: Menu!, demo: Demo?
  let phone = Phone(), model = Model(), computers = Computers()
  var setup: Setup!, settings: SettingsWindow!
  func applicationDidFinishLaunching(_: Notification) {
    talk = Talk(); Sounds.prepare()
    setup = Setup(talk, model, phone, computers)
    if Settings.ready { Voice.teach() }      // keeps the skill up to date with the app
    settings = SettingsWindow(talk, phone, setup, computers)
    menu = Menu(talk, phone, setup, settings, computers); NSApp.mainMenu = menu.keys()
    // Your phone can go from this Mac's page to your other computers': the page server holds their links, from here.
    phone.others = { [computers] in computers.forPhone }; phone.wanted = { [computers, phone] in computers.fetchLinks { phone.tell() } }; computers.changed = { [phone] in phone.tell() }; computers.net = { [phone] in phone.net }
    if let i = CommandLine.arguments.firstIndex(of: "--demo") { demo = Demo(talk, Array(CommandLine.arguments[(i + 1)...])) }
    else if CommandLine.arguments.contains("--get-model") {   // only the download, then quit
      model.changed = { [model] in print(model.text); if model.state == .ready { exit(0) }; if case .failed = model.state { exit(1) } }
      if model.state == .ready { print("already here"); exit(0) }; model.download()
    }
    else if let i = CommandLine.arguments.firstIndex(of: "--setup-demo") { SetupDemo(setup, CommandLine.arguments[i + 1]) }
    else {
      if Settings.ready, model.state == .ready { talk.listenForKeys() } else { setup.open() }
      if Settings.phone { phone.start() } else { phone.learnNet() }      // the check on your other computers' links needs this Mac's network
      if Bundle.main.bundlePath.contains("/Applications/") { Login.first() }
    }
  }
  func applicationWillTerminate(_: Notification) { phone.stop(); talk.ears.unload() }
}
