import AVFoundation

// The five short sounds (Resources/sounds), the same on the phone page: start listening, your words sent, never mind, a reply in
// the conversation you're in, and something that went wrong. Each player is made and prepared once, so a sound starts with no lag.
// They play next to whatever else is playing, never instead of it: on a Mac nothing is ducked or stopped.
enum Cue: String, CaseIterable { case start, send, back, reply, error }

@MainActor enum Sounds {
  static let length = 0.3      // seconds, the longest of them: what the microphone leaves out after `start`
  static let volume: Float = 0.45
  private static var players: [Cue: AVAudioPlayer] = [:]
  static func prepare() {
    for c in Cue.allCases where players[c] == nil {
      guard let url = Bundle.main.url(forResource: "cue-" + c.rawValue, withExtension: "caf", subdirectory: "sounds"), let p = try? AVAudioPlayer(contentsOf: url) else { continue }
      p.volume = volume; p.prepareToPlay(); players[c] = p
    }
  }
  // What plays one; checks put their own here.
  static var out: (Cue) -> Void = { c in
    prepare(); guard let p = players[c] else { return }
    p.stop(); p.currentTime = 0; p.play()
  }
  // Only with Settings → Talking → Sounds on.
  static func play(_ c: Cue) { if Settings.sounds { out(c) } }
}
