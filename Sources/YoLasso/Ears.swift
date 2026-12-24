import AVFoundation
import CTranscribe

// Microphone -> words, live, on this Mac. All engine work happens on one queue, so audio pieces stay in order.
// Every start() is a numbered turn; results of an older turn are dropped.
final class Ears: @unchecked Sendable {
  private let q = DispatchQueue(label: "lasso.ears", qos: .userInteractive)
  private var model: OpaquePointer?, session: OpaquePointer?     // q only
  private var active = 0, shown = ""                             // q only
  private var hushUntil = Date.distantPast, leveled = Date.distantPast      // q only: sound until then is silence; the level last told
  private var mic: AVAudioEngine?                                // q only
  private var turn = 0                                           // main only

  static let rate = 16000.0
  @MainActor var ready: () -> Void = {}

  func load(_ path: String?) {
    q.async { [self] in
      guard let path else { return log("ears: no speech model found") }
      let t = Date()
      transcribe_log_set({ _, _, _ in }, nil)
      var status = transcribe_init_backends_default()
      if status == TRANSCRIBE_OK { status = transcribe_model_load_file(path, nil, &model) }
      if status == TRANSCRIBE_OK { status = transcribe_session_init(model, nil, &session) }
      log(status == TRANSCRIBE_OK ? String(format: "ears: ready in %.1fs", -t.timeIntervalSinceNow) : "ears: model failed, " + text(status))
      DispatchQueue.main.async { MainActor.assumeIsolated { self.ready() } }
    }
  }
  // The engine stops the whole app on exit unless it has been let go first.
  func unload() { q.sync { closeMic(); transcribe_session_free(session); transcribe_model_free(model); session = nil; model = nil } }

  // `file` plays a 16 kHz wav in place of the microphone (for tests). The first `quiet` seconds from now are left out: the
  // start sound (Sounds.swift) is playing then, and isn't words.
  // `level`: how loud it is now, 0 to 1, about 20 times a second.
  @MainActor func start(file: URL? = nil, quiet: Double = 0, heard: @escaping @MainActor () -> Void, words: @escaping @MainActor (String) -> Void,
                        failed: @escaping @MainActor (String) -> Void, level: @escaping @MainActor (Float) -> Void = { _ in }) {
    turn += 1
    let me = turn
    let until = Date() + quiet
    let main: @Sendable (@escaping @MainActor () -> Void) -> Void = { f in DispatchQueue.main.async { MainActor.assumeIsolated { if self.turn == me { f() } } } }
    q.async { [self] in
      closeMic()
      active = me; shown = ""; hushUntil = .distantPast
      guard let session else { return main { failed("The speech model isn't loaded") } }
      transcribe_stream_reset(session)
      let status = transcribe_stream_begin(session, nil, nil)
      guard status == TRANSCRIBE_OK else { return main { failed("Speech to text: " + self.text(status)) } }
      let take: ([Float]) -> Void = { [self] pcm in
        let at = Date()
        if at < until { return }
        q.async { [self] in
          guard active == me, !pcm.isEmpty else { return }
          let sound = at < hushUntil ? [Float](repeating: 0, count: pcm.count) : pcm
          if at.timeIntervalSince(leveled) > 0.05 {
            leveled = at
            let rms = (sound.reduce(0) { $0 + $1 * $1 } / Float(sound.count)).squareRoot(), v = min(1, max(0, (20 * log10(max(rms, 1e-5)) + 55) / 40))      // -55 dB..-15 dB
            main { level(v) }
          }
          let s = transcribe_stream_feed(session, sound, Int32(sound.count), nil)
          if s != TRANSCRIBE_OK { active = 0; closeMic(); return main { failed("Speech to text: " + self.text(s)) } }
          let now = current()
          if now != shown { shown = now; main { words(now) } }
        }
      }
      do { if let file { try play(file, me, take) } else { try openMic(take) } }
      catch { active = 0; return main { failed(error.localizedDescription) } }
      main(heard)
    }
  }

  // Ends the turn and gives its final words. The microphone stays open a moment longer, to keep the end of the last word.
  @MainActor func finish(_ done: @escaping @MainActor (String) -> Void) {
    let me = turn
    q.asyncAfter(deadline: .now() + 0.15) { [self] in
      var out = ""
      if active == me, let session {
        closeMic()
        let s = transcribe_stream_finalize(session, nil)
        if s != TRANSCRIBE_OK { log("ears: finalize " + text(s)) }
        out = current(); active = 0
      }
      DispatchQueue.main.async { MainActor.assumeIsolated { if self.turn == me { done(out) } } }
    }
  }

  // What it hears for the next `secs` seconds is taken as silence (the start sound, played once a press turns out to be a
  // hold, after the microphone was already open). Silence, not left out, so the words around it stay where they were.
  @MainActor func hush(_ secs: Double) { let until = Date() + secs; q.async { [self] in hushUntil = until } }

  @MainActor func cancel() {
    turn += 1
    q.async { [self] in closeMic(); active = 0; if let session { transcribe_stream_reset(session) } }
  }

  private func current() -> String { String(cString: transcribe_full_text(session)).trimmingCharacters(in: .whitespacesAndNewlines) }
  private func text(_ s: transcribe_status) -> String { String(cString: transcribe_status_string(Int32(bitPattern: s.rawValue))) }

  // ---- sound in ----

  private func openMic(_ take: @escaping ([Float]) -> Void) throws {
    let engine = AVAudioEngine()   // a new one each time: it follows whichever microphone is the current one
    let input = engine.inputNode, from = input.outputFormat(forBus: 0)
    guard from.sampleRate > 0, from.channelCount > 0,
          let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: from.sampleRate, channels: 1, interleaved: false),
          let to = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Ears.rate, channels: 1, interleaved: false),
          let convert = AVAudioConverter(from: mono, to: to) else { throw Problem("No microphone") }
    input.installTap(onBus: 0, bufferSize: 2048, format: from) { buf, _ in
      let n = buf.frameLength
      guard n > 0, let data = buf.floatChannelData, let one = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: n),
            let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: AVAudioFrameCount(Double(n) * Ears.rate / from.sampleRate) + 64) else { return }
      one.frameLength = n
      let step = buf.stride                            // first channel only
      for i in 0..<Int(n) { one.floatChannelData![0][i] = data[0][i * step] }
      var given = false
      convert.convert(to: out, error: nil) { _, status in
        if given { status.pointee = .noDataNow; return nil }
        given = true; status.pointee = .haveData; return one
      }
      take(Array(UnsafeBufferPointer(start: out.floatChannelData![0], count: Int(out.frameLength))))
    }
    engine.prepare()
    try engine.start()
    mic = engine
  }
  private func closeMic() { mic?.inputNode.removeTap(onBus: 0); mic?.stop(); mic = nil }

  private func play(_ url: URL, _ me: Int, _ take: @escaping ([Float]) -> Void) throws {
    let f = try AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false)
    let buf = AVAudioPCMBuffer(pcmFormat: f.processingFormat, frameCapacity: AVAudioFrameCount(f.length))!
    try f.read(into: buf)
    let pcm = Array(UnsafeBufferPointer(start: buf.floatChannelData![0], count: Int(buf.frameLength)))
    Thread.detachNewThread {
      for i in stride(from: 0, to: pcm.count, by: 1600) { Thread.sleep(forTimeInterval: 0.1); take(Array(pcm[i..<min(i + 1600, pcm.count)])) }
    }
  }
}

struct Problem: LocalizedError { let errorDescription: String?; init(_ s: String) { errorDescription = s } }
