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

// The talk key: down, up, or "never mind" when it turns out to be part of a shortcut such as Command-C.
// Needs Accessibility. Other keys are only noticed while the talk key is held, and which key it was is never looked at.
@MainActor final class Keys {
  var down: () -> Void = {}, up: () -> Void = {}, shortcut: () -> Void = {}, escape: () -> Void = {}
  private var key: TalkKey { Settings.key }
  private var held = false, started = false, monitors: [Any] = [], esc: EventHotKeyRef?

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

  private func see(_ e: NSEvent) {
    if e.type == .keyDown { if held { held = false; shortcut() }; return }
    guard e.keyCode == key.code else { return }
    let isDown = e.modifierFlags.rawValue & key.bit != 0
    if isDown, !held { held = true; down() } else if !isDown, held { held = false; up() }
  }

  func escape(on: Bool) {
    if on, esc == nil {
      RegisterEventHotKey(UInt32(kVK_Escape), 0, EventHotKeyID(signature: 0x4C41_5353, id: 1), GetApplicationEventTarget(), 0, &esc)
    } else if !on, let e = esc { UnregisterEventHotKey(e); esc = nil }
  }
}
