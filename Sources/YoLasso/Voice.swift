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

  // Put there in setup, and kept up to date with the app: for Claude Code, and in the folder that Codex, Gemini, Pi, omp, Qwen and
  // others share. A file with that name that isn't ours stays as it is.
  static func teach() {
    let mark = "-lasso; the app replaces this file"
    guard let ours = try? String(contentsOfFile: Paths.helper("skill/SKILL.md"), encoding: .utf8) else { return }
    let has = { FileManager.default.fileExists(atPath: Paths.home + "/" + $0) }
    let homes = (has(".claude") ? [".claude"] : []) + ([".agents", ".codex", ".gemini", ".pi", ".omp", ".qwen", ".config/opencode"].contains(where: has) ? [".agents"] : [])
    for h in homes {
      // Its name until 2026-12-19: goes away, if it's ours and nothing else was put in the folder.
      let old = Paths.home + "/\(h)/skills/lasso-converse"
      if (try? FileManager.default.contentsOfDirectory(atPath: old)) == ["SKILL.md"], let s = try? String(contentsOfFile: old + "/SKILL.md", encoding: .utf8), s.contains(mark) { try? FileManager.default.removeItem(atPath: old) }
      let folder = Paths.home + "/\(h)/skills/yolasso-converse", file = folder + "/SKILL.md", now = try? String(contentsOfFile: file, encoding: .utf8)
      guard now?.contains(mark) ?? true, now != ours else { continue }
      try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
      try? ours.write(toFile: file, atomically: true, encoding: .utf8)
      log("skill: in ~/\(h)")
    }
  }
}
