// Checks what the talk key's presses mean (Sources/YoLasso/Gesture.swift), by their times alone: no keys, no window.
//   swiftc -swift-version 5 -parse-as-library checks/talkkey.swift Sources/YoLasso/Gesture.swift -o .build/check-talkkey && .build/check-talkkey
import Foundation

@main @MainActor struct Check {
  static var failed = false
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  // A run of steps: ("d", t) down, ("u", t) up, ("t", t) a tick, ("o", 0) another key, with busy for the downs. -> everything said.
  static func run(_ steps: [(String, Double)], busy: Bool = false) -> [Gesture.Out] {
    var g = Gesture(), out: [Gesture.Out] = []
    for (k, t) in steps {
      // A tick also comes at each deadline that passed before this step, as the timer would.
      if let d = g.deadline, d <= t, k != "t" { out += g.tick(d) }
      switch k { case "d": out += g.down(t, busy: busy); case "u": out += g.up(t); case "t": out += g.tick(t); default: out += g.other() }
    }
    return out
  }
  static func main() {
    let H = Gesture.hold, D = Gesture.double
    expect(H >= 0.2 && H <= 0.3 && D >= 0.25 && D <= 0.35, "a hold from about 250 ms, a double tap within about 300 ms")
    expect(run([("d", 0)]) == [.warm], "the microphone starts at the press")
    expect(run([("d", 0), ("t", H)]) == [.warm, .talk], "held: it talks")
    expect(run([("d", 0), ("t", H - 0.01)]) == [.warm], "not before")
    expect(run([("d", 0), ("t", H), ("u", 2)]) == [.warm, .talk, .send], "let go: it sends")
    expect(run([("d", 0), ("u", 0.1)]) == [.warm, .tap], "a short press is a tap at once, when it's let go: no wait")
    expect(run([("d", 0), ("u", 0.1), ("t", 0.1 + D)]) == [.warm, .tap, .cancel], "no second press: what the warm microphone heard goes")
    expect(run([("d", 0), ("u", 0.1), ("t", 0.1 + D - 0.01)]) == [.warm, .tap], "the microphone stays warm until the double-tap time is over")
    expect(run([("d", 0), ("u", 0.1), ("d", 0.2)]) == [.warm, .tap, .handsFree], "a second press soon after: the open bar goes hands-free")
    expect(run([("d", 0), ("u", 0.1), ("d", 0.2), ("u", 0.3)]) == [.warm, .tap, .handsFree], "its letting go does nothing")
    expect(run([("d", 0), ("u", 0.1), ("d", 0.2), ("u", 0.3), ("t", 5)]) == [.warm, .tap, .handsFree], "and it stays: no time limit")
    expect(run([("d", 5)], busy: true) == [.send], "talking hands-free (or by a click): one more press sends")
    expect(run([("d", 5), ("u", 5.1), ("t", 9)], busy: true) == [.send], "and nothing else, not a tap")
    expect(run([("d", 0), ("u", 0.1), ("d", 0.1 + D + 0.05)]) == [.warm, .tap, .cancel, .warm], "a second press too late: a new press")
    expect(run([("d", 0), ("u", 0.1), ("d", 0.1 + D + 0.05), ("t", 9)]).suffix(2) == [.warm, .talk], "which can be a hold")
    expect(run([("d", 0), ("o", 0)]) == [.warm, .cancel], "another key while it's down: a shortcut, nothing happens")
    expect(run([("d", 0), ("o", 0), ("u", 0.1), ("t", 2)]) == [.warm, .cancel], "not a tap either")
    expect(run([("d", 0), ("t", H), ("o", 0), ("u", 2)]) == [.warm, .talk, .cancel], "a shortcut while talking drops the words")
    expect(run([("d", 0), ("u", 0.1), ("d", 0.2), ("o", 0)]) == [.warm, .tap, .handsFree, .cancel], "also as the second press")
    expect(run([("d", 0), ("u", H + 0.05)]) == [.warm, .talk, .send], "a hold whose tick came late is still a hold")
    var g = Gesture(); _ = g.down(0, busy: false); _ = g.tick(H); g.reset(down: true); expect(g.up(1) == [], "talking ended some other way (Esc): letting go does nothing")
    g = Gesture(); _ = g.down(0, busy: false); _ = g.down(0.05, busy: false); expect(g.deadline == H, "a repeated down changes nothing")
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }
}
