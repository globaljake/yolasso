import AppKit
import AVFoundation

// The conversation. `gen` goes up on every press, send and close; anything that finishes later compares it and does
// nothing if it has moved on, so an earlier press can never act on a later one.
@MainActor final class Talk {
  let bar = Bar(), ears = Ears(), keys = Keys(), agents = Agents()
  private var gen = 0, open = false, away = false, talking = false, finishing = false
  private var bridge: Run?, speech: Run?, filler: Run?
  var demo: URL?                      // a wav instead of the microphone, and nothing is sent

  var deaf = false                    // the setup window is on a screen where the talk key shouldn't listen
  var tryOut: ((String) -> Void)?     // the setup window is trying the key: words go there, not to an agent

  var isUp: Bool { open && !away }
  var isSpeaking: Bool { speech != nil }

  init() {
    ears.load(Paths.model())
    agents.changed = { [self] in bar.ui("who", ["name": agents.target?.name ?? "no agent"]) }
    agents.refresh()
    bar.swipedAway = { [self] in log("swiped away"); close() }
    bar.message = { [self] b in
      if b["close"] != nil { close() }
      if b["rest"] != nil { putAway(typing: b["focused"] as? Bool ?? false) }
      if let words = b["submit"] as? String, !words.isEmpty, !talking { send(words) }
    }
  }

