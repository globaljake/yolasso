import Foundation

// The voice that reads replies (helpers/voice.mjs, with Phonon), and the skill that teaches
// Claude Code to answer out loud. Other agents get a short note along with your words instead.
@MainActor enum Voice {
  struct One: Codable, Equatable { var name: String, about: String }
  // Phonon's English voices. The first eight come with the app; the others can be added.
  static let catalog: [One] = (try? Data(contentsOf: URL(fileURLWithPath: Paths.helper("catalog.json")))).flatMap { try? JSONDecoder().decode([One].self, from: $0) } ?? []
  static let ours = files(Paths.helper("voice/voices"))
  static var added: Set<String> { files(added("")) }
  private static func files(_ folder: String) -> Set<String> { Set(((try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []).filter { $0.hasSuffix(".safetensors") }.map { String($0.dropLast(12)) }) }
  private static func added(_ name: String) -> String { Paths.data + "/voices" + (name.isEmpty ? "" : "/\(name).safetensors") }
  private static func trying(_ name: String) -> String { Paths.data + "/trying" + (name.isEmpty ? "" : "/\(name).safetensors") }
  static var all: [One] { let have = ours.union(added), known = catalog.filter { have.contains($0.name) }; return known + have.subtracting(known.map(\.name)).sorted().map { One(name: $0, about: "Yours") } }
  static func say(_ text: String, in voice: String, ended: @escaping (Int32) -> Void = { _ in }) -> Run { Run(Paths.node, [Paths.helper("voice.mjs"), voice, text], ended: ended) }

  // ---- who has which: the files `voice` (the default) and `voices.json` (an agent's own), as voices.mjs explains ----

  private struct Pane: Codable { var chat: String, run: Int? }
  private struct Own: Codable { var chats: [String: String] = [:], panes: [String: Pane] = [:] }
  private static let file = URL(fileURLWithPath: Paths.data + "/voices.json")
  private static var owns: Own {
    get { (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Own.self, from: $0) } ?? Own() }
    set { try? JSONEncoder().encode(newValue).write(to: file, options: .atomic) }
  }
  private static func here(_ name: String?) -> String? { name.flatMap { ours.contains($0) || added.contains($0) ? $0 : nil } }      // not one you've since removed
  static var standard: String { here(Settings.voice) ?? "Harper" }
  static func own(_ terminal: String?) -> String? { let o = owns; return terminal.flatMap { here(o.chats[o.panes[$0]?.chat ?? $0]) } }
  static func owned(_ terminals: [String]) -> [String: String] { let o = owns; return terminals.reduce(into: [:]) { $0[$1] = here(o.chats[o.panes[$1]?.chat ?? $1]) } }
  static func of(_ terminal: String?) -> String { own(terminal) ?? standard }
  // This agent's own voice from now on; nil: the default again.
  static func pick(_ name: String?, for terminal: String) {
    var o = owns; let pane = o.panes[terminal] ?? Pane(chat: terminal, run: nil), key = pane.chat
    o.chats[key] = name; o.panes[terminal] = name == nil ? nil : pane; owns = o
  }

  // ---- more voices ----

  // Downloads one to try, unless it's here. ok: false when that didn't work, like when you're offline.
  static func fetch(_ name: String, then: @escaping (Bool) -> Void) {
    if here(name) != nil || FileManager.default.fileExists(atPath: trying(name)) { return then(true) }
    _ = Run(Paths.node, [Paths.helper("voices.mjs"), "get", name], ended: { then($0 == 0) })
  }
  static func add(_ name: String) {
    try? FileManager.default.createDirectory(atPath: added(""), withIntermediateDirectories: true)
    try? FileManager.default.moveItem(atPath: trying(name), toPath: added(name))
  }
  static func remove(_ name: String) { try? FileManager.default.removeItem(atPath: added(name)) }
  static func doneTrying() { try? FileManager.default.removeItem(atPath: trying("")) }

  // ---- the skill: one file in the folders agents read skills from ----

  // Our skill as a command, for the agents that need a command file (helpers/chats.mjs COMMANDS): its folder, which says the agent
  // is here, then the file and what's in it, the skill's text and what you said. The same as server/page.mjs.
  static func commands(_ skill: String) -> [(home: String, file: String, text: String)] {
    var body = skill
    if body.hasPrefix("---\n"), let end = body.range(of: "\n---\n", range: body.index(body.startIndex, offsetBy: 3)..<body.endIndex) { body = String(body[end.upperBound...]) }
    body = body.trimmingCharacters(in: .whitespacesAndNewlines)
    let about = "Talking out loud with the user, through the Yo Lasso app"
    return [
      (".gemini", ".gemini/commands/yolasso/converse.toml", "# installed by yo-lasso; the app replaces this file when it updates\ndescription = \"\(about)\"\nprompt = '''\n\(body.replacingOccurrences(of: "/yolasso-converse", with: "/yolasso:converse"))\n\nWhat they said: {{args}}\n'''\n"),
      (".config/opencode", ".config/opencode/commands/yolasso-converse.md", "---\ndescription: \(about)\n---\n\(body)\n\nWhat they said: $ARGUMENTS\n"),
    ]
  }

