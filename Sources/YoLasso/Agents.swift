import Foundation

struct Agent: Codable, Equatable {
  var terminal: String, name: String
  var app: String? = nil, machine: String? = nil, space: String? = nil, status: String? = nil
  var hello: String? = nil      // what you hear when you're moved to it, before what it said last
  // "server / api": its computer, if it isn't this one, and its workspace.
  var place: String { [machine ?? "", space ?? ""].filter { !$0.isEmpty }.joined(separator: " / ") }
}

// Every agent in this Mac's Herdr and Rex, their other computers included, from helpers/agents.mjs. Keeps the last good list.
@MainActor final class Agents {
  private(set) var list: [Agent] = []
  var changed: () -> Void = {}
  private var run: Run?
  private(set) var looking = false

  // Who you're talking to, in a file the phone page's server shares: your Mac and your phone are always on the same agent.
  private static let file = URL(fileURLWithPath: Paths.data + "/agent.json")
  private var picked: Agent? { (try? Data(contentsOf: Self.file)).flatMap { try? JSONDecoder().decode(Agent.self, from: $0) } }
  private var seen: String?
  init() {
    Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in MainActor.assumeIsolated {      // changed on the phone
      guard let self, self.seen != self.picked?.terminal else { return }
      self.seen = self.picked?.terminal; self.changed()
    } }
  }

  var target: Agent? {
    let want = picked
    return list.first { $0.terminal == want?.terminal } ?? want ?? list.first
  }
  func pick(_ a: Agent) { var a = a; a.hello = nil; try? JSONEncoder().encode(a).write(to: Self.file, options: .atomic); changed() }

  func refresh() {
    run?.stop(); looking = true
    var out = ""
    run = Run(Paths.node, [Paths.helper("agents.mjs")], line: { out += $0 }) { [self] _ in
      looking = false
      if let l = try? JSONDecoder().decode([Agent].self, from: Data(out.utf8)) { list = l } else { log("agents: no answer") }
      changed()
    }
  }
}
