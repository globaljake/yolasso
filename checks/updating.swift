// Checks updating (Update.swift): reading a release, which version is newer, that only our own signed and notarized app gets in,
// and the script that starts the new one or puts the old one back, with pretend apps in a folder of its own.
//   swiftc -swift-version 5 -parse-as-library checks/updating.swift Sources/YoLasso/Update.swift -o .build/check-updating && .build/check-updating [a real "Yo Lasso.app" to check too]
import AppKit

func log(_: String) {}
enum Settings { static var updates = true, looked = Date.distantPast }
enum Paths { static let data = NSTemporaryDirectory() + "yolasso-update-\(getpid())" }
enum Model { static func fingerprint(_: URL) -> String? { "" } }
@MainActor final class Run { init(_: String, _: [String], ended: @escaping (Int32) -> Void) {} }

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func main() throws {
    let fm = FileManager.default; try fm.createDirectory(atPath: Paths.data, withIntermediateDirectories: true); defer { try? fm.removeItem(atPath: Paths.data) }
    for (a, b, older) in [("0.6", "0.6.1", true), ("0.6.1", "0.6.1", false), ("0.6.1", "0.6", false), ("0.9", "0.10", true), ("0.10", "0.9.9", false), ("0.6.1", "1.0", true)] { expect(Update.older(a, b) == older, "\(a) older than \(b): \(older)") }
    func release(_ url: String, _ name: String = "Yo-Lasso.zip") -> Update.New? { Update.read(try! JSONSerialization.data(withJSONObject: ["tag_name": "v0.7", "body": "Hello.\n\n- **One thing:** more\n- **Two**, too\n\n- not bold", "assets": [["name": name, "browser_download_url": url, "size": 5, "digest": "sha256:abc"]]])) }
    let ours = "https://github.com/globaljake/yolasso/releases/download/v0.7/Yo-Lasso.zip", n = release(ours)
    expect(n?.version == "0.7" && n?.sha == "abc" && n?.notes == "One thing · Two", "a release: \(String(describing: n))")
    expect(release("https://evil.example/Yo-Lasso.zip") == nil && release(ours, "other.zip") == nil && Update.read(Data("no".utf8)) == nil, "nothing else counts")
    // An app signed by nobody, and one signed by someone else (Apple), don't get in.
    let apps = Paths.data + "/a b", app = apps + "/Yo Lasso.app", old = apps + "/tmp/old.app", mark = apps + "/mark"
    func fake(_ at: String, _ run: String) throws { try fm.createDirectory(atPath: at + "/Contents/MacOS", withIntermediateDirectories: true); try run.write(toFile: at + "/Contents/run", atomically: true, encoding: .utf8) }
    try fake(app, ""); for a in [app, "/System/Applications/Calculator.app"] { expect(Update.team(URL(fileURLWithPath: a)) == nil, "no team: \(a)"); expect((try? Update.trust(URL(fileURLWithPath: a), team: "VR7774JVHA", version: "1")) == nil, "not let in: \(a)") }
    if CommandLine.arguments.count > 1 {
      let real = URL(fileURLWithPath: CommandLine.arguments[1]), v = NSDictionary(contentsOf: real.appendingPathComponent("Contents/Info.plist"))?["CFBundleShortVersionString"] as? String ?? "", team = Update.team(real)
      expect(team != nil, "the real one has a team"); do { try Update.trust(real, team: team ?? "", version: v) } catch { expect(false, "the real one gets in: \(error)") }
      expect((try? Update.trust(real, team: "ABCDE12345", version: v)) == nil, "not as another team's"); expect((try? Update.trust(real, team: team ?? "", version: "9")) == nil, "nor as another version")
    }
    // The script, with a pretend `open` that runs the app's own `run`, and no waiting. Starts well: the old one goes. Doesn't: it's back.
    for good in [true, false] {
      try? fm.removeItem(atPath: apps); try fake(app, good ? "rm \"$M\"; echo new >> \"$L\"" : "echo new >> \"$L\""); try fake(old, "echo old >> \"$L\""); try "0.6".write(toFile: mark, atomically: true, encoding: .utf8)
      let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/sh"); p.environment = ["PATH": "/usr/bin:/bin", "M": mark, "L": apps + "/log"]
      p.arguments = ["-c", "open() { sh \"$1/Contents/run\"; }; sleep() { :; }; pkill() { :; }\n" + Update.script, "sh", "1", app, old, mark, apps + "/tmp"]; try p.run(); p.waitUntilExit()
      let ran = (try? String(contentsOfFile: apps + "/log", encoding: .utf8)) ?? "", now = try String(contentsOfFile: app + "/Contents/run", encoding: .utf8)
      expect(ran == (good ? "new\n" : "new\nold\n") && now.contains("echo \(good ? "new" : "old")") && !fm.fileExists(atPath: apps + "/tmp") && (try? String(contentsOfFile: mark, encoding: .utf8)) == (good ? nil : "back"), "\(good ? "it starts" : "it doesn't start"): \(ran)")
    }
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
