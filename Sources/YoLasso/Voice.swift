import Foundation

// The voice that reads replies (helpers/voice.mjs, with Phonon), and the skill that teaches
// Claude Code to answer out loud. Other agents get a short note along with your words instead.
@MainActor enum Voice {
  static let all: [(name: String, about: String)] = [
    ("Harper", "Clear and steady"), ("Juniper", "Clear and steady"), ("Delia", "Woman, American"), ("Zoey", "Woman, American"),
    ("Marlowe", "Woman, American"), ("Maeve", "Woman, British"), ("Easton", "Man, American"), ("Miles", "Man, American"),
  ]
  static func pick(_ name: String) { Settings.voice = name }
  static func say(_ text: String, ended: @escaping (Int32) -> Void = { _ in }) -> Run { Run(Paths.node, [Paths.helper("voice.mjs"), Settings.voice, text], ended: ended) }

  // ---- the skill: one file in the folders agents read skills from ----

  // Put there in setup, and kept up to date with the app: for Claude Code, and in the folder that Codex, Gemini, Pi, Qwen and
  // others share. A file with that name that isn't ours stays as it is.
  static func teach() {
    let mark = "-lasso; the app replaces this file"
    guard let ours = try? String(contentsOfFile: Paths.helper("skill/SKILL.md"), encoding: .utf8) else { return }
    let has = { FileManager.default.fileExists(atPath: Paths.home + "/" + $0) }
    let homes = (has(".claude") ? [".claude"] : []) + ([".agents", ".codex", ".gemini", ".pi", ".qwen", ".config/opencode"].contains(where: has) ? [".agents"] : [])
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
