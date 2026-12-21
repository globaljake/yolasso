import AppKit
import Security

// New versions, from this project's releases on GitHub. It looks once a day (a switch in Settings turns that off) and says so in
// Settings > About and the lasso menu; nothing is downloaded or changed before you click. What's downloaded only goes in when it's
// signed by whoever signed this app, notarized by Apple, and newer. The old one is kept until the new one has started, and put
// back if it doesn't.
@MainActor final class Update {
  struct New: Equatable { var version: String, notes: String, page: String, zip: URL, size: Int, sha: String }
  enum State: Equatable { case idle, checking, current, ready, loading(Double), installing, failed(String) }
  private(set) var state = State.idle { didSet { if state != oldValue { changed() } } }
  private(set) var new: New?
  var changed: () -> Void = {}, quit: () -> Void = { NSApp.terminate(nil) }
  static let here = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"
  static let releases = "https://github.com/globaljake/yolasso/releases/latest"
  private static let latest = URL(string: "https://api.github.com/repos/globaljake/yolasso/releases/latest")!
  private static let mark = Paths.data + "/updating"      // there while a new version has yet to start: it takes this away
  private var timer: Timer?, loading: Task<Void, Never>?
  var busy: Bool { switch state { case .checking, .loading, .installing: true; default: false } }

  // ---- pure ----

