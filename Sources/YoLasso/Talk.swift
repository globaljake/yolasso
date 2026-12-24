import AppKit
import AVFoundation

// The conversation. `gen` goes up on every press, send and close; anything that finishes later compares it and does
// nothing if it has moved on, so an earlier press can never act on a later one.
@MainActor final class Talk {
  let bar = Bar(), ears = Ears(), keys = Keys(), agents = Agents()
  private var gen = 0, open = false, away = false, finishing = false, clicked = false      // clicked: you're talking by a click on the lasso, not the key
  private var talking = false { didSet { if talking != oldValue { bar.listening(talking); if !talking { handsFree = false } } } }
  private var handsFree = false { didSet { if handsFree != oldValue { bar.handsFree(handsFree) } } }      // a double tap: talking without holding
  private var typing = false            // the bar is opened for typing, and has the keyboard
  private var warm: (words: String, live: Bool)?      // the microphone is open for a press that may still turn out to be a tap
  private var filler: Run?
  private var bridge: Run? { didSet { goQuiet(); showStatus() } }
  private var speech: Run? { didSet { goQuiet(); if (speech == nil) != (oldValue == nil) { speaker() } } }
  // An agent turned talk back off for you: that happens once its reply is over and has been read out.
  private var quiet = false
  private func goQuiet() { if quiet, bridge == nil, speech == nil { quiet = false; Settings.talkBack = false; speaker() } }
  // The speaker in the bar: talk back on or off, purple while this Mac reads something out loud.
  private func speaker() { bar.ui("speaker", ["on": Settings.talkBack, "speaking": speech != nil]) }
  var agentsMenu: () -> NSMenu? = { nil }      // all agents to pick from, as in the lasso menu (Menu.swift)
  var demo: URL?                      // a wav instead of the microphone, and nothing is sent

  var deaf = false                    // the setup window is on a screen where the talk key shouldn't listen
  var tryOut: ((String) -> Void)?     // the setup window is trying the key: words go there, not to an agent

  var isUp: Bool { open && !away }
  var isSpeaking: Bool { speech != nil }

  init() {
    ears.load(Paths.model())
    agents.changed = { [self] in
      bar.ui("who", ["name": agents.target?.name ?? "no agent"])
      if typing { showAgents() }
      follow()      // from the start (0.8.6): the bar opens with its messages at once, and comes up when it needs you; you may have picked another one on your phone
    }
    agents.refresh()
    bar.swipedAway = { [self] in log("swiped away"); close() }
    bar.dropped = { [self] in attach($0) }
    bar.lostKeyboard = { [self] in if typing { closeTyping() } }      // a click somewhere else
    bar.orbClicked = { [self] in if typing { closeTyping() } else if talking { release() } else if tryOut == nil { openToType() } }      // the Orb's dot: as a tap of the talk key
    bar.message = { [self] b in
      if b["close"] != nil { close() }
      if b["opened"] != nil { watchOpen() }
      if b["escape"] != nil { escape() }
      if b["talk"] != nil { if talking { release() } else { press(); clicked = talking } }      // the lasso: click to talk, click to send
      if b["rest"] != nil { putAway(typing: b["focused"] as? Bool ?? false) }
      if b["agents"] != nil, let x = b["right"] as? Double, let y = b["bottom"] as? Double { RunLoop.main.perform { MainActor.assumeIsolated { self.agentsMenu().map { self.bar.open($0, right: x, bottom: y) } } } }      // after the page is done with the click; not in the main queue, which would stand still while the menu is open
      if let s = b["link"] as? String, let url = Talk.web(s) { browse(url) }
      if let text = b["menu"] as? String, let x = b["x"] as? Double, let y = b["y"] as? Double { let m = copyMenu(text, b["url"] as? String ?? ""); RunLoop.main.perform { MainActor.assumeIsolated { self.bar.open(m, right: x + m.size.width, bottom: y) } } }
      if let words = b["copy"] as? String { copy(words) }      // ⌘C
      if b["talkBack"] != nil { talkBack(!Settings.talkBack) }      // the speaker in the bar
      if let text = b["again"] as? String { again(text) }
      if let words = b["submit"] as? String, !words.isEmpty || !files.isEmpty, !talking { send(words) }
      if let t = b["pick"] as? String, let a = agents.list.first(where: { $0.terminal == t }) { choose(a) }      // the @ list
      if let c = b["command"] as? [String: Any] { command(c) }      // the / list
      if let a = b["answer"] as? [String: Any], let id = a["id"] as? String, let ans = a["answers"] as? [[String: Any]] { answer(id, ans) }
      if let id = b["unattach"] as? String { files.removeAll { $0["id"] as? String == id }; showFiles() }
      if b["sendFiles"] != nil, !talking, !files.isEmpty { bar.value { [self] typed in send(typed.trimmingCharacters(in: .whitespacesAndNewlines)) } }      // with anything you typed
    }
  }

