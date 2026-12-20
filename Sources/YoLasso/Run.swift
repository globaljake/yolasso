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
    // TAILSCALE_BE_CLI: Tailscale's program is also its app, and without this it may try to open its window instead of answering.
    p.environment = ["HOME": Paths.home, "TAILSCALE_BE_CLI": "1", "PATH": "\(Paths.home)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"]
    p.environment?["SSH_AUTH_SOCK"] = ProcessInfo.processInfo.environment["SSH_AUTH_SOCK"]      // where ssh finds your keys, for other computers in Rex
    p.environment?["YOLASSO_DATA"] = Paths.data      // the voices you picked and added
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
  private func closed() {
    open -= 1; guard open == 0, !stopped else { return }
    if !buf.isEmpty { line(String(decoding: buf, as: UTF8.self)); buf = Data() }      // a last line without a line break
    ended(p.terminationStatus)
  }
}
