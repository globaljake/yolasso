import Foundation

// Your other computers, from helpers/computers.mjs: which there are, how each one is, and putting the phone companion app on them.
// It asks them only when Settings > Phone or the menu opens, and after a change, and shows the last answer meanwhile.
// Their links hold their keys: those are only ever in memory here (and in this Mac's own page server, for your phone).
struct Computer: Codable, Equatable {
  enum State: String, Codable { case here, on, off, stuck, none, busy, cannot, gone
    init(from d: Decoder) throws { self = State(rawValue: try d.singleValueContainer().decode(String.self)) ?? .stuck }      // one this app doesn't know yet
  }
  struct Trouble: Codable, Equatable { var code = "", say = ""; var run: String? = nil, url: String? = nil, kept: Bool? = nil }
  var id: String, name: String, state: State
  var user: String? = nil, version: String? = nil, old: Bool? = nil, doing: String? = nil, from: [String]? = nil
  var trouble: Trouble? = nil, note: Trouble? = nil, machines: [String]? = nil
  var address: String? = nil, key: String? = nil      // its page's address, and a short fingerprint of its key (never the key)
  var known: Bool? = nil      // it had Yo Lasso when it last answered: so one that's away still counts
  // Has Yo Lasso: in the menu, and its phone companion app can be reached.
  static let mac = Computer(id: "mac", name: "This Mac", state: .here, machines: [""])
  var setUp: Bool { [.on, .off, .stuck].contains(state) || ([.gone, .busy].contains(state) && known == true) }

  // A link is only taken when it's that computer's own address, in this Mac's Tailscale network (`net`, like tail1234.ts.net),
  // on a port Tailscale serves on. Without the network known, at least a Tailscale one.
  func takes(_ link: String, net: String?) -> Bool {
    guard let u = URLComponents(string: link), u.scheme == "https", let h = u.host?.lowercased(), u.path == "/", u.user == nil, u.fragment == nil,
          u.queryItems?.count == 1, let k = u.queryItems?.first, k.name == "k", let v = k.value, !v.isEmpty, v.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }),
          [nil, 8443, 10443].contains(u.port), let address, address == "https://\(h)\(u.port.map { ":\($0)" } ?? "")" else { return false }
    let n = (net?.isEmpty == false ? net! : "ts.net").lowercased(); return h.hasSuffix("." + n) && (net == nil || h.split(separator: ".").count == n.split(separator: ".").count + 1)
  }
}

@MainActor final class Computers {
  struct Doing: Equatable { var what: String, steps: [String] = [] }
  struct Failure: Equatable { var what: String, trouble: Computer.Trouble }
  // What this app is doing with one computer. `gen` goes up with each change, so an answer from before it is dropped.
  private struct One { var gen = 0, link: String?, job: Job = .idle, run: Run?, waiting: [(String?) -> Void] = [] }
  private enum Job: Equatable { case idle, doing(Doing), failed(Failure) }
  var list: [Computer]      // This Mac first
  private(set) var looking = false, missing: [String] = []
  var doing: [String: Doing] { one.compactMapValues { if case .doing(let d) = $0.job { d } else { nil } } }
  var failed: [String: Failure] { one.compactMapValues { if case .failed(let f) = $0.job { f } else { nil } } }
  var changed: () -> Void = {}, heard: [() -> Void] = []      // heard: others that want to know too
  private func told() { changed(); heard.forEach { $0() } }
  var net: () -> String? = { nil }      // this Mac's Tailscale network
  private var one: [String: One] = [:], lister: Run?, listed = Date.distantPast, fetched = Date.distantPast
  private let file = Paths.data + "/computers-seen.json"      // names and states, never a key

  init() { list = (try? JSONDecoder().decode([Computer].self, from: Data(contentsOf: URL(fileURLWithPath: file)))).map { [Computer.mac] + $0.filter { $0.id != "mac" } } ?? [Computer.mac] }
  var others: [Computer] { list.filter { $0.id != "mac" } }
  func cached(_ id: String) -> String? { one[id]?.link }
  private func forget(_ id: String) { one[id, default: One()].gen += 1; one[id]?.link = nil }

  // Look again, unless that's under way or just happened. Each computer shows up as soon as it answers.
  func look(again: Bool = false) {
    guard lister == nil, again || listed.timeIntervalSinceNow < -10 else { return }
    looking = true; told(); var seen: [String] = [], gone: [String] = [], over = false
    lister = Run(Paths.node, [Paths.helper("computers.mjs"), "list"], line: { [self] l in
      guard let d = l.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
      if o["ev"] as? String == "end" { gone = o["missing"] as? [String] ?? []; over = true; return }
      guard o["ev"] as? String == "computer", var c = try? JSONDecoder().decode(Computer.self, from: d) else { return }
      let was = list.first { $0.id == c.id }
      c.known = [.on, .off, .stuck].contains(c.state) ? true : [.none, .cannot].contains(c.state) ? false : (c.state == .busy && c.doing == "setup" ? false : was?.known)
      if c.state != .on || (c.key != nil && was?.key != nil && c.key != was?.key) || (was?.address != nil && c.address != was?.address) { forget(c.id) }      // its link changed
      if let i = list.firstIndex(where: { $0.id == c.id }) { list[i] = c } else { list.append(c) }
      seen.append(c.id); told()
    }, ended: { [self] _ in
      // What didn't answer at all is gone, unless what knows of it (Rex or Herdr) didn't answer either. A list cut short keeps them all.
      if over { list = list.filter { c in seen.contains(c.id) || c.id == "mac" || (c.from ?? []).contains { gone.contains($0) } } }
      for c in list where c.state != .on { forget(c.id) }
      for id in one.keys where !list.contains(where: { $0.id == id }) { one[id]?.link = nil }
      lister = nil; looking = false; if over { missing = gone }; listed = Date(); save(); follow(); told()
    })
  }
  private func save() {
    guard let d = try? JSONEncoder().encode(others.map { var c = $0; c.key = nil; return c }) else { return }
    FileManager.default.createFile(atPath: file + ".new", contents: d, attributes: [.posixPermissions: 0o600]); _ = try? FileManager.default.replaceItemAt(URL(fileURLWithPath: file), withItemAt: URL(fileURLWithPath: file + ".new"))
  }
  // A change that's under way there, from an earlier time: followed, and never started again.
  private func follow() { for c in others where c.state == .busy { follow(c.id) } }
  func follow(_ id: String) { if one[id]?.run == nil, let w = list.first(where: { $0.id == id })?.doing, ["setup", "update", "on", "off", "reset", "remove"].contains(w) { run("follow", w, id) } }
  func fetching(_ id: String) -> Bool { one[id]?.waiting.isEmpty == false }

