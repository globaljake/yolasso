import Foundation

// A helper program: gives its output line by line, then says when it has ended. After stop(), nothing more is reported.
@MainActor final class Run {
  private let p = Process()
  private var buf = Data(), open = 2, stopped = false
  private let line: (String) -> Void, ended: (Int32) -> Void

  init(_ path: String, _ args: [String], errors: Bool = false, line: ((String) -> Void)? = nil, ended: @escaping (Int32) -> Void = { _ in }) {
    self.line = line ?? { _ in }; self.ended = ended
    p.executableURL = URL(fileURLWithPath: path); p.arguments = args
    // Not this app's own environment: inside a Herdr terminal, hc would sign messages as coming from that terminal.
    p.environment = ["HOME": Paths.home, "PATH": "\(Paths.home)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"]
    p.standardInput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
    let main: @Sendable (@escaping @MainActor () -> Void) -> Void = { f in DispatchQueue.main.async { MainActor.assumeIsolated(f) } }
    if line == nil { p.standardOutput = FileHandle.nullDevice; open = 1 } else {
      let out = Pipe(); p.standardOutput = out; if errors { p.standardError = out }
      out.fileHandleForReading.readabilityHandler = { h in
        let d = h.availableData
        if d.isEmpty { h.readabilityHandler = nil }
        main { d.isEmpty ? self.closed() : self.take(d) }
      }
    }
    p.terminationHandler = { _ in main { self.closed() } }
    do { try p.run() } catch {
      log("could not start \(path): \(error.localizedDescription)"); open = 0
      DispatchQueue.main.async { MainActor.assumeIsolated { if !self.stopped { self.ended(-1) } } }
    }
  }
  func stop() { stopped = true; if p.isRunning { p.terminate() } }

  private func take(_ d: Data) {
    buf.append(d)
    while let i = buf.firstIndex(of: 10) {
      let s = String(decoding: buf[buf.startIndex..<i], as: UTF8.self)
      buf = Data(buf[(i + 1)...])
      if !stopped, !s.isEmpty { line(s) }
    }
  }
  private func closed() { open -= 1; if open == 0, !stopped { ended(p.terminationStatus) } }
}