  // Links in a message, and copying one.
  var browse: (URL) -> Void = { NSWorkspace.shared.open($0) }, copy: (String) -> Void = { NSPasteboard.general.clearContents(); NSPasteboard.general.setString($0, forType: .string) }
  static func web(_ s: String) -> URL? { URL(string: s).flatMap { ["http", "https"].contains($0.scheme?.lowercased()) && $0.host?.isEmpty == false ? $0 : nil } }
  private final class Item: NSMenuItem {
    var run: () -> Void = {}
    convenience init(_ title: String, _ run: @escaping () -> Void) { self.init(title: title, action: #selector(go), keyEquivalent: ""); target = self; self.run = run }
    @objc func go() { run() }
  }
  func copyMenu(_ text: String, _ link: String) -> NSMenu {
    let m = NSMenu(); m.addItem(Item("Copy") { [self] in copy(text) })
    if let url = Talk.web(link) { m.addItem(Item("Copy Link") { [self] in copy(link) }); m.addItem(Item("Open Link") { [self] in browse(url) }) }
    return m
  }

  func listenForKeys() {
    keys.gesture = { [self] in key($0) }; keys.escape = { [self] in escape() }
    keys.busy = { [self] in talking && !finishing }
    keys.start()
    log("started: key \(Settings.key.rawValue), accessibility \(AXIsProcessTrusted()), microphone \(AVCaptureDevice.authorizationStatus(for: .audio) == .authorized)")
    if AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined { AVCaptureDevice.requestAccess(for: .audio) { ok in log("microphone allowed: \(ok)") } }
    // The screen locks, the Mac sleeps or you switch user mid-talk: the microphone closes and the Orb's glow goes, instead of
    // waiting for a key-up that may never come. Words already on their way (finishing) still go.
    let away = { [weak self] (_: Notification) in MainActor.assumeIsolated { guard let self, self.talking, !self.finishing else { return }; log("talk stopped: screen locked"); self.cancel() } }
    DistributedNotificationCenter.default().addObserver(forName: .init("com.apple.screenIsLocked"), object: nil, queue: .main, using: away)
    for n in [NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.screensDidSleepNotification, NSWorkspace.willSleepNotification] {
      NSWorkspace.shared.notificationCenter.addObserver(forName: n, object: nil, queue: .main, using: away)
    }
    guard !AXIsProcessTrusted() else { return }
    AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
    Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] t in   // key watching starts working only once allowed, so start it again then
      guard AXIsProcessTrusted() else { return }
      t.invalidate(); MainActor.assumeIsolated { self?.keys.restart() }; log("accessibility allowed")
    }
  }

  func keyChanged() { bar.ui("hint", ["hint": Bar.hint, "key": Settings.key.title]); bar.keyChanged() }
  // The quick bar's style (Settings > General): at once, also in the middle of something.
  func style(_ s: String) { Settings.style = s; bar.style = Settings.style; log("style: \(bar.style)") }
  // How it is, for the Orb's dot at rest: it needs you, it's working (on your words, or after its answer), or nothing.
  private func showStatus() {
    bar.status(asking != nil || work?["needs"] as? Bool == true ? "needs" : bridge != nil || work?["working"] as? Bool == true ? "working" : "idle")
  }

  // ---- you ----

