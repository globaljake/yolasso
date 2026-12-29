// What's on a live call's shared screen, in words, with Apple's Vision on this Mac, for helpers/call.mjs (node can't call
// Vision). The app runs itself as a helper for it: `YoLasso --see` (main.swift), and the page server finds it in YOLASSO_SEE
// (Run.swift). One JSON line in, one out, for as long as the server keeps it open:
//   in   {"file": "<a frame>.jpg", "out": "<where a redacted copy goes>"}
//   out  {"ok": true, "w", "h", "lines": [{"text", "x", "y", "w", "h"}] (top-left origin, 0…1), "labels": ["text", "screenshot", …],
//         "banners": [{"x", "y", "w", "h"}], "redacted": true when banners were blacked out in a copy at `out`}
// Banners: a notification at the top of the screen (a wide box in the top fifth with a line or two of text in it) is blacked
// out before the frame is kept or seen. What's sensitive in the words (passwords, card numbers) is call.mjs's to decide.
import AppKit
import Foundation
import Vision

enum See {
  struct Line: Codable { var text: String; var x, y, w, h: Double }
  struct Box: Codable { var x, y, w, h: Double }
  struct Result: Codable {
    var ok = true, w = 0, h = 0
    var lines: [Line] = [], labels: [String] = [], banners: [Box] = []
    var redacted = false
  }

  /// The loop: a request a line, until stdin closes.
  static func serve() -> Never {
    setvbuf(stdout, nil, _IOLBF, 0)
    while let l = readLine() {
      guard let d = l.data(using: .utf8), let m = try? JSONSerialization.jsonObject(with: d) as? [String: String], let file = m["file"] else {
        print("{\"ok\":false}"); continue
      }
      let r = autoreleasepool { look(file, redactTo: m["out"]) }
      if let r, let j = try? JSONEncoder().encode(r), let s = String(data: j, encoding: .utf8) { print(s) } else { print("{\"ok\":false}") }
    }
    exit(0)
  }

  /// One picture -> its words, labels and banners (blacked out in a copy at `redactTo`, when there are any). nil: not a picture.
  static func look(_ file: String, redactTo: String?) -> Result? {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: file) as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
    var r = Result(); r.w = image.width; r.h = image.height
    let text = VNRecognizeTextRequest(); text.recognitionLevel = .accurate; text.usesLanguageCorrection = true
    let kinds = VNClassifyImageRequest()
    let boxes = VNDetectRectanglesRequest()
    boxes.maximumObservations = 8; boxes.minimumAspectRatio = 0.05; boxes.maximumAspectRatio = 1; boxes.minimumSize = 0.2; boxes.minimumConfidence = 0.5
    boxes.quadratureTolerance = 20
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    try? handler.perform([text, kinds, boxes])
    // Vision's boxes have their origin at the bottom left: turned to top left here.
    r.lines = (text.results ?? []).compactMap { o in
      guard let t = o.topCandidates(1).first?.string, !t.isEmpty else { return nil }
      let b = o.boundingBox
      return Line(text: t, x: b.minX, y: 1 - b.maxY, w: b.width, h: b.height)
    }
    r.labels = (kinds.results ?? []).filter { $0.confidence > 0.3 }.prefix(5).map { $0.identifier }
    let rects = (boxes.results ?? []).map { o -> Box in let b = o.boundingBox; return Box(x: b.minX, y: 1 - b.maxY, w: b.width, h: b.height) }
    r.banners = banners(rects, r.lines, aspect: Double(image.height) / Double(max(1, image.width)))
    if !r.banners.isEmpty, let out = redactTo, blackOut(image, r.banners, to: out) { r.redacted = true }
    return r
  }

  /// Pure: the boxes and lines of a screen -> the notification banners on it. A banner: nearly as wide as the screen (80% or
  /// more), its top in the top fifth, not too tall (3–22% of the height), with text in it. On a landscape screen the same,
  /// from 40% wide (a banner there is narrower).
  static func banners(_ rects: [Box], _ lines: [Line], aspect: Double) -> [Box] {
    let wide = aspect >= 1 ? 0.8 : 0.4
    return rects.filter { b in
      b.w >= wide && b.y <= 0.2 && b.h >= 0.03 && b.h <= 0.22
        && lines.contains { l in l.y + l.h / 2 > b.y && l.y + l.h / 2 < b.y + b.h && l.x + l.w / 2 > b.x && l.x + l.w / 2 < b.x + b.w }
    }.map { Box(x: max(0, $0.x - 0.01), y: max(0, $0.y - 0.005), w: min(1, $0.w + 0.02), h: min(1, $0.h + 0.01)) }
  }

  /// A copy with those boxes painted black, as a JPEG at `to`.
  static func blackOut(_ image: CGImage, _ boxes: [Box], to: String) -> Bool {
    let w = image.width, h = image.height
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    ctx.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    for b in boxes { ctx.fill(CGRect(x: b.x * Double(w), y: (1 - b.y - b.h) * Double(h), width: b.w * Double(w), height: b.h * Double(h))) }
    guard let out = ctx.makeImage(), let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: to) as CFURL, "public.jpeg" as CFString, 1, nil) else { return false }
    CGImageDestinationAddImage(dest, out, [kCGImageDestinationLossyCompressionQuality: 0.75] as CFDictionary)
    return CGImageDestinationFinalize(dest)
  }
}
