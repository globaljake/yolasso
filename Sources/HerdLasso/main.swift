// Herd Lasso: rope one Claude agent out of the herd and talk to it.
// Hold the talk key, speak, let go. Your words go to an agent in a Herdr terminal; its steps and reply stream into a
// floating bar and can be read aloud.
//
//   Ears   microphone -> words (on this Mac)          Bar     the floating window and its page (Resources/bar.html)
//   Keys   the talk key and Esc                       Agents  who you can talk to
//   Voice  reads replies out loud               Skill   (helpers/skill) teaches agents to answer that way
//   Talk   the conversation: press, release, send     Menu    the menu-bar icon
//   Setup  the first-launch window (Resources/setup.html)   Model  downloads the speech model
//   Phone  the phone page, while it's turned on
import AppKit
import ServiceManagement

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
app.run()

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
  var talk: Talk!, menu: Menu!, demo: Demo?
  let phone = Phone(), model = Model()
  var setup: Setup!
  func applicationDidFinishLaunching(_: Notification) {
    talk = Talk()
    setup = Setup(talk, model, phone)
    Voice.share()
    if Voice.taught { Voice.teach(true) }      // keeps the skill up to date with the app
    menu = Menu(talk, phone, setup)
    if let i = CommandLine.arguments.firstIndex(of: "--demo") { demo = Demo(talk, Array(CommandLine.arguments[(i + 1)...])) }
    else if CommandLine.arguments.contains("--get-model") {   // only the download, then quit
      model.changed = { [model] in print(model.text); if model.state == .ready { exit(0) }; if case .failed = model.state { exit(1) } }
      if model.state == .ready { print("already here"); exit(0) }; model.download()
    }
    else if let i = CommandLine.arguments.firstIndex(of: "--setup-demo") { SetupDemo(setup, CommandLine.arguments[i + 1]) }
    else {
      if Settings.ready, model.state == .ready { talk.listenForKeys() } else { setup.open() }
      if Settings.phone { phone.start() }
      if Bundle.main.bundlePath.contains("/Applications/") { openAtLogin() }
    }
  }
  func applicationWillTerminate(_: Notification) { phone.stop(); talk.ears.unload() }
  // Once: if you turn it off in System Settings, it stays off.
  private func openAtLogin() {
    guard !Settings.store.bool(forKey: "loginAsked") else { return }
    do { try SMAppService.mainApp.register(); Settings.store.set(true, forKey: "loginAsked"); log("opens at login") }
    catch { log("open at login: \(error.localizedDescription)") }
  }
}