  private func appear() {
    stopSpeech()
    if open { bar.ui("listen") } else { bar.ui("reset"); shown = nil }
    bar.show(); open = true; away = false
    sync(); agents.changed(); agents.refresh()
  }

  func press() {
    guard !talking, !deaf else { return }
    gen += 1; let g = gen
    let fresh = !open
    talking = true; finishing = false; clicked = false; wasFresh = fresh; pressed = Date()
    appear()
    keys.escape(on: true)
    // The start sound before the microphone opens, and what it hears while that plays is left out.
    Sounds.play(.start)
    ears.start(file: demo, quiet: demo == nil && Settings.sounds ? Sounds.length : 0, heard: { [self] in bar.ui("live"); log("listening") },
               words: { [self] w in if g == gen { bar.ui("words", w) } },
               failed: { [self] why in if g == gen { deafened(why) } },
               level: { [self] v in if g == gen, talking { bar.level(v) } })
  }
  private func deafened(_ why: String) {
    log("ears: \(why)"); talking = false; finishing = false; keys.escape(on: asking != nil); Sounds.play(.error)
    bar.ui("idle"); bar.ui("event", ["ev": "error", "text": why])
  }

  // ---- the talk key (Gesture.swift): hold to talk, tap twice for hands-free, tap once to type ----

  private func key(_ o: Gesture.Out) {
    switch o {
    case .warm: warmUp()
    case .talk: if warm != nil { talkNow() } else { press() }
    case .handsFree: if warm != nil { talkNow() } else { press() }; if talking { clicked = true; handsFree = true }      // clicked: not held, so a shortcut doesn't undo it
    case .send: release()
    case .cancel: if warm != nil { cool() } else { neverMind() }
    case .tap: if typing { closeTyping() } else if !talking, tryOut == nil { openToType(warm: true) }      // at once; a second press soon after makes it listen
    }
  }
  // The microphone opens at the press, unheard and unseen, so a hold doesn't wait for it. A tap drops what it heard.
  private func warmUp() {
    guard !talking, !deaf, demo == nil, warm == nil else { return }
    warm = ("", false)
    ears.start(quiet: 0, heard: { [self] in if warm != nil { warm?.live = true } else if talking { bar.ui("live") } },
               words: { [self] w in if warm != nil { warm?.words = w } else if talking { bar.ui("words", w) } },
               failed: { [self] why in if warm != nil { warm = nil; log("ears, warm: \(why)") } else if talking { deafened(why) } },
               level: { [self] v in if talking { bar.level(v) } })
  }
  private func cool() { guard warm != nil else { return }; warm = nil; ears.cancel() }
  // It's talking after all: as press(), with the microphone already open. The start sound now, heard as silence.
  private func talkNow() {
    guard let w = warm else { return }
    warm = nil; gen += 1
    talking = true; finishing = false; clicked = false; wasFresh = !open; pressed = Date()
    appear(); keys.escape(on: true)
    Sounds.play(.start); if Settings.sounds { ears.hush(Sounds.length) }
    if w.live { bar.ui("live") }; if !w.words.isEmpty { bar.ui("words", w.words) }
  }
  private var typeInfo: [String: Any] { ["key": Settings.key.title, "name": agents.target?.name ?? ""] }
  private var wasFresh = false, pressed = Date.distantPast

  func release() {
    guard talking, !finishing else { return }
    finishing = true
    let g = gen, tap = !clicked && pressed.timeIntervalSinceNow > -1.2      // too short to say anything: they may not know to hold it
    ears.finish { [self] words in
      guard g == gen else { return }
      talking = false; finishing = false; keys.escape(on: asking != nil)
      bar.ui("words", words)
      bar.value { [self] all in   // with anything you had typed before talking
        guard g == gen else { return }
        let all = all.trimmingCharacters(in: .whitespacesAndNewlines)
        if all.isEmpty { log("nothing heard"); Sounds.play(.back); bar.ui("idle", tap ? ["tap": "Keep holding \(Settings.key.title) while you talk"] : nil); tryOut?("") } else { send(all) }
      }
    }
  }

