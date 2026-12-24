import Accessibility
import AppKit
import Carbon.HIToolbox

// The keys that can be the talk key: ones that do nothing when held on their own.
enum TalkKey: String, CaseIterable {
  case rightOption, rightCommand, rightControl, rightShift, leftOption, leftControl, fn
  // The key's number, the bit that means "this one" of a left/right pair, and how it looks.
  private var facts: (code: UInt16, bit: UInt, title: String, symbol: String) {
    switch self {
    case .rightOption: (61, 0x40, "Right Option", "⌥")
    case .rightCommand: (54, 0x10, "Right Command", "⌘")
    case .rightControl: (62, 0x2000, "Right Control", "⌃")
    case .rightShift: (60, 0x4, "Right Shift", "⇧")
    case .leftOption: (58, 0x20, "Left Option", "⌥")
    case .leftControl: (59, 0x1, "Left Control", "⌃")
    case .fn: (63, 0x800000, "Fn", "🌐\u{FE0E}")
    }
  }
  var code: UInt16 { facts.code }
  var bit: UInt { facts.bit }
  var title: String { facts.title }
  var symbol: String { facts.symbol }
  var note: String { self == .fn ? "macOS may also use Fn. Set “Press 🌐 key to” to “Do Nothing” in Keyboard settings." : "" }
}

// The talk key, as Gesture says, and Esc while you talk. Needs Accessibility. Other keys are only noticed while the talk key
// is held, and which key it was is never looked at.
@MainActor final class Keys {
  var gesture: (Gesture.Out) -> Void = { _ in }, escape: () -> Void = {}
  var busy: () -> Bool = { false }      // already talking: a press sends
  private var key: TalkKey { Settings.key }
  private var held = false, started = false, monitors: [Any] = [], esc: EventHotKeyRef?, g = Gesture(), timer: Timer?
  var now: () -> Double = { ProcessInfo.processInfo.systemUptime }

  func start() {
    restart()
    guard !started else { return }
    started = true
    // Esc is taken only while you're talking (see escape(on:)).
    var kind = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(GetApplicationEventTarget(), { _, _, me in
      MainActor.assumeIsolated { Unmanaged<Keys>.fromOpaque(me!).takeUnretainedValue().escape() }
      return noErr
    }, 1, &kind, Unmanaged.passUnretained(self).toOpaque(), nil)
  }
  func restart() {
    monitors.forEach(NSEvent.removeMonitor)
    let seen: (NSEvent) -> Void = { [weak self] e in MainActor.assumeIsolated { self?.see(e) } }
    monitors = [NSEvent.addGlobalMonitorForEvents(matching: [.flagsChanged, .keyDown], handler: seen) as Any,
                NSEvent.addLocalMonitorForEvents(matching: [.flagsChanged, .keyDown]) { seen($0); return $0 } as Any]
  }

  func see(_ e: NSEvent) {
    if KeyPick.busy { if held { held = false; out(g.other()) }; return }      // you're choosing a key, not talking
    if e.type == .keyDown { if held { out(g.other()) }; return }
    guard e.keyCode == key.code else { return }
    let isDown = e.modifierFlags.rawValue & key.bit != 0
    if isDown, !held { held = true; out(g.down(now(), busy: busy())) } else if !isDown, held { held = false; out(g.up(now())) }
  }
  func reset() { g.reset(down: held); timer?.invalidate(); timer = nil }
  private func out(_ all: [Gesture.Out]) {
    timer?.invalidate(); timer = nil
    if let d = g.deadline {
      let t = Timer(timeInterval: max(0, d - now()), repeats: false) { [weak self] _ in MainActor.assumeIsolated { guard let self else { return }; self.out(self.g.tick(self.now())) } }
      RunLoop.main.add(t, forMode: .common); timer = t
    }
    all.forEach(gesture)
  }

  func escape(on: Bool) {
    if on, esc == nil {
      RegisterEventHotKey(UInt32(kVK_Escape), 0, EventHotKeyID(signature: 0x4C41_5353, id: 1), GetApplicationEventTarget(), 0, &esc)
    } else if !on, let e = esc { UnregisterEventHotKey(e); esc = nil }
  }
}

// Choosing another talk key by pressing it, in Settings and in setup. It sees the keys pressed while its window is in front,
// which needs no permission. Esc, or the window closing or going to the back, keeps the key you had.
@MainActor final class KeyPick {
  static private(set) var busy = false      // the talk key doesn't listen meanwhile
  private static var turn = 0
  private(set) var on = false, wrong = false
  private let changed: () -> Void, picked: () -> Void
  private var monitor: Any?, gone: [NSObjectProtocol] = []

  init(changed: @escaping () -> Void, picked: @escaping () -> Void) { self.changed = changed; self.picked = picked }

  static let keys = { let all = TalkKey.allCases.map { $0.title.replacingOccurrences(of: " ", with: "\u{A0}") }; return all.dropLast().joined(separator: ", ") + " or " + all.last! }()      // each name stays on one line
  var says: String { wrong ? "That won’t work. Press one of these, on its own: \(Self.keys)." : "It can be \(Self.keys). Esc keeps \(Settings.key.title)." }

  func start(in window: NSWindow?) {
    guard !on else { return }
    on = true; wrong = false; Self.busy = true; Self.turn += 1
    monitor = NSEvent.addLocalMonitorForEvents(matching: [.flagsChanged, .keyDown]) { [weak self] e in MainActor.assumeIsolated { self?.saw(e) ?? false } ? nil : e }
    gone = [NSWindow.didResignKeyNotification, NSWindow.willCloseNotification].map { n in
      NotificationCenter.default.addObserver(forName: n, object: window, queue: nil) { [weak self] _ in MainActor.assumeIsolated { self?.cancel() } }
    }
    changed(); say("Press a key. \(says)")
  }
  func cancel() { if on { stop(); changed() } }
  private func stop() {
    on = false; wrong = false; if let monitor { NSEvent.removeMonitor(monitor) }; monitor = nil
    gone.forEach(NotificationCenter.default.removeObserver); gone = []
    // Not before this press has gone everywhere, or the new key would start listening with it.
    let turn = Self.turn; DispatchQueue.main.async { MainActor.assumeIsolated { if turn == Self.turn { Self.busy = false } } }
  }

  // Whether the key stops here, so it does nothing else in the window.
  private func saw(_ e: NSEvent) -> Bool {
    if e.type == .keyDown {
      if e.keyCode == kVK_Escape { cancel(); say("Still \(Settings.key.title)") } else if !e.isARepeat { no() }      // a repeat: the Space or Return that got you here
      return true
    }
    let flags = e.modifierFlags.rawValue, all = TalkKey.allCases.reduce(0x2 | 0x8) { $0 | $1.bit }      // with left Shift and left Command
    if let k = TalkKey.allCases.first(where: { $0.code == e.keyCode }) {
      guard flags & k.bit != 0 else { return false }      // let go
      if flags & all & ~k.bit != 0 { no(); return false }
      Settings.key = k; stop(); picked(); changed(); say("Talk key: \(k.title)")
    } else if flags & (Int(e.keyCode) == kVK_Shift ? 0x2 : Int(e.keyCode) == kVK_Command ? 0x8 : 0) != 0 || Int(e.keyCode) == kVK_CapsLock { no() }
    return false
  }
  private func no() { wrong = true; changed(); say(says) }
  private func say(_ s: String) { AccessibilityNotification.Announcement(s).post() }      // for VoiceOver
}