  // setup, update, on, off, reset or remove. Steps come in as it goes, and then it looks again.
  func act(_ what: String, _ id: String) { guard id != "mac" else { return }; run(what, what, id) }
  private func run(_ verb: String, _ what: String, _ id: String) {
    guard one[id]?.run == nil else { return }
    let old = one[id]?.link, oldKey = list.first { $0.id == id }?.key
    one[id, default: One()].gen += 1; if !["on", "off"].contains(what) { one[id]?.link = nil }      // on and off keep the link
    one[id]?.job = .doing(Doing(what: what)); told(); var key: String?, failure: Failure?
    one[id]?.run = Run(Paths.node, [Paths.helper("computers.mjs"), verb, id], line: { [self] l in
      guard let d = l.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
      if o["ev"] as? String == "step", let s = o["step"] as? String, case .doing(var now) = one[id]?.job, !now.steps.contains(s) { now.steps.append(s); one[id]?.job = .doing(now); told() }
      if o["ev"] as? String == "done" { key = o["key"] as? String }
      if o["ev"] as? String == "error" { failure = Failure(what: what, trouble: (try? JSONDecoder().decode(Computer.Trouble.self, from: d)) ?? .init(code: "failed", say: "That didn’t work.")) }
    }, ended: { [self] code in
      if code != 0, failure == nil { failure = Failure(what: what, trouble: .init(code: "failed", say: "That didn’t work.")) }
      one[id]?.run = nil; one[id]?.job = failure.map { .failed($0) } ?? .idle; told(); look(again: true)
      // A reset: its link is asked for again, to be sure the key changed.
      if what == "reset", failure == nil {
        let same = Failure(what: "reset", trouble: .init(code: "failed", say: "The link didn’t change. Try again."))
        if let key, key == oldKey { one[id]?.job = .failed(same); return told() }
        waitForList { [self] in link(id) { [self] l in if let l, l == old { one[id]?.job = .failed(same); one[id]?.link = nil; told() } } }
      }
    })
  }
  private func waitForList(_ then: @escaping () -> Void, _ tries: Int = 0) {
    if lister == nil || tries > 120 { return then() }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { MainActor.assumeIsolated { self.waitForList(then, tries + 1) } }
  }

  func dismiss(_ id: String) { if case .failed = one[id]?.job { one[id]?.job = .idle }; told() }
  // Its link, only when it's needed: for a QR code about to be shown, or to copy. nil: it couldn't be had, or it changed meanwhile.
  func link(_ id: String, then: @escaping (String?) -> Void) {
    if let l = one[id]?.link { return then(l) }
    if one[id]?.waiting.isEmpty == false { one[id]?.waiting.append(then); return }
    one[id, default: One()].waiting = [then]; let g = one[id]!.gen; var got: String?
    _ = Run(Paths.node, [Paths.helper("computers.mjs"), "link", id], line: { l in
      guard let o = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any], let k = o["link"] as? String else { return }
      got = k
    }, ended: { [self] _ in
      if let l = got, one[id]?.gen != g || list.first(where: { $0.id == id })?.takes(l, net: net()) != true { got = nil }      // from before a change, or not its own
      one[id]?.link = got; let all = one[id]?.waiting ?? []; one[id]?.waiting = []; all.forEach { $0(got) }; told()
    })
  }

  // For this Mac's page server: the ones whose page is on and new enough, by name and address, with their links when known.
  // The server only ever gives your phone a name and an address, and a link only once, for its first visit there.
  var forPhone: [[String: String]]? { listed == .distantPast ? nil : others.filter { $0.state == .on && $0.old != true && $0.address != nil }.map { c in ["name": c.name, "origin": c.address!].merging(one[c.id]?.link.map { ["link": $0] } ?? [:]) { $1 } } }
  // The phone asked: get what's missing, at most once a minute.
  func fetchLinks(then: @escaping () -> Void) {
    guard fetched.timeIntervalSinceNow < -60 else { return }
    fetched = Date()
    if listed.timeIntervalSinceNow < -120 { look() }
    waitForList { [self] in let n = others.filter { $0.state == .on && $0.old != true && one[$0.id]?.link == nil }; var left = n.count; if left == 0 { return then() }; for c in n { link(c.id) { _ in left -= 1; if left == 0 { then() } } } }
  }
}
