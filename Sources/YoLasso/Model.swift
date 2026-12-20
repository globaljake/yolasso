import CryptoKit
import Foundation

// The speech model: downloaded once from Hugging Face, checked against its known fingerprint, then kept.
@MainActor final class Model: NSObject, URLSessionDownloadDelegate {
  enum State: Equatable { case missing, loading(Double), checking, ready, failed(String) }
  private(set) var state: State = Paths.model() == nil ? .missing : .ready
  var changed: () -> Void = {}

  // Parakeet Unified English 0.6B (NVIDIA), 8-bit. The exact version, so the file can't change under us.
  private static let url = URL(string: "https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf/resolve/843b1b175ace04f5a89d379c79e2518c0d065b25/parakeet-unified-en-0.6b-Q8_0.gguf")!
  nonisolated private static let sha = "4b50b6dd862bf6e346929aaf4f5eaacec003bfa3f56462d6c874b41ef2f38795"
  private static let size = 731_357_568.0
  private var session: URLSession?, resume: Data?

  func download() {
    switch state { case .missing, .failed: break; default: return }
    session = session ?? URLSession(configuration: .default, delegate: self, delegateQueue: nil)
    (resume.map { session!.downloadTask(withResumeData: $0) } ?? session!.downloadTask(with: Self.url)).resume()
    resume = nil; to(.loading(0))
  }
  private func to(_ s: State) { if state != s { state = s; changed() } }
  var text: String {
    switch state {
    case .missing: ""
    case .loading(let p): "Getting the speech model: \(Int(p * Self.size / 1e6)) of \(Int(Self.size / 1e6)) MB"
    case .checking: "Checking the download…"
    case .ready: "Ready"
    case .failed(let why): why
    }
  }

  nonisolated private func main(_ f: @escaping @MainActor () -> Void) { DispatchQueue.main.async { MainActor.assumeIsolated(f) } }
  nonisolated func urlSession(_: URLSession, downloadTask _: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten n: Int64, totalBytesExpectedToWrite _: Int64) {
    let p = (Double(n) / 7_313_575.68).rounded() / 100     // whole percents
    main { if case .loading = self.state { self.to(.loading(p)) } }
  }
  // The file is gone when this returns, so it is checked and moved here.
  nonisolated func urlSession(_: URLSession, downloadTask t: URLSessionDownloadTask, didFinishDownloadingTo tmp: URL) {
    main { self.to(.checking) }
    var ok = false
    if (t.response as? HTTPURLResponse).map({ 200..<300 ~= $0.statusCode }) == true, Self.fingerprint(tmp) == Self.sha {
      let final = URL(fileURLWithPath: Paths.data + "/model.gguf")
      try? FileManager.default.removeItem(at: final)
      ok = (try? FileManager.default.moveItem(at: tmp, to: final)) != nil
    }
    main { [ok] in log("model: \(ok ? "downloaded" : "bad download")"); self.to(ok ? .ready : .failed("That download didn't come through right.")) }
  }
  nonisolated func urlSession(_: URLSession, task _: URLSessionTask, didCompleteWithError e: Error?) {
    guard let e else { return }
    let part = (e as NSError).userInfo[NSURLSessionDownloadTaskResumeData] as? Data, why = e.localizedDescription
    main { log("model: \(why)"); self.resume = part; self.to(.failed(why)) }
  }
  nonisolated private static func fingerprint(_ u: URL) -> String? {
    guard let f = try? FileHandle(forReadingFrom: u) else { return nil }
    var h = SHA256(), more = true
    while more { autoreleasepool { let d = (try? f.read(upToCount: 4 << 20)) ?? Data(); more = !d.isEmpty; h.update(data: d) } }
    return h.finalize().map { String(format: "%02x", $0) }.joined()
  }
}