  static func older(_ a: String, _ b: String) -> Bool { a.compare(b, options: .numeric) == .orderedAscending }
  // A release as GitHub gives it: only one with our zip in it counts.
  static func read(_ d: Data) -> New? {
    guard let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any], let tag = o["tag_name"] as? String,
          let zip = (o["assets"] as? [[String: Any]])?.first(where: { $0["name"] as? String == "Yo-Lasso.zip" }),
          let link = zip["browser_download_url"] as? String, link.hasPrefix("https://github.com/globaljake/yolasso/"), let url = URL(string: link) else { return nil }
    let sha = (zip["digest"] as? String).flatMap { $0.hasPrefix("sha256:") ? String($0.dropFirst(7)) : nil } ?? ""
    return New(version: tag.hasPrefix("v") ? String(tag.dropFirst()) : tag, notes: short(o["body"] as? String ?? ""), page: releases, zip: url, size: zip["size"] as? Int ?? 0, sha: sha)
  }
  // What's new, in a few lines: the bold start of each point in the notes.
  static func short(_ notes: String) -> String {
    notes.split(whereSeparator: \.isNewline).compactMap { l in l.firstMatch(of: #/^\s*[-*]\s+\*\*(.+?):?\*\*/#).map { String($0.1) } }.prefix(4).joined(separator: " · ")
  }

  // ---- looking ----

  func start() {
    let look: @Sendable () -> Void = { [weak self] in MainActor.assumeIsolated { guard let self, Settings.updates, !self.busy, Settings.looked.timeIntervalSinceNow < -86400 else { return }; self.check(quietly: true) } }
    DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: look)
    timer = Timer.scheduledTimer(withTimeInterval: 3600, repeats: true) { _ in look() }
  }
  // quietly: nobody asked, so trouble isn't worth a word.
  func check(quietly: Bool = false) {
    guard !busy else { return }
    let was = state; state = .checking; Settings.looked = Date()
    Task {
      var r = URLRequest(url: Self.latest, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15); r.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept"); r.setValue("Yo Lasso", forHTTPHeaderField: "User-Agent")
      let got = try? await URLSession(configuration: .ephemeral).data(for: r)
      guard let got, (got.1 as? HTTPURLResponse)?.statusCode == 200, let n = Self.read(got.0) else { log("update: couldn't look"); state = quietly ? was : .failed("Couldn’t reach GitHub. Try again in a moment."); return }
      if Self.older(Self.here, n.version) { new = n; state = .ready } else { new = nil; state = .current }
    }
  }

  // ---- installing ----

  private struct No: Error { let say: String; init(_ s: String) { say = s } }
  func install() {
    guard let n = new, !busy else { return }
    state = .loading(0); log("update: \(Self.here) -> \(n.version)")
    loading = Task { [self] in
      do { try await install(n) } catch let e as No { log("update: \(e.say)"); state = .failed(e.say) }
      catch { log("update: \(error.localizedDescription)"); state = .failed("That didn’t work: \(error.localizedDescription)") }
    }
  }
  private func install(_ n: New) async throws {
    let fm = FileManager.default, app = Bundle.main.bundleURL
    guard !app.path.contains("/AppTranslocation/"), app.pathExtension == "app" else { throw No("Move Yo Lasso to your Applications folder first, and open it from there.") }
    guard fm.isWritableFile(atPath: app.deletingLastPathComponent().path), fm.isWritableFile(atPath: app.path) else { throw No("This account can’t change the app where it is. Download it and replace it yourself.") }
    guard let team = Self.team(app) else { throw No("This copy was built on this Mac, so it can’t update itself.") }
    // On the same disk as the app, so putting it in its place is one quick move.
    let dir = try fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: app, create: true); var keep = false
    defer { if !keep { try? fm.removeItem(at: dir) } }
    let zip = dir.appendingPathComponent("new.zip")
    try await Load.get(n.zip, to: zip) { [weak self] p in guard let self, case .loading = state else { return }; state = .loading(p) }
    state = .installing
    try await Self.away { if !n.sha.isEmpty, Self.sha(zip) != n.sha { throw No("That download didn’t come through right. Try again.") } }
    guard await Self.run("/usr/bin/ditto", ["-x", "-k", zip.path, dir.path]) == 0 else { throw No("Couldn’t unpack it. Is this Mac’s disk full?") }
    try? fm.removeItem(at: zip)
    let fresh = dir.appendingPathComponent("Yo Lasso.app")
    try await Self.away { try Self.trust(fresh, team: team, version: n.version) }
    try await swap(app, fresh, dir); keep = true
    log("update: \(n.version) is in place"); quit()
  }
  // The old one steps aside and the new one takes its place. A small script outlives this app: it starts the new one, and if that
  // hasn't said it's up within a minute, puts the old one back.
  private func swap(_ app: URL, _ fresh: URL, _ dir: URL) async throws {
    let fm = FileManager.default, old = dir.appendingPathComponent("old.app")
    try fm.moveItem(at: app, to: old)
    do { try fm.moveItem(at: fresh, to: app); try Data(Self.here.utf8).write(to: URL(fileURLWithPath: Self.mark)); try Self.after(Self.script, [app.path, old.path, Self.mark, dir.path]) }
    catch { if fm.fileExists(atPath: old.path) { try? fm.removeItem(at: app); try? fm.moveItem(at: old, to: app) }; try? fm.removeItem(atPath: Self.mark); throw error }
  }
  static let script = """
    open "$2"; for i in $(seq 120); do [ -e "$4" ] || break; sleep .5; done
    if [ -e "$4" ]; then
      pkill -9 -f "$2/Contents/MacOS/YoLasso"; sleep 1; mv "$2" "$5/bad.app" && mv "$3" "$2"; printf back > "$4"; open "$2"
    fi
    rm -rf "$5"
    """
  // Runs a script once this app has quit: $1 is its pid, then `args`.
  static func after(_ script: String, _ args: [String]) throws {
    let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/sh")
    p.arguments = ["-c", "trap '' HUP; for i in $(seq 100); do kill -0 \"$1\" 2>/dev/null || break; sleep .1; done; kill -9 \"$1\" 2>/dev/null; sleep .3\n" + script, "sh", "\(ProcessInfo.processInfo.processIdentifier)"] + args
    p.standardInput = FileHandle.nullDevice; p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
    try p.run()
  }
  static func restart() { do { try after("open \"$2\"", [Bundle.main.bundlePath]); log("restarting"); NSApp.terminate(nil) } catch { log("restart: \(error.localizedDescription)") } }
  // At launch. The version that was here before when this one just took its place, "back" when an update didn't start.
  static func landed() -> String? {
    guard let was = try? String(contentsOfFile: mark, encoding: .utf8) else { return nil }
    try? FileManager.default.removeItem(atPath: mark); return was
  }
  func say(back: Bool) { if back { state = .failed("The new version didn’t start, so this one was put back.") } else { state = .current } }

  // ---- is it really ours? ----

  nonisolated static func team(_ app: URL) -> String? {
    var c: SecStaticCode?, i: CFDictionary?
    guard SecStaticCodeCreateWithPath(app as CFURL, [], &c) == errSecSuccess, let c, SecCodeCopySigningInformation(c, SecCSFlags(rawValue: kSecCSSigningInformation), &i) == errSecSuccess else { return nil }
    let t = (i as? [String: Any])?[kSecCodeInfoTeamIdentifier as String] as? String
    return t.flatMap { meets(app, rule(team: $0)) == errSecSuccess ? $0 : nil }      // only a Developer ID copy: that's what a release is
  }
  // Developer ID (Apple's two marks for it), this team, this app.
  nonisolated static func rule(team: String) -> String { "anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"\(team)\" and identifier \"local.yolasso\"" }
  nonisolated private static func meets(_ app: URL, _ rule: String, deep: Bool = false) -> OSStatus {
    var c: SecStaticCode?, r: SecRequirement?
    guard SecStaticCodeCreateWithPath(app as CFURL, [], &c) == errSecSuccess, let c, SecRequirementCreateWithString(rule as CFString, [], &r) == errSecSuccess else { return errSecParam }
    return SecStaticCodeCheckValidity(c, SecCSFlags(rawValue: deep ? kSecCSCheckAllArchitectures | kSecCSCheckNestedCode | kSecCSStrictValidate : kSecCSBasicValidateOnly), r)
  }
  nonisolated static func trust(_ app: URL, team: String, version: String) throws {
    let s = meets(app, rule(team: team) + " and notarized", deep: true)
    guard s == errSecSuccess else { log("update: signature \(s)"); throw No("The new version isn’t signed the way it should be, so it wasn’t installed.") }
    let v = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist"))?["CFBundleShortVersionString"] as? String
    guard v == version else { throw No("The download isn’t the version it says it is, so it wasn’t installed.") }
  }

  // ---- small things ----

  nonisolated static func sha(_ f: URL) -> String { Model.fingerprint(f) ?? "" }
  private static func away(_ f: @escaping @Sendable () throws -> Void) async throws { try await Task.detached(operation: f).value }
  private static func run(_ path: String, _ args: [String]) async -> Int32 { await withCheckedContinuation { k in _ = Run(path, args, ended: { k.resume(returning: $0) }) } }
}

