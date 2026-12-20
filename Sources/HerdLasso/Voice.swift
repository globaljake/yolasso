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

  // ---- the skill: one file in Claude Code's own folder, put there only when you say so ----

  private static let folder = Paths.home + "/.claude/skills/lasso", file = folder + "/SKILL.md"
  private static var theirs: String? { try? String(contentsOfFile: file, encoding: .utf8) }
  static var hasClaude: Bool { FileManager.default.fileExists(atPath: Paths.home + "/.claude") }
  static var taught: Bool { theirs?.contains("herd-lasso") ?? false }
  static var blocked: Bool { theirs != nil && !taught }          // you have a /lasso skill of your own: leave it alone
  static func teach(_ on: Bool) {
    guard !blocked else { return }
    if on {
      try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
      if let ours = try? String(contentsOfFile: Paths.helper("skill/SKILL.md"), encoding: .utf8), ours != theirs { try? ours.write(toFile: file, atomically: true, encoding: .utf8) }
    } else if taught {
      try? FileManager.default.removeItem(atPath: file); rmdir(folder)      // the folder goes only if it's empty
    }
    log("skill: \(taught ? "in place" : "not there")")
  }
}
