import AppKit
import CoreImage.CIFilterBuiltins

// The phone page (helpers/server.mjs), running while "Use my phone" is on. The server answers only this Mac; Tailscale
// gives it a private web address that only your own devices can open. The link also holds a secret key, kept in this
// app's own folder.
@MainActor final class Phone {
  enum State: Equatable { case noTailscale, signedOut, off, working, approve(String), on(String), failed(String) }
  static let port = 8791
  // For the pages that show it: setup and Settings.
  static func json(_ s: State, qr: Bool) -> [String: Any] {
    switch s {
    case .noTailscale: ["at": "get"]
    case .signedOut: ["at": "signin"]
    case .off: ["at": "off"]
    case .working: ["at": "working"]
    case .approve: ["at": "approve"]
    case .failed(let why): ["at": "failed", "why": why]
    case .on(let link): ["at": "on", "qr": qr ? png(link) ?? "" : ""]
    }
  }
  private(set) var state: State = .off { didSet { if state != oldValue { changed() } } }
  var changed: () -> Void = {}
  var link: String? { if case .on(let l) = state { l } else { nil } }
  private var asked: Date?        // a question to Tailscale is under way
  private var connecting: Date?   // connecting, until then at most: "not there yet" isn't "off"
  private var server: Run?, opening: Run?, awake: Run?, gen = 0
  // Your other computers' pages, so your phone can go to them: [{name, origin, link}], nil before they're known. They go to the
  // page server over its input, so the keys in them stay in memory. `wanted`: a phone asked for them.
  var others: () -> [[String: String]]? = { nil }, wanted: () -> Void = {}
  private var told = ""
  private let key = Paths.data + "/phone.key"
  // Looked for each time: you may install it while this app is open.
  private static var tailscale: String? { ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale"]
    .first { FileManager.default.isExecutableFile(atPath: $0) } }

  // ---- on and off ----