// A download that says how far it is.
private final class Load: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
  private let to: URL, far: @MainActor (Double) -> Void; private var k: CheckedContinuation<Void, Error>?, trouble: Error?
  private init(_ to: URL, _ far: @escaping @MainActor (Double) -> Void) { self.to = to; self.far = far }
  static func get(_ u: URL, to: URL, _ far: @escaping @MainActor (Double) -> Void) async throws {
    let l = Load(to, far), c = URLSessionConfiguration.ephemeral; c.timeoutIntervalForRequest = 60
    let s = URLSession(configuration: c, delegate: l, delegateQueue: nil); defer { s.finishTasksAndInvalidate() }
    var r = URLRequest(url: u); r.setValue("Yo Lasso", forHTTPHeaderField: "User-Agent")
    try await withCheckedThrowingContinuation { l.k = $0; s.downloadTask(with: r).resume() }
  }
  func urlSession(_: URLSession, downloadTask _: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten n: Int64, totalBytesExpectedToWrite all: Int64) {
    guard all > 0 else { return }; let p = (Double(n) / Double(all) * 100).rounded() / 100; DispatchQueue.main.async { MainActor.assumeIsolated { self.far(p) } }
  }
  func urlSession(_: URLSession, downloadTask t: URLSessionDownloadTask, didFinishDownloadingTo f: URL) {
    do { if (t.response as? HTTPURLResponse)?.statusCode != 200 { throw URLError(.badServerResponse) }; try FileManager.default.moveItem(at: f, to: to) } catch { trouble = error }
  }
  func urlSession(_: URLSession, task _: URLSessionTask, didCompleteWithError e: Error?) { if let e = e ?? trouble { k?.resume(throwing: e) } else { k?.resume() }; k = nil }
}
