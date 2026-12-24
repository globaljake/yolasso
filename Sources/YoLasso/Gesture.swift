import Foundation

// What the talk key's presses mean, Wispr Flow's way plus one: hold it to talk (letting go sends), tap it twice to talk
// hands-free (one more tap sends), and tap it once to type. Pure: it's given the times, and says what happened.
//   down   the microphone starts at once, unheard (`warm`), so a hold isn't late. Already talking (hands-free, or by a click
//          on the lasso): this press sends, and nothing else.
//   held `hold` s       it's a hold: `talk`. Let go: `send`.
//   up before that      a tap: `tap` at once (the bar opens for typing), and the microphone stays warm a moment. Down again
//                       within `double` s: `handsFree` (the open bar listens), and its own up does nothing. Not: `cancel`,
//                       and what the warm microphone heard is dropped.
//   another key while it's down: it was a shortcut such as Option-E: `cancel`.
struct Gesture {
  static let hold = 0.25, double = 0.28      // seconds
  enum Out: Equatable { case warm, talk, send, cancel, tap, handsFree }
  enum State: Equatable { case idle, first(Double), held, waiting(Double), second, spent }      // spent: this press already did what it does
  private(set) var state = State.idle
  // When to call tick next, if at all.
  var deadline: Double? {
    switch state { case .first(let t): t + Self.hold; case .waiting(let t): t + Self.double; default: nil }
  }
  mutating func down(_ t: Double, busy: Bool) -> [Out] {
    switch state {
    case .idle, .spent: if busy { state = .spent; return [.send] }; state = .first(t); return [.warm]
    case .waiting(let up): if t - up > Self.double { state = .first(t); return [.cancel, .warm] }; state = .second; return [.handsFree]
    default: return []      // already down
    }
  }
  mutating func up(_ t: Double) -> [Out] {
    switch state {
    case .first(let d): if t - d >= Self.hold { state = .idle; return [.talk, .send] }; state = .waiting(t); return [.tap]
    case .held: state = .idle; return [.send]
    case .second, .spent: state = .idle; return []
    default: return []
    }
  }
  mutating func tick(_ t: Double) -> [Out] {
    switch state {
    case .first(let d) where t - d >= Self.hold - 0.001: state = .held; return [.talk]
    case .waiting(let u) where t - u >= Self.double - 0.001: state = .idle; return [.cancel]
    default: return []
    }
  }
  // Another key while the talk key is down.
  mutating func other() -> [Out] {
    switch state {
    case .first, .held, .second: state = .spent; return [.cancel]
    default: return []
    }
  }
  // Talking ended some other way (Esc, a click): a press that's still down does nothing more.
  mutating func reset(down: Bool) { state = down ? .spent : .idle }
}
