import Foundation

// The voice that reads replies (helpers/voice.mjs, with Phonon), and the skill that teaches
// Claude Code to answer out loud. Other agents get a short note along with your words instead.
@MainActor enum Voice {
  static let all: [(name: String, about: String)] = [
    ("Harper", "Clear and steady"), ("Juniper", "Clear and steady"), ("Delia", "Woman, American"), ("Zoey", "Woman, American"),
    ("Marlowe", "Woman, American"), ("Maeve", "Woman, British"), ("Easton", "Man, American"), ("Miles", "Man, American"),
  ]
  static func pick(_ name: String) { Settings.voice = name; share() }
  // The phone page's server reads the choice from this file.
  static func share() { try? Settings.voice.write(toFile: Paths.data + "/voice", atomically: true, encoding: .utf8) }
  static func say(_ text: String, ended: @escaping (Int32) -> Void = { _ in }) -> Run { Run(Paths.node, [Paths.helper("voice.mjs"), Settings.voice, text], ended: ended) }

  // ---- the skill: one file in the folders agents read skills from ----

  // Put there in setup, and kept up to date with the app: for Claude Code, and in the folder that Codex, Gemini, Pi, Qwen and
  // others share. A file with that name that isn't ours stays as it is.
  static func teach() {
    guard let ours = try? String(contentsOfFile: Paths.helper("skill/SKILL.md"), encoding: .utf8) else { return }
    let has = { FileManager.default.fileExists(atPath: Paths.home + "/" + $0) }
    let homes = (has(".claude") ? [".claude"] : []) + ([".agents", ".codex", ".gemini", ".pi", ".qwen", ".config/opencode"].contains(where: has) ? [".agents"] : [])
    for h in homes {
      let folder = Paths.home + "/\(h)/skills/lasso-converse", file = folder + "/SKILL.md", now = try? String(contentsOfFile: file, encoding: .utf8)
      guard now?.contains("herd-lasso") ?? true, now != ours else { continue }
      try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
      try? ours.write(toFile: file, atomically: true, encoding: .utf8)
      log("skill: in ~/\(h)")
    }
  }
}
