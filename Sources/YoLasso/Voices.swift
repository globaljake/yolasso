import Foundation

// Hearing, adding and giving voices, for the Voices part of Settings. Who has which voice is kept in Voice.swift.
@MainActor final class Voices {
  var changed: () -> Void = {}
  private(set) var getting: String?, trouble = ""
  private var wanted: String?      // the last one you wanted to hear: one that comes in late isn't heard
  private let talk: Talk
  init(_ talk: Talk) { self.talk = talk }

  // Once more stops it.
  func hear(_ name: String) {
    if talk.sampling == name { talk.hush(); return changed() }
    wanted = name; get(name) { [self] in if wanted == name { talk.sample(name) } }
  }
  func add(_ name: String) { get(name) { Voice.add(name) } }
  func remove(_ name: String) { if talk.sampling == name { talk.hush() }; Voice.remove(name); changed() }
  func give(_ name: String?, to terminal: String) { Voice.pick(name, for: terminal); talk.agents.refresh() }      // reading the list ties the voice to the agent's chat
  func leave() { wanted = nil; trouble = "" }
  func close() { leave(); if talk.sampling != nil { talk.hush() }; Voice.doneTrying() }

  private func get(_ name: String, then: @escaping () -> Void) {
    getting = name; trouble = ""
    Voice.fetch(name) { [self] ok in
      if getting == name { getting = nil }
      if ok { then() } else { trouble = "Couldn’t get \(name). Are you online?" }
      changed()
    }
    changed()
  }
}