  // The talk key was part of a shortcut: undo the press. If a click started this, the key has nothing to undo.
  private func neverMind() {
    guard talking, !clicked else { return }
    if wasFresh { close() } else { cancel() }
  }
  private func cancel() {
    gen += 1; if talking { ears.cancel(); Sounds.play(.back) }; keys.reset()
    talking = false; finishing = false; keys.escape(on: asking != nil); bar.ui("idle", ["stopped": true])
  }
  // Esc closes the bar, but not an open conversation: there it drops what you were saying. Typing, it drops your words, then closes.
  private func escape() {
    if !bar.selected.isEmpty { bar.unselect() } else if typing, talking { cancel() } else if typing { closeTyping() }
    else if asking != nil, !talking { close() }      // the question it came up for: Esc puts it away
    else if bar.opened { cancel(); bar.giveKeyboardBack() } else { close() }
  }

  // ---- the bar opened for typing: it has the keyboard, and your app stays in front ----

  func openToType(warm keep: Bool = false) {
    if !keep { cool() }; gen += 1; appear(); typing = true; bar.ui("type", typeInfo); bar.takeKeyboard()
    showAgents(); quickFor = nil; lookQuick()
  }
  // Esc, a tap of the talk key, or a click somewhere else. A reply on its way stays in sight, and the bar fades as always.
  func closeTyping() {
    guard typing else { return }
    typing = false; bar.ui("untype"); bar.giveKeyboardBack()
    if asking != nil { bar.ui("asking", true) }      // it's still asking
    if bridge == nil, !talking, files.isEmpty, asking == nil { close() } else { bar.ui("rest", 2000) }
  }
  // The @ list: every agent, how it's doing, and where.
  private func showAgents() {
    bar.ui("agents", ["current": agents.target?.terminal ?? "", "list": agents.list.map { ["terminal": $0.terminal, "name": $0.name, "status": $0.status ?? "", "place": $0.place, "app": $0.app ?? "", "machine": $0.machine ?? ""] }])
    if agents.target?.terminal != quickFor { lookQuick() }
  }
  // The / list for the agent you're with, and what it's asking you, if anything (helpers/quick.mjs, as the phone's /skills and /prompt).
  private var quickFor: String?, skills: [String: [[String: Any]]] = [:]
  private func lookQuick() {
    guard typing, let a = agents.target else { return }
    let t = a.terminal; quickFor = t
    if let l = skills[t] { bar.ui("skills", ["of": t, "list": l]) }
    quick(["skills", t]) { [self] r in let l = r["skills"] as? [[String: Any]] ?? []; skills[t] = l; if quickFor == t { bar.ui("skills", ["of": t, "list": l]) } }
    if a.status == "blocked" { quick(["prompt", t]) { [self] r in if quickFor == t { bar.ui("ask", r) } } } else { bar.ui("ask", ["kind": "none"]) }
  }
  private func quick(_ args: [String], _ got: @escaping ([String: Any]) -> Void) {
    var out = ""
    _ = Run(Paths.node, [Paths.helper("quick.mjs")] + args, line: { out += $0 }, ended: { _ in
      got((try? JSONSerialization.jsonObject(with: Data(out.utf8))) as? [String: Any] ?? ["ok": false, "why": "No answer from the agent"])
    })
  }
  private func json(_ v: Any) -> String { (try? JSONSerialization.data(withJSONObject: v)).map { String(decoding: $0, as: UTF8.self) } ?? "{}" }
  // Stop, /compact, /clear or a skill, typed into the agent's terminal.
  private func command(_ c: [String: Any]) {
    guard let t = agents.target?.terminal else { return }
    quick(["command", t, json(c)]) { [self] r in
      bar.ui("note", r["ok"] as? Bool == true ? ["text": (c["action"] as? String == "stop" ? "Stopped" : "Sent \(r["sent"] as? String ?? "")")] : ["text": r["why"] as? String ?? "That didn't go", "bad": true])
    }
  }
  // Your answer to what it's asking: [{pick}] or [{text}].
  private func answer(_ id: String, _ answers: [[String: Any]]) {
    guard let t = agents.target?.terminal else { return }
    Sounds.play(.send)
    quick(["answer", t, id, json(answers)]) { [self] r in
      if r["ok"] as? Bool == true {
        let next = r["prompt"] as? [String: Any] ?? ["kind": "none"]; bar.ui("ask", next); bar.ui("note", ["text": "Answered"])
        if next["kind"] as? String ?? "none" == "none" { settleAsk() } else if asking != nil { asking = next["id"] as? String ?? asking }
      }
      else { Sounds.play(.error); bar.ui("note", ["text": r["why"] as? String ?? "That didn't go", "bad": true]); if let p = r["prompt"] as? [String: Any] { bar.ui("ask", p) } }
    }
  }