  // Claude Code gets two skills: start-yolasso-converse, the whole skill, which comes with the first thing you say in a chat (and
  // again after it's compacted), and yolasso-converse, a short reminder of it for the rest (helpers/skill/brief.md). Other agents
  // get the whole skill as yolasso-converse. The same as server/page.mjs. -> (folder under ~/.claude/skills, text)
  static let startAbout = "Talking out loud with the user through the Yo Lasso app, the full rules. Use when a message starts with /start-yolasso-converse, or for a short spoken catch-up."
  static func claudeSkills(_ skill: String, _ brief: String) -> [(folder: String, text: String)] {
    var start = skill
    if let r = start.range(of: "(?m)^name: yolasso-converse$", options: .regularExpression) { start.replaceSubrange(r, with: "name: start-yolasso-converse") }
    if let r = start.range(of: "(?m)^description: .*$", options: .regularExpression) { start.replaceSubrange(r, with: "description: " + startAbout) }
    return [("start-yolasso-converse", start), ("yolasso-converse", brief)]
  }

  // Put there in setup, and kept up to date with the app: for Claude Code, in the folder that Codex, Gemini, Pi, omp, Qwen, Kimi
  // and others share, and a command file for Gemini and OpenCode. A file with that name that isn't ours stays as it is.
  static func teach() {
    let mark = "-lasso; the app replaces this file"
    guard let ours = try? String(contentsOfFile: Paths.helper("skill/SKILL.md"), encoding: .utf8) else { return }
    let has = { FileManager.default.fileExists(atPath: Paths.home + "/" + $0) }
    for c in commands(ours) where has(c.home) {
      let file = Paths.home + "/" + c.file, now = try? String(contentsOfFile: file, encoding: .utf8)
      guard now?.contains(mark) ?? true, now != c.text else { continue }
      try? FileManager.default.createDirectory(atPath: (file as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
      try? c.text.write(toFile: file, atomically: true, encoding: .utf8)
      log("command: ~/\(c.file)")
    }
    let homes = (has(".claude") ? [".claude"] : []) + ([".agents", ".codex", ".gemini", ".pi", ".omp", ".qwen", ".kimi-code", ".config/opencode"].contains(where: has) ? [".agents"] : [])
    for h in homes {
      // Its name until 2026-12-19: goes away, if it's ours and nothing else was put in the folder.
      let old = Paths.home + "/\(h)/skills/lasso-converse"
      if (try? FileManager.default.contentsOfDirectory(atPath: old)) == ["SKILL.md"], let s = try? String(contentsOfFile: old + "/SKILL.md", encoding: .utf8), s.contains(mark) { try? FileManager.default.removeItem(atPath: old) }
      var put: [(folder: String, text: String)] = [("yolasso-converse", ours)]
      if h == ".claude" {
        guard let brief = try? String(contentsOfFile: Paths.helper("skill/brief.md"), encoding: .utf8) else { continue }
        put = claudeSkills(ours, brief)
        // The live call's skill (helpers/skill/live.md): "/yolasso-live <words>" in a call (helpers/bridge.mjs). The same as server/page.mjs.
        if let live = try? String(contentsOfFile: Paths.helper("skill/live.md"), encoding: .utf8) { put.append(("yolasso-live", live)) }
      }
      for (name, text) in put {
        let folder = Paths.home + "/\(h)/skills/\(name)", file = folder + "/SKILL.md", now = try? String(contentsOfFile: file, encoding: .utf8)
        guard now?.contains(mark) ?? true, now != text else { continue }
        try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
        try? text.write(toFile: file, atomically: true, encoding: .utf8)
        log("skill: \(name) in ~/\(h)")
      }
    }
    // The live call's tools (helpers/mcp.mjs: look, watch, listen) for Claude Code, at user scope, once. In the background: Claude
    // Code's command can take a few seconds. The key stays in its file; only where it is goes in Claude Code's settings.
    if has(".claude") { _ = Run(Paths.node, [Paths.helper("mcp.mjs"), "register", "--port", String(Phone.port), "--key", Paths.data + "/phone.key"], line: { if $0 != "same" { log("live call tools for Claude Code: \($0)") } }) }
  }
}
