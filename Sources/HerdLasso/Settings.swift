import AppKit

// Settings live in this app's own defaults.
enum Settings {
  static let store = UserDefaults.standard
  private static func value(_ key: String) -> Any? { store.object(forKey: key) }

  static var terminal: String? { get { value("terminal") as? String } set { store.set(newValue, forKey: "terminal") } }
  static var speak: Bool { get { value("speak") as? Bool ?? true } set { store.set(newValue, forKey: "speak") } }
  static var compact: Bool { get { value("compact") as? Bool ?? true } set { store.set(newValue, forKey: "compact") } }
  static var voice: String { get { value("voice") as? String ?? "Harper" } set { store.set(newValue, forKey: "voice") } }
  static var fill: Bool { get { value("fill") as? Bool ?? false } set { store.set(newValue, forKey: "fill") } }      // "still working on it"
  static var awake: Bool { get { value("awake") as? Bool ?? false } set { store.set(newValue, forKey: "awake") } }
  static var phone: Bool { get { value("phone") as? Bool ?? false } set { store.set(newValue, forKey: "phone") } }
  // Top-left corner of the card, measured from the top left of the main screen.
  static var pos: CGPoint? {
    get { (value("pos") as? [String: Double]).flatMap { d in d["x"].flatMap { x in d["y"].map { CGPoint(x: x, y: $0) } } } }
    set { store.set(newValue.map { ["x": $0.x, "y": $0.y] }, forKey: "pos") }
  }
  static var key: TalkKey {
    get { TalkKey(rawValue: store.string(forKey: "key") ?? "") ?? .rightOption }
    set { store.set(newValue.rawValue, forKey: "key") }
  }
  static var ready: Bool { get { value("ready") as? Bool ?? false } set { store.set(newValue, forKey: "ready") } }   // the setup window has been finished
}

enum Paths {
  static let home = FileManager.default.homeDirectoryForCurrentUser.path
  // Everything the app needs is inside it: the helper scripts, and the Node that runs them.
  static func helper(_ p: String) -> String { Bundle.main.resourcePath! + "/helpers/" + p }
  static let node = Bundle.main.bundlePath + "/Contents/Helpers/node"
  // What belongs to this Mac: the speech model and the phone's secret key.
  static let data: String = {
    let d = home + "/Library/Application Support/Herd Lasso"
    try? FileManager.default.createDirectory(atPath: d, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    return d
  }()
  // Where Herdr's command can be (the same places Run looks in).
  static var hasHerdr: Bool { [home + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"].contains { FileManager.default.isExecutableFile(atPath: $0 + "/hc") } }
  static func model() -> String? { FileManager.default.fileExists(atPath: data + "/model.gguf") ? data + "/model.gguf" : nil }
}

private let logFile: FileHandle? = {
  let p = Paths.home + "/Library/Logs/HerdLasso.log"
  if !FileManager.default.fileExists(atPath: p) { FileManager.default.createFile(atPath: p, contents: nil, attributes: [.posixPermissions: 0o600]) }
  let f = FileHandle(forWritingAtPath: p); _ = try? f?.seekToEnd(); return f
}()
func log(_ s: String) {
  let t = Date().formatted(.verbatim("\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased)):\(minute: .twoDigits):\(second: .twoDigits).\(secondFraction: .fractional(3))", locale: Locale(identifier: "en_US_POSIX"), timeZone: .current, calendar: .current))
  logFile?.write(Data("\(t) \(s)\n".utf8))
}