  func listenForKeys() {
    keys.down = { [self] in press() }; keys.up = { [self] in release() }
    keys.shortcut = { [self] in neverMind() }; keys.escape = { [self] in close() }
    keys.start()
    log("started: key \(Settings.key.rawValue), accessibility \(AXIsProcessTrusted()), microphone \(AVCaptureDevice.authorizationStatus(for: .audio) == .authorized)")
    if AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined { AVCaptureDevice.requestAccess(for: .audio) { ok in log("microphone allowed: \(ok)") } }
    guard !AXIsProcessTrusted() else { return }
    AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
    Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] t in   // key watching starts working only once allowed, so start it again then
      guard AXIsProcessTrusted() else { return }
      t.invalidate(); MainActor.assumeIsolated { self?.keys.restart() }; log("accessibility allowed")
    }
  }

  func keyChanged() { bar.ui("hint", "Hold \(Settings.key.title) to talk") }

  // ---- you ----

  private func appear() {
    stopSpeech()
    if open { bar.ui("listen") } else { bar.ui("reset") }
    bar.show(); open = true; away = false
    agents.changed(); agents.refresh()
  }

  func press() {
    guard !talking, !deaf else { return }
    gen += 1; let g = gen
    let fresh = !open
    talking = true; finishing = false; wasFresh = fresh
    appear()
    keys.escape(on: true)
    ears.start(file: demo, heard: { [self] in bar.ui("live"); log("listening") },
               words: { [self] w in if g == gen { bar.ui("words", w) } },
               failed: { [self] why in
                 guard g == gen else { return }
                 log("ears: \(why)"); talking = false; finishing = false; keys.escape(on: false)
                 bar.ui("idle"); bar.ui("event", ["ev": "error", "text": why])
               })
  }
  private var wasFresh = false

  func release() {
    guard talking, !finishing else { return }
    finishing = true
    let g = gen
    NSSound(named: "Tink")?.play()
    ears.finish { [self] words in
      guard g == gen else { return }
      talking = false; finishing = false; keys.escape(on: false)
      bar.ui("words", words)
      bar.value { [self] all in   // with anything you had typed before talking
        guard g == gen else { return }
        let all = all.trimmingCharacters(in: .whitespacesAndNewlines)
        if all.isEmpty { log("nothing heard"); bar.ui("idle"); tryOut?("") } else { send(all) }
      }
    }
  }

  // The talk key was part of a shortcut: undo the press.
  private func neverMind() {
    guard talking else { return }
    if wasFresh { return close() }
    gen += 1; talking = false; finishing = false
    ears.cancel(); keys.escape(on: false); bar.ui("idle")
  }

  func openToType() { gen += 1; appear(); bar.ui("type"); bar.takeKeyboard() }

  // ---- the agent ----

  private func send(_ words: String) {
    if let tryOut {
      gen += 1; bar.ui("you", ["text": words]); bar.giveKeyboardBack()
      bar.ui("event", ["ev": "text", "text": "Got it. That's all there is to it."]); bar.ui("event", ["ev": "done"])
      return tryOut(words)
    }
    guard let to = agents.target else { return bar.ui("event", ["ev": "error", "text": "No agent to talk to"]) }
    gen += 1; let g = gen
    bridge?.stop(); bridge = nil
    bar.ui("you", ["text": words]); bar.giveKeyboardBack()
    if demo != nil { return }
    log("send to \(to.terminal), \(words.count) characters")
    let aloud = Settings.speak
    Settings.last = "mac"; if aloud { listen(to: to.terminal) }
    var last: String?, hello: String?, ended = false, filled = Date(), n = 0
    bridge = Run(Paths.node, [Paths.helper("bridge.mjs"), to.terminal, words] + (aloud ? ["--speak"] : []), line: { [self] s in
      guard let e = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any], let ev = e["ev"] as? String else { return }
      bar.ui("event", e)
      switch ev {
      case "sent": NSSound(named: "Pop")?.play()
      case "queued" where aloud && !talking: filled = Date(); fill("Got it. I'll get to that right after what I'm doing.")
      case "thinking", "tool":
        if aloud, !talking, filled.timeIntervalSinceNow < -12 {
          filled = Date(); n += 1
          fill(["Still working on it.", "Still on it, almost there.", "Hang on, still going."][n % 3])
        }
      case "text": last = e["text"] as? String
      // The agent moved you to another one: what you say next goes there.
      case "switch":
        if let to = e["to"] as? [String: Any], let t = to["terminal"] as? String, let name = to["name"] as? String {
          agents.pick(Agent(terminal: t, name: name, app: to["app"] as? String, machine: to["machine"] as? String, space: to["space"] as? String))
          hello = to["hello"] as? String
        }
      // Or changed a setting.
      case "set":
        switch e["what"] as? String {
        case "voice": if let v = e["to"] as? String { Voice.pick(v) }
        case "conversation": if let on = e["to"] as? Bool { Settings.speak = on }
        case "updates": if let on = e["to"] as? Bool { Settings.fill = on }
        default: break
        }
      case "done", "error":
        ended = true
        if ev == "done", aloud, let last, g == gen, !talking { say(last, then: hello) }
      default: break
      }
    }, ended: { [self] code in
      bridge = nil
      if !ended { bar.ui("event", ["ev": "error", "text": "The message was cut off (\(code))"]) }
    })
  }

  // ---- what it says later, in turns of its own (a helper finished) ----

  private var later: Run?, laterOf: String?, news: [String] = []
  private func listen(to t: String) {
    guard laterOf != t else { return }
    later?.stop(); laterOf = t; news = []
    later = Run(Paths.node, [Paths.helper("agents.mjs"), "later", t], line: { [self] s in
      guard let i = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any], let text = i["text"] as? String else { return }
      news.append(text); tell()
    }, ended: { [self] _ in laterOf = nil })
  }
  // Read it out once you're not talking or typing, and no reply is on its way. Not if you've since moved to another agent,
  // to your phone, or out of conversation mode.
  private func tell() {
    guard !news.isEmpty else { return }
    guard Settings.speak, Settings.last == "mac", agents.target?.terminal == laterOf else { later?.stop(); laterOf = nil; news = []; return }
    let g = gen
    bar.value { [self] typed in
      guard g == gen, !news.isEmpty, !talking, bridge == nil, speech == nil, !bar.hasKeyboard, !open || typed.isEmpty else {
        return DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [self] in tell() }
      }
      let text = news.removeFirst(); log("it spoke up, \(text.count) characters")
      if !open { bar.ui("reset") }
      bar.show(); open = true; away = false
      bar.ui("news", ["text": text]); say(text)
    }
  }

  // A taste of the voice you just picked.
  func sample() { stopSpeech(); speech = Voice.say("Howdy, I'm \(Settings.voice). All the tests passed, and nothing needs you.") { [self] _ in speech = nil } }
  // You picked another agent in the menu: where it left off.
  func meet(_ a: Agent) { guard Settings.speak, let hello = a.hello else { return }; stopSpeech(); speech = Voice.say(hello) { [self] _ in speech = nil } }
  private func say(_ text: String, then: String? = nil) {
    stopSpeech()
    speech = Voice.say(text, ended: { [self] _ in speech = nil; if let then { say(then) } else { bar.ui("spoken") } })
    bar.ui("speaking")
  }
  // A short line so a long wait isn't silent.
  private func fill(_ text: String) { guard Settings.fill else { return }; filler?.stop(); filler = Voice.say(text) { [self] _ in filler = nil } }
  private func stopSpeech() { speech?.stop(); speech = nil; filler?.stop(); filler = nil }
  func hush() { stopSpeech(); bar.ui("spoken") }

  // ---- going away ----

  // Ends the conversation; the next press starts a new one.
  func close() {
    gen += 1
    if talking { ears.cancel() }
    talking = false; finishing = false
    stopSpeech(); bridge?.stop(); bridge = nil
    keys.escape(on: false); bar.hide(); open = false; away = false
  }

  // The page has been quiet for a while: fade out, unless the bar is still in use. The next press brings it back as it was.
  private func putAway(typing: Bool) {
    guard open, !away else { return }
    if typing || bar.mouseOver || talking || bridge != nil || speech != nil { return bar.ui("rest", 2000) }
    let g = gen
    bar.ui("away")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.28) { [self] in
      guard g == gen, open else { return }
      away = true; bar.hide()
    }
  }
}
