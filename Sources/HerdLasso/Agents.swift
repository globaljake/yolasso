import Foundation

struct Agent: Decodable, Equatable {
  var terminal: String, name: String
  var app: String? = nil, machine: String? = nil, space: String? = nil, status: String? = nil
  // "server / api": its computer, if it isn't this one, and its workspace.
  var place: String { [machine ?? "", space ?? ""].filter { !$0.isEmpty }.joined(separator: " / ") }
}

// Every agent in this Mac's Herdr, its other computers included, from helpers/agents.mjs. Keeps the last good list.
@MainActor final class Agents {
  private(set) var list: [Agent] = []
  var changed: () -> Void = {}
  private var run: Run?

  var target: Agent? {
    let want = Settings.terminal
    return list.first { $0.terminal == want } ?? want.map { Agent(terminal: $0, name: $0) } ?? list.first
  }
  func pick(_ a: Agent) { Settings.terminal = a.terminal; changed() }

  func refresh() {
    run?.stop()
    var out = ""
    run = Run(Paths.node, [Paths.helper("agents.mjs")], line: { out += $0 }) { [self] _ in
      if let l = try? JSONDecoder().decode([Agent].self, from: Data(out.utf8)) { list = l } else { log("agents: no answer") }
      changed()
    }
  }
}
