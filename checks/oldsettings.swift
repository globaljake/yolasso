// Checks what the real Settings.swift makes of settings stored by an older version. The old ones are given for this run only: nothing is written.
//   swiftc -swift-version 5 -parse-as-library checks/oldsettings.swift Sources/YoLasso/{Settings,Keys,Gesture}.swift -o .build/check-oldsettings && .build/check-oldsettings -speak NO
import Foundation

@main struct Check {
  static func main() {
    var failed = false; func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
    expect(UserDefaults.standard.object(forKey: "speak") != nil && !UserDefaults.standard.bool(forKey: "speak"), "run it with -speak NO")
    expect(Settings.talkBack, "conversation mode turned off long ago doesn't make this Mac quiet")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
