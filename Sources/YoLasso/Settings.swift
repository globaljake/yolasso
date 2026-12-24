import AppKit
import AVFoundation
import ServiceManagement

// Settings live in this app's own defaults.
enum Settings {
  static let store = UserDefaults.standard
  private static func value(_ key: String) -> Any? { store.object(forKey: key) }

  // Whether this Mac reads replies out loud. The answers are short either way. The phone has its own switch: each device decides for itself.
  // (Until 0.6 there was also "speak", conversation mode. It's always on now, and what's stored for it is left alone.)
  static var talkBack: Bool { get { value("talkBack") as? Bool ?? true } set { store.set(newValue, forKey: "talkBack") } }
  // In a file the phone page's server shares, so the voice is the same everywhere.
  static var voice: String {
    get { (try? String(contentsOfFile: Paths.data + "/voice", encoding: .utf8)).flatMap { $0.isEmpty ? nil : $0 } ?? "Harper" }
    set { try? newValue.write(toFile: Paths.data + "/voice", atomically: true, encoding: .utf8) }
  }
  // Where your last message came from, 'mac' or a phone, in a file the server shares too: only that one speaks up later.
  static var last: String? {
    get { try? String(contentsOfFile: Paths.data + "/last", encoding: .utf8) }
    set { try? newValue?.write(toFile: Paths.data + "/last", atomically: true, encoding: .utf8) }
  }
  static var sounds: Bool { get { value("sounds") as? Bool ?? true } set { store.set(newValue, forKey: "sounds") } }      // the short sounds (Sounds.swift)
  static var fill: Bool { get { value("fill") as? Bool ?? false } set { store.set(newValue, forKey: "fill") } }      // "still working on it"
  static var awake: Bool { get { value("awake") as? Bool ?? false } set { store.set(newValue, forKey: "awake") } }
  static var phone: Bool { get { value("phone") as? Bool ?? false } set { store.set(newValue, forKey: "phone") } }
  // Top-left corner of the bar's card, measured from the top left of the main screen. Since 0.8.5 the bar starts at the top centre
  // (concept A). Since 0.8.6 it's one size, 640 wide: a place kept for 0.8.5's 470 pill is kept about the same middle.
  static var pos: CGPoint? {
    get {
      let at = { (k: String) in (value(k) as? [String: Double]).flatMap { d in d["x"].flatMap { x in d["y"].map { CGPoint(x: x, y: $0) } } } }
      return at("quickBarPos") ?? at("barPos").map { CGPoint(x: $0.x - (640 - 470) / 2, y: $0.y) }
    }
    set { store.set(newValue.map { ["x": $0.x, "y": $0.y] }, forKey: "quickBarPos"); store.removeObject(forKey: "barPos") }
  }
  // The quick bar's look (0.8.8): "spotlight", the bar at the top centre, or "orb", a dot at the bottom right with the replies in a card
  // above it and the screen's edges glowing while you talk (Orb.swift).
  static var style: String { get { store.string(forKey: "barStyle") == "orb" ? "orb" : "spotlight" } set { store.set(newValue == "orb" ? "orb" : "spotlight", forKey: "barStyle") } }
  static var hinted: Bool { get { value("hinted") as? Bool ?? false } set { store.set(newValue, forKey: "hinted") } }      // you've talked to an agent from this Mac: the bar stops saying how
  static var key: TalkKey {
    get { TalkKey(rawValue: store.string(forKey: "key") ?? "") ?? .rightOption }
    set { store.set(newValue.rawValue, forKey: "key") }
  }
  static var updates: Bool { get { value("updates") as? Bool ?? true } set { store.set(newValue, forKey: "updates") } }      // look for a new version once a day (Update.swift)
  static var looked: Date { get { value("looked") as? Date ?? .distantPast } set { store.set(newValue, forKey: "looked") } }
  static var step: String? { get { value("step") as? String } set { store.set(newValue, forKey: "step") } }      // where you were in setup, if you left it
  static var ready: Bool { get { value("ready") as? Bool ?? false } set { store.set(newValue, forKey: "ready") } }   // the setup window has been finished
}