  func turnOn() { Settings.phone = true; start(); open() }
  func turnOff() {
    Settings.phone = false; connecting = nil; stop(); if here { serveHere() }
    web { [self] ours, _ in if let ours, let ts = Self.tailscale { _ = Run(ts, ["serve", "--https=\(ours.port)", "off"], ended: { _ in self.check() }) } else { check() } }
  }
  func start() {
    gen += 1; let g = gen
    // Clear out one left behind by a copy of the app that crashed: they would want the same port.
    server = Run("/usr/bin/pkill", ["-f", "helpers/server.mjs \(Self.port) "], ended: { [self] _ in serve(g) })
    keepAwake(); check()
  }
  // Only the page server, for the chat on this Mac (Chat.swift): no Tailscale, nothing leaves this Mac. Left as it was after.
  private(set) var here = false
  var keyFile: String { key }
  func serveHere() {
    here = true; guard server == nil else { return }
    gen += 1; let g = gen
    server = Run("/usr/bin/pkill", ["-f", "helpers/server.mjs \(Self.port) "], ended: { [self] _ in serve(g) })
  }
  func doneHere() { here = false; if !Settings.phone { stop() } }
  func stop() { gen += 1; server?.stop(); server = nil; opening?.stop(); opening = nil; awake?.stop(); awake = nil }
  // A new key: every phone that has the old link is out.
  // Then it's checked that the key did change.
  func reset() { was = (try? String(contentsOfFile: key, encoding: .utf8)) ?? ""; stop(); try? FileManager.default.removeItem(atPath: key); state = .working; connecting = Date() + 15; start() }
  private var was: String?
  // This Mac's Tailscale network, like tail1234.ts.net: links to your other computers must be in it.
  private(set) var net: String?
  static func net(in status: String) -> String? {
    let o = (try? JSONSerialization.jsonObject(with: Data(status.utf8))) as? [String: Any]
    guard let n = ((o?["Self"] as? [String: Any])?["DNSName"] as? String)?.lowercased().split(separator: ".").dropFirst().joined(separator: "."), n.hasSuffix(".ts.net") else { return nil }
    return n
  }
  // At start, so the check on links always has it: asks Tailscale once, quietly, and gives up after 5 s. Changes nothing else.
  private var learning: Run?
  func learnNet() {
    guard net == nil, learning == nil, let ts = Self.tailscale else { return }
    var out = ""
    let r = Run(ts, ["status", "--json"], line: { out += $0 }) { [self] _ in learning = nil; if net == nil { net = Self.net(in: out) } }
    learning = r
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [self] in MainActor.assumeIsolated { if learning === r { r.stop(); learning = nil } } }
  }

  // While plugged in, with the lid open: macOS always sleeps a closed laptop that has no screen attached.
  func keepAwake() {
    awake?.stop(); awake = nil
    if Settings.phone, Settings.awake { awake = Run("/usr/bin/caffeinate", ["-s", "-w", "\(ProcessInfo.processInfo.processIdentifier)"]) }
  }

  private func serve(_ g: Int) {
    guard g == gen else { return }
    told = ""
    server = Run(Paths.node, [Paths.helper("server.mjs"), String(Self.port), key], input: true, line: { [self] l in if l == "want-computers" { wanted() } }, ended: { [self] code in
      log("phone page stopped (\(code)), starting it again in 5 s")
      DispatchQueue.main.asyncAfter(deadline: .now() + 5) { MainActor.assumeIsolated { self.serve(g) } }
    })
    tell()
  }

  func tell() {
    guard let list = others() else { return }      // not known yet: the page server says nothing rather than none
    let s = Bar.json(["computers": list]); guard s != told, let server else { return }
    told = s; server.send(s)
  }
  // ---- Tailscale ----

  // Where things stand. Asked for whenever it's on screen, since it changes outside the app.
  func check() {
    guard let ts = Self.tailscale else { return state = .noTailscale }
    guard opening == nil else { return }
    if let asked, asked.timeIntervalSinceNow > -8 { return }      // still waiting for the last answer
    asked = Date()
    var out = ""
    _ = Run(ts, ["status", "--json"], line: { out += $0 }) { [self] _ in
      asked = nil
      let o = (try? JSONSerialization.jsonObject(with: Data(out.utf8))) as? [String: Any], up = o?["BackendState"] as? String
      if let n = Self.net(in: out) { net = n }
      guard let up else { log("tailscale: no answer: \(out.prefix(120))"); return state = .failed("Tailscale didn't answer. Is it open?") }
      if case .failed = state, up == "Running", !Settings.phone { state = .off }      // it answers again
      guard up == "Running" else { return state = .signedOut }
      guard Settings.phone else { return state = .off }
      web { [self] ours, _ in
        let k = (try? String(contentsOfFile: key, encoding: .utf8)) ?? ""
        if ours != nil, !k.isEmpty, let w = was, k == w, connecting.map({ $0 < Date() }) ?? true { was = nil; state = .failed("The link didn’t change. Try Reset again.") }
        else if let ours, !k.isEmpty, k != was { was = nil; state = .on("https://\(ours.host)\(ours.port == 443 ? "" : ":\(ours.port)")/?k=\(k)"); connecting = nil }
        else if case .approve = state {} else if case .failed = state {} else if let connecting, connecting > Date() { state = .working } else { state = .off }
      }
    }
  }

  // The private address that leads to our port, if there is one, and the https ports that are already used.
  private func web(_ got: @escaping @MainActor ((host: String, port: Int)?, Set<Int>) -> Void) {
    guard let ts = Self.tailscale else { return got(nil, []) }
    var out = ""
    _ = Run(ts, ["serve", "status", "--json"], line: { out += $0 }) { _ in
      let web = ((try? JSONSerialization.jsonObject(with: Data(out.utf8))) as? [String: Any])?["Web"] as? [String: [String: Any]] ?? [:]
      var ours: (String, Int)?, used = Set<Int>()
      for (place, what) in web {
        let p = place.split(separator: ":"); guard p.count == 2, let port = Int(p[1]) else { continue }
        used.insert(port)
        if ((what["Handlers"] as? [String: Any])?["/"] as? [String: Any])?["Proxy"] as? String == "http://127.0.0.1:\(Self.port)" { ours = (String(p[0]), port) }
      }
      got(ours, used)
    }
  }

  // Asks Tailscale for the address. The first time, it may want you to approve that on its website, and it waits for that.
  // Never takes an address that something else on this Mac already uses.
  func open() {
    guard let ts = Self.tailscale, opening == nil else { return check() }
    state = .working; connecting = Date() + 20
    web { [self] ours, used in
      if ours != nil { return check() }
      guard let port = [443, 8443, 10443].first(where: { !used.contains($0) }) else { return state = .failed("Other apps are using all of Tailscale's web addresses on this Mac.") }
      var said = ""
      opening = Run(ts, ["serve", "--bg", "--yes", "--https=\(port)", "http://127.0.0.1:\(Self.port)"], errors: true, line: { [self] l in
        said = l
        if let r = l.range(of: #"https://login\.tailscale\.com/\S+"#, options: .regularExpression) { state = .approve(String(l[r])) }
      }) { [self] code in
        opening = nil
        if code == 0 { state = .working; connecting = Date() + 15; check() } else { connecting = nil; log("tailscale serve: \(code)"); state = .failed(said.isEmpty ? "Tailscale didn't answer." : said) }
      }
    }
  }
  static func openTailscale() { NSWorkspace.shared.open(URL(fileURLWithPath: "/Applications/Tailscale.app")) }

  // ---- the code to scan ----

  // What the code says: with the iPhone app it opens the app, without it yolasso.app/open goes on to the link, or says how to get
  // Tailscale. The link, with its key, comes after the #, which a browser never sends to a website. The same as `code` in server/page.mjs.
  static func code(_ link: String) -> String { "https://yolasso.app/open#" + link }

  static func picture(_ link: String) -> NSImage? {
    let f = CIFilter.qrCodeGenerator(); f.message = Data(code(link).utf8); f.correctionLevel = "M"
    guard let qr = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 12, y: 12)) else { return nil }
    let edge = qr.extent.insetBy(dx: -36, dy: -36)     // white edge, so it also scans in dark mode
    let i = NSImage(size: NSSize(width: 220, height: 220)), r = NSCIImageRep(ciImage: qr.composited(over: CIImage(color: .white).cropped(to: edge)))
    r.size = i.size; i.addRepresentation(r); return i
  }
  static func png(_ link: String) -> String? {
    picture(link)?.tiffRepresentation.flatMap { NSBitmapImageRep(data: $0)?.representation(using: .png, properties: [:]) }.map { "data:image/png;base64," + $0.base64EncodedString() }
  }
}