  // ---- the agent ----

  private func send(_ words: String) {
    // Your words are on their way: the send sound, now that the microphone is closed.
    if let tryOut {
      gen += 1; Sounds.play(.send); bar.ui("you", ["text": words]); bar.giveKeyboardBack()
      bar.ui("event", ["ev": "text", "text": "Got it. That's all there is to it."]); bar.ui("event", ["ev": "done"])
      return tryOut(words)
    }
    guard let to = agents.target else { Sounds.play(.error); return bar.ui("event", ["ev": "error", "text": "No agent to talk to"]) }
    gen += 1; let g = gen; Sounds.play(.send)
    stopSpeech(); bridge?.stop(); bridge = nil
    if let shown, !shown.hasPrefix(to.terminal + " ") { bar.ui("reset"); self.shown = nil }      // you were moved, and cut in before the bar followed
    shown = shown ?? to.terminal + " "
    let sending = files; files = []; showFiles()
    bar.ui("you", ["text": words, "of": shown!, "files": sending]); if !typing { bar.giveKeyboardBack() }      // typing: you may say more
    if demo != nil { return }
    log("send to \(to.terminal), \(words.count) characters, \(sending.count) files")
    if !Settings.hinted { Settings.hinted = true; keyChanged() }      // the first-run hint has done its job
    Settings.last = "mac"; follow()
    var last: String?, moved = false, ended = false, filled = Date(), n = 0
    let ids = sending.compactMap { $0["id"] as? String }      // as the server passes the phone's: bridge.mjs makes the "(Attached: …)" line
    bridge = Run(Paths.node, [Paths.helper("bridge.mjs"), to.terminal, words] + (ids.isEmpty ? [] : ["--files=" + ids.joined(separator: ",")]), line: { [self] s in
      guard let e = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any], let ev = e["ev"] as? String, !moved || ev == "set" else { return }
      // The agent moved you to another one: you're there at once, and only then it speaks. The reply itself stays with the one you left.
      if ev == "switch", let to = e["to"] as? [String: Any], let t = to["terminal"] as? String, let name = to["name"] as? String {
        let a = Agent(terminal: t, name: name, app: to["app"] as? String, machine: to["machine"] as? String, space: to["space"] as? String)
        moved = true; bridge = nil; return move(to: a, hello: onMac && g == gen && !talking ? to["hello"] as? String : nil)
      }
      bar.ui("event", e)
      switch ev {
      case "queued" where !talking && onMac: filled = Date(); fill("Got it. I'll get to that right after what I'm doing.", of: to.terminal)
      case "thinking", "tool":
        if onMac, !talking, filled.timeIntervalSinceNow < -12 {
          filled = Date(); n += 1
          fill(["Still working on it.", "Still on it, almost there.", "Hang on, still going."][n % 3], of: to.terminal)
        }
      case "text": last = e["text"] as? String
      // The agent changed a setting.
      case "set":
        switch e["what"] as? String {
        case "conversation": if let on = e["to"] as? Bool { if on { talkBack(true) } else { quiet = true; goQuiet() } }      // talk back, by its first name (chats.mjs)
        case "updates": if let on = e["to"] as? Bool { Settings.fill = on }
        default: break
        }
      case "done", "error":
        ended = true
        // Only for the conversation you're still in: not one you've since left, or while you talk. A reply not if you've since talked on your phone.
        if g == gen, !talking, agents.target?.terminal == to.terminal, ev == "error" || onMac { Sounds.play(ev == "done" ? .reply : .error) }
        if ev == "done", onMac, let last, g == gen, !talking { say(last, of: to.terminal) }
      default: break
      }
    }, ended: { [self] code in
      if moved { return }
      bridge = nil; sync()
      if !ended { if g == gen, !talking { Sounds.play(.error) }; bar.ui("event", ["ev": "error", "text": "The message was cut off (\(code))"]) }
    })
  }

  // ---- files you dropped on the bar or the menu-bar icon: they go with what you say next ----

  private var files: [[String: Any]] = []      // {id, name, kind, type, size}: copies in the attachments folder (files.mjs), as if from the phone
  func attach(_ urls: [URL]) {
    guard tryOut == nil, !urls.isEmpty else { return }
    if !open { bar.ui("reset"); shown = nil; bar.show(); open = true; sync(); agents.changed(); bar.ui("idle", ["stopped": true]) } else if away { bar.show() }
    away = false
    _ = Run(Paths.node, [Paths.helper("files.mjs"), "add"] + urls.map(\.path), line: { [self] s in
      guard let f = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any] else { return }
      if let why = f["error"] as? String { return showFiles(note: "\(f["name"] as? String ?? "That"): \(why)") }
      if files.count >= 10 { return showFiles(note: "10 files at most") }
      files.append(f); showFiles()
    })
  }
  private func showFiles(note: String = "") { bar.ui("files", ["files": files, "hint": "Hold \(Settings.key.title) and say what to do with them", "note": note]) }

  // ---- the conversation in the agent's log: also what you said on your phone, and what it says later (a helper finished) ----

  private var follower: Run?, worker: Run?, followed: String?, news: [String] = []
  private var work: [String: Any]?      // is it still at it after its answer, and what it's doing (helpers/working.mjs), for the bar's working card
  private var chat: (of: String, items: [[String: Any]], said: String)?, shown: String?      // the newest, and the chat that's in the bar
  private func follow() {
    guard tryOut == nil, demo == nil, let t = agents.target?.terminal else { follower?.stop(); worker?.stop(); followed = nil; chat = nil; news = []; work = nil; return }
    guard followed != t else { return }
    let other = followed != nil
    follower?.stop(); worker?.stop(); followed = t; chat = nil; news = []; work = nil; bar.ui("work", ["working": false, "gone": true]); showStatus()
    if other, speech != nil { hush() }      // moved on your phone
    follower = Run(Paths.node, [Paths.helper("agents.mjs"), "follow", t], line: { [self] s in
      guard let m = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any] else { return }
      chat = (t + " " + (m["id"] as? String ?? ""), m["chat"] as? [[String: Any]] ?? [], m["said"] as? String ?? ""); used = Date()
      sync(); news += m["news"] as? [String] ?? []; greet(); tell()
    }, ended: { [self] _ in followed = nil })
    worker = Run(Paths.node, [Paths.helper("working.mjs"), t], line: { [self] s in
      guard followed == t, let m = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any] else { return }
      work = m; showWork(); showStatus(); needsYou(m["needs"] as? Bool == true, of: t)
    })
  }
  // ---- it needs you: the bar comes up by itself with its question, without the keyboard, and stays until it's answered or you
  // press Esc. A question you closed doesn't come back; the next one does. ----

  private var asking: String?, closedAsk: String?
  private func needsYou(_ on: Bool, of t: String) {
    guard on else { if asking != nil { settleAsk() }; return }
    guard asking == nil, tryOut == nil, demo == nil, !deaf, !talking, !typing, agents.target?.terminal == t else { return }
    quick(["prompt", t]) { [self] r in
      let kind = r["kind"] as? String ?? "none", id = r["id"] as? String ?? r["summary"] as? String ?? kind
      guard kind != "none", r["ok"] as? Bool != false, id != closedAsk, asking == nil, followed == t, agents.target?.terminal == t, !talking, !typing, tryOut == nil else { return }
      log("it needs you"); asking = id; showStatus()
      if !open { bar.ui("reset"); shown = nil }
      bar.show(); open = true; away = false; sync()
      bar.ui("ask", r); bar.ui("asking", true); keys.escape(on: true)
    }
  }
  // Answered, here or anywhere else: it goes, as a reply does.
  private func settleAsk() {
    guard asking != nil else { return }
    asking = nil; bar.ui("asking", false); showStatus()
    if !typing { bar.ui("ask", ["kind": "none"]) }
    if !talking { keys.escape(on: false) }
    if open, !typing, !talking { bar.ui("rest", 2000) }
  }

  // The working card, while no reply to you is on its way (then the bar has its dots). The bar shows it only after its answer.
  private func showWork() { guard open, bridge == nil, let work else { return }; bar.ui("work", work) }
  // Show it, unless a reply to you is on its way.
  private func sync() {
    guard open, bridge == nil, let chat else { return }
    shown = chat.of; bar.ui("chat", ["of": chat.of, "items": chat.items, "said": chat.said]); showWork()
  }
  // Read it out once you're not talking or typing, and no reply is on its way. Not if you've since moved to another agent,
  // or to your phone.
  private func tell() {
    guard !news.isEmpty else { return }
    guard onMac, agents.target?.terminal == followed else { news = []; return }
    let g = gen
    bar.value { [self] typed in
      guard g == gen, !news.isEmpty, !talking, bridge == nil, speech == nil, !bar.hasKeyboard, !open || typed.isEmpty else {
        return DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [self] in tell() }
      }
      let text = news.removeFirst(); log("it spoke up, \(text.count) characters")
      if !open { bar.ui("reset"); shown = nil }
      bar.show(); open = true; away = false
      sync(); Sounds.play(.reply); bar.ui("news", ["text": text]); say(text, of: followed)
      if !news.isEmpty { DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [self] in tell() } }
    }
  }

  private var onMac: Bool { Settings.last == "mac" }      // not if you've since talked on your phone: only the device you used last speaks
  // Nothing is being said anymore: the top line goes back, unless it's yours or a reply is on its way, and the bar catches up.
  private func spoken() { speech = nil; if !talking, bridge == nil { bar.ui("spoken") }; sync() }
  // A taste of a voice.
  func sample(_ voice: String) { guard !talking else { return }; stopSpeech(); sampling = voice; speech = Voice.say("Howdy, I'm \(voice). All the tests passed, and nothing needs you.", in: voice) { [self] _ in sampling = nil; spoken() } }
  private(set) var sampling: String?
  // Talk back off: replies are only shown. What's being read stops at once; a reply's speaker still reads it once more, as on the phone.
  func talkBack(_ on: Bool) { quiet = false; Settings.talkBack = on; if !on, speech != nil || filler != nil || greeting != nil { hush() }; speaker() }
  // You picked an agent in a menu. It may have gone while the menu was open.
  func choose(_ a: Agent) {
    guard agents.list.contains(where: { $0.terminal == a.terminal }) else {
      if isUp { Sounds.play(.error); bar.ui("event", ["ev": "error", "text": "\(a.name) isn’t there anymore. Pick another one."]) } else { NSSound.beep() }
      return
    }
    // As on the phone: you leave the room, and the agent you were with keeps working.
    if a.terminal != agents.target?.terminal { bridge?.stop(); bridge = nil }
    move(to: a, hello: talking ? nil : a.hello)
  }
  // You're with another agent: its name and its conversation first, then you hear who it is and what it said last. No hello: nothing is said.
  private func move(to a: Agent, hello: String?) {
    stopSpeech(); agents.pick(a)
    if open, let was = shown, !was.hasPrefix(a.terminal + " ") { shown = a.terminal + " "; bar.ui("chat", ["of": shown!, "items": []]) }
    spoken()
    guard let hello else { return }
    greeting = (hello, a.terminal); greet()
    // A slow computer: who it is, for now.
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [self] in
      guard let g = greeting, g == (hello, a.terminal), !hello.isEmpty else { return }
      say(hello, of: g.of); greeting = ("", g.of)
    }
  }
  private var greeting: (hello: String, of: String)?      // to say once its conversation is here
  private func greet() {
    guard let g = greeting, speech == nil, followed == g.of, let chat else { return }
    greeting = nil; news = []
    if open, chat.items.isEmpty, !chat.said.isEmpty { bar.ui("chat", ["of": chat.of, "items": [["kind": "say", "text": chat.said]]]) }      // you haven't talked with it here yet
    let text = [g.hello, chat.said].filter { !$0.isEmpty }.joined(separator: " "); if !text.isEmpty { say(text, of: g.of) }
  }
  // In the voice of the agent that says it.
  private func say(_ text: String, of agent: String?) {
    guard Settings.talkBack else { return }
    stopSpeech()
    speech = Voice.say(text, in: Voice.of(agent), ended: { [self] _ in speech = nil; bar.ui("spoken"); sync(); greet() })
    bar.ui("speaking")
  }
  // The speaker at the end of a reply: that reply once more, or '' to stop. While your words are on their way, the top line stays theirs.
  private func again(_ text: String) {
    if talking || text.isEmpty { stopSpeech(); bar.ui("again"); return spoken() }
    let agent = shown?.split(separator: " ").first.map(String.init) ?? agents.target?.terminal
    stopSpeech(tell: false); saying = true
    speech = Voice.say(text, in: Voice.of(agent)) { [self] _ in saying = false; bar.ui("again"); spoken() }
    if bridge == nil { bar.ui("speaking") }
  }
  private var saying = false
  // A short line so a long wait isn't silent.
  private func fill(_ text: String, of agent: String) { guard Settings.fill, Settings.talkBack else { return }; filler?.stop(); filler = Voice.say(text, in: Voice.of(agent)) { [self] _ in filler = nil } }
  private func stopSpeech(tell: Bool = true) { greeting = nil; sampling = nil; speech?.stop(); speech = nil; filler?.stop(); filler = nil; if saying, tell { bar.ui("again") }; saying = false }
  func hush() { stopSpeech(); spoken() }

  // ---- going away ----

  // Ends the conversation; the next press starts a new one.
  func close() {
    gen += 1; cool(); keys.reset()
    if typing { typing = false; bar.ui("untype"); bar.giveKeyboardBack() }
    if talking { ears.cancel(); Sounds.play(.back) }
    talking = false; finishing = false
    stopSpeech(); bridge?.stop(); bridge = nil
    if let a = asking { closedAsk = a; asking = nil; bar.ui("asking", false); showStatus() }      // closed: that question doesn't come back
    keys.escape(on: false); bar.hide(); open = false; away = false
    files = []; showFiles()      // the x is "never mind" for them too
  }

  private var inUse: Bool { bar.menuOpen || bar.dragging || !files.isEmpty || (!bar.selected.isEmpty && bar.hasKeyboard) || bar.mouseOver || talking || bridge != nil || speech != nil || filler != nil || greeting != nil || asking != nil }

  // An open conversation that nothing has happened with for a while goes back to a glance, which then fades out as always.
  var openFor = 15.0
  private var used = Date(), watching: Timer?
  private func watchOpen() {
    used = Date(); watching?.invalidate()
    let t = Timer(timeInterval: min(0.5, openFor / 10), repeats: true) { [weak self] t in MainActor.assumeIsolated {
      guard let self, self.bar.opened else { return t.invalidate() }
      if self.inUse || self.bar.hasKeyboard { self.used = Date() }
      if -self.used.timeIntervalSinceNow >= self.openFor { self.bar.shrink(); t.invalidate() }
    } }
    RunLoop.main.add(t, forMode: .common); watching = t
  }

  // The page has been quiet for a while: fade out, unless the bar is still in use. The next press brings it back as it was.
  private func putAway(typing: Bool) {
    guard open, !away, !bar.opened else { return }      // an open conversation first becomes a glance again (below)
    if typing || inUse { return bar.ui("rest", 2000) }
    let g = gen
    bar.ui("away")
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.28) { [self] in
      guard g == gen, open, !bar.opened else { return }
      if inUse { return bar.ui("rest", 2000) }      // your mouse came back, or it spoke up: so does the bar
      away = true; bar.hide()
    }
  }
}