// What macOS has to allow.
enum Permission {
  case mic, keys
  var ok: Bool { self == .mic ? AVCaptureDevice.authorizationStatus(for: .audio) == .authorized : AXIsProcessTrusted() }
  // Asks, or opens the right place in System Settings when macOS won't ask again.
  func ask() {
    if self == .mic, AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined { return AVCaptureDevice.requestAccess(for: .audio) { _ in } }
    if self == .keys { AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) }
    openSettings()
  }
  func openSettings() { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?\(self == .mic ? "Privacy_Microphone" : "Privacy_Accessibility")")!) }
}

// Opening at login, as macOS has it: you can also change it in System Settings.
enum Login {
  enum State { case off, on, waiting; var on: Bool { self != .off } }      // waiting: for your OK in System Settings
  static var state: State { switch SMAppService.mainApp.status { case .enabled: .on; case .requiresApproval: .waiting; default: .off } }
  static func set(_ on: Bool) {
    do { if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }; Settings.store.set(true, forKey: "loginAsked"); log("opens at login: \(on)") }
    catch { log("open at login: \(error.localizedDescription)") }
  }
  // On by default, once: if you turn it off, it stays off.
  static func first() { if !Settings.store.bool(forKey: "loginAsked") { set(true) } }
  static func openSettings() { SMAppService.openSystemSettingsLoginItems() }
}

enum Paths {
  static let home = FileManager.default.homeDirectoryForCurrentUser.path
  // Everything the app needs is inside it: the helper scripts, and the Node that runs them.
  static func helper(_ p: String) -> String { Bundle.main.resourcePath! + "/helpers/" + p }
  static let node = Bundle.main.bundlePath + "/Contents/Helpers/node"
  // What belongs to this Mac: the speech model and the phone's secret key.
  static let data: String = {
    let d = home + "/Library/Application Support/Yo Lasso"
    try? FileManager.default.createDirectory(atPath: d, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    return d
  }()
  // Where Herdr's and Rex's commands can be (the same places Run and rex.mjs look in). Rex's is also inside its app.
  static var hasAgentsApp: Bool {
    let there = FileManager.default.isExecutableFile(atPath:), rex = "/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex"
    return there(rex) || there(home + rex) || [home + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"].contains { there($0 + "/hc") || there($0 + "/rex") }
  }
  static func model() -> String? { FileManager.default.fileExists(atPath: data + "/model.gguf") ? data + "/model.gguf" : nil }
}

// A file that's there while the app runs, so a start can tell whether the last run ended by quitting.
enum Runs {
  private static let file = Paths.data + "/running"
  static func began() {
    let before = try? String(contentsOfFile: file, encoding: .utf8)
    log("---- Yo Lasso \(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "") on macOS \(ProcessInfo.processInfo.operatingSystemVersionString)\(before.map { ". The last run (from \($0)) ended without quitting: a crash, a force quit, or the Mac went off" } ?? "")")
    try? Date().formatted(.iso8601).write(toFile: file, atomically: true, encoding: .utf8)
  }
  static func ended() { log("quit"); try? FileManager.default.removeItem(atPath: file) }
}

private let logFile: FileHandle? = {
  let p = Paths.home + "/Library/Logs/YoLasso.log"
  if !FileManager.default.fileExists(atPath: p) { FileManager.default.createFile(atPath: p, contents: nil, attributes: [.posixPermissions: 0o600]) }
  let f = FileHandle(forWritingAtPath: p); _ = try? f?.seekToEnd(); return f
}()
func log(_ s: String) {
  let t = Date().formatted(.verbatim("\(year: .defaultDigits)-\(month: .twoDigits)-\(day: .twoDigits) \(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased)):\(minute: .twoDigits):\(second: .twoDigits).\(secondFraction: .fractional(3))", locale: Locale(identifier: "en_US_POSIX"), timeZone: .current, calendar: .current))
  logFile?.write(Data("\(t) \(s)\n".utf8))
}
