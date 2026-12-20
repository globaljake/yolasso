import AppKit

// A check without a person: YoLasso --demo talk.wav out-folder. Plays the wav as the microphone through the real bar,
// saves pictures of it, sends nothing, quits.
@MainActor final class Demo {
  init(_ talk: Talk, _ a: [String]) {
    talk.demo = URL(fileURLWithPath: a[0])
    func at(_ s: Double, _ f: @escaping @MainActor () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + s) { MainActor.assumeIsolated(f) } }
    func shot(_ n: String) {
      talk.bar.picture { i in
        if let t = i?.tiffRepresentation, let p = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: "\(a[1])/\(n).png")) }
      }
      talk.bar.value { log("demo \(n): \($0)") }
    }
    talk.ears.ready = {
    let t = 0.3
    at(t) { talk.press() }
    at(t + 4) { shot("1-live") }
    at(t + 7) { talk.release() }
    at(t + 7.8) { shot("2-sent") }
    at(t + 8) { talk.bar.ui("event", ["ev": "tool", "text": "Read: the live chart"]) }
    at(t + 8.3) { talk.bar.ui("event", ["ev": "text", "text": "Yes, still bullish."]); talk.bar.ui("event", ["ev": "done"]) }
    at(t + 8.9) { shot("3-reply") }
    at(t + 9.2) { talk.press() }
    at(t + 9.3) { talk.close() }
    at(t + 9.8) { log("demo end: up \(talk.isUp)"); NSApp.terminate(nil) }
    }
  }
}

// Pictures of every setup screen with made-up values: YoLasso --setup-demo out-folder. Asks for nothing, downloads nothing.
@MainActor func SetupDemo(_ setup: Setup, _ out: String) {
  let agents = [["terminal": "t1", "name": "api", "app": "Claude Code", "space": "work"], ["terminal": "t2", "name": "docs", "app": "Codex", "space": "work"], ["terminal": "t3", "name": "garden planner", "app": "OpenCode", "space": "personal"]]
  let base: [String: Any] = ["still": true, "voice": "Harper", "speak": true, "phone": ["at": "off"], "found": true, "mic": "ask", "keys": false, "agents": agents, "target": "t2", "model": ["state": "loading", "percent": 41, "text": "Getting the speech model: 300 of 731 MB"], "key": ["name": "Right Option", "symbol": "⌥", "note": ""]]
  let shots: [(String, String, [String: Any])] = [
    ("1-welcome", "welcome", [:]), ("1-no-herdr", "welcome", ["found": false]), ("2-allow", "allow", ["mic": "yes", "keysAsked": true]), ("3-key", "key", [:]),
    ("3-pressed", "key", ["held": true]), ("3-capture", "key", ["capturing": true]), ("3-wrong", "key", ["capturing": true, "wrong": true, "says": "That won’t work. Press one of these, on its own: \(KeyPick.keys)."]), ("4-try", "try", [:]), ("4-heard", "try", ["heard": "Howdy, can you hear me?", "model": ["state": "ready"]]),
    ("5-voice", "voice", [:]),
    ("6-agent", "agent", [:]), ("6-none", "agent", ["agents": [[String: Any]]()]),
    ("7-get", "phone", ["phone": ["at": "get"]]), ("7-connect", "phone", ["phone": ["at": "off"]]), ("7-allow", "phone", ["phone": ["at": "approve"]]), ("7-scan", "phone", ["phone": ["at": "on", "qr": ""]]),
  ]
  setup.fake = base; setup.open()
  for (n, (name, step, more)) in shots.enumerated() {
    let t = 1.5 + Double(n) * 2.2
    DispatchQueue.main.asyncAfter(deadline: .now() + t) { MainActor.assumeIsolated { setup.fake = base.merging(more) { $1 }; setup.go(step) } }
    DispatchQueue.main.asyncAfter(deadline: .now() + t + 1.9) { MainActor.assumeIsolated { setup.picture { i in
      if let d = i?.tiffRepresentation, let p = NSBitmapImageRep(data: d)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: "\(out)/\(name).png")) }
      if n == shots.count - 1 { NSApp.terminate(nil) }
    } } }
  }
}
