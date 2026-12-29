// Checks the live call's screen reader (Sources/YoLasso/See.swift) on pictures it draws itself: the words on a screen, a
// notification banner at its top found and blacked out (and a title bar that isn't one left alone), and the banner rule.
//   mkdir -p .build/w && swiftc -swift-version 5 -parse-as-library checks/seeing.swift Sources/YoLasso/See.swift -o .build/w/seeing && .build/w/seeing
import AppKit
import Foundation

@main struct SeeCheck {
  static var failed = 0, passed = 0
  static func check(_ ok: Bool, _ what: String) { if ok { passed += 1 } else { failed += 1; print("✗ \(what)") } }

  /// A phone-sized screen: white, a title, a line of body text, and (when `banner`) a grey rounded box near the top with a
  /// message in it, like a notification.
  static func screen(banner: Bool, to file: String) {
    let w = 720, h = 1560
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    ctx.setFillColor(.white); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    func text(_ s: String, _ x: CGFloat, _ yFromTop: CGFloat, _ size: CGFloat) {
      (s as NSString).draw(at: NSPoint(x: x, y: CGFloat(h) - yFromTop - size), withAttributes: [.font: NSFont.systemFont(ofSize: size), .foregroundColor: NSColor.black])
    }
    text("Settings", 40, 260, 44)
    text("Build failed: missing API key", 40, 700, 34)
    if banner {
      let box = CGRect(x: 20, y: CGFloat(h) - 60 - 170, width: 680, height: 170)
      ctx.setFillColor(CGColor(gray: 0.55, alpha: 1)); ctx.addPath(CGPath(roundedRect: box, cornerWidth: 36, cornerHeight: 36, transform: nil)); ctx.fillPath()
      text("MESSAGES", 60, 90, 26); text("Sam: are we still on for lunch?", 60, 140, 30)
    }
    NSGraphicsContext.current = nil
    let img = ctx.makeImage()!, dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: file) as CFURL, "public.jpeg" as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, img, nil); _ = CGImageDestinationFinalize(dest)
  }

  static func grey(_ file: String, x: Double, y: Double) -> Double {
    let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: file) as CFURL, nil)!, img = CGImageSourceCreateImageAtIndex(src, 0, nil)!
    let rep = NSBitmapImageRep(cgImage: img), c = rep.colorAt(x: Int(x * Double(img.width)), y: Int(y * Double(img.height)))!
    return Double(c.usingColorSpace(.sRGB)!.brightnessComponent)
  }

  static func main() {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("yolasso-see-\(getpid())").path
    try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(atPath: dir) }
    // The rule, pure.
    let line = See.Line(text: "Sam: hi", x: 0.1, y: 0.08, w: 0.5, h: 0.02)
    check(See.banners([See.Box(x: 0.03, y: 0.04, w: 0.94, h: 0.11)], [line], aspect: 2.1).count == 1, "a wide box at the top with text: a banner")
    check(See.banners([See.Box(x: 0.03, y: 0.04, w: 0.94, h: 0.11)], [], aspect: 2.1).isEmpty, "no text in it: not one")
    check(See.banners([See.Box(x: 0.03, y: 0.5, w: 0.94, h: 0.11)], [See.Line(text: "x", x: 0.1, y: 0.55, w: 0.5, h: 0.02)], aspect: 2.1).isEmpty, "in the middle: not one")
    check(See.banners([See.Box(x: 0.3, y: 0.04, w: 0.4, h: 0.11)], [See.Line(text: "x", x: 0.4, y: 0.08, w: 0.1, h: 0.02)], aspect: 2.1).isEmpty, "narrow on a phone: not one")
    // A real picture: words read, the banner found and blacked out, the rest as it was.
    let plain = dir + "/plain.jpg", note = dir + "/note.jpg", out = dir + "/out.jpg"
    screen(banner: false, to: plain); screen(banner: true, to: note)
    let p = See.look(plain, redactTo: out)
    check(p?.lines.contains { $0.text.contains("missing API key") } == true, "reads the words: \(p?.lines.map(\.text) ?? [])")
    check(p?.banners.isEmpty == true && p?.redacted == false && !FileManager.default.fileExists(atPath: out), "no banner: nothing blacked out")
    let n = See.look(note, redactTo: out)
    check(n?.banners.count == 1 && n?.redacted == true, "the banner is found: \(n?.banners ?? [])")
    check(grey(out, x: 0.5, y: 0.1) < 0.1, "and black in the copy")
    check(grey(out, x: 0.5, y: 0.6) > 0.9, "the rest of the screen as it was")
    check(n?.lines.contains { $0.text.contains("missing API key") } == true, "the body still read")
    check(See.look(dir + "/nope.jpg", redactTo: nil) == nil, "not a picture: nil")
    print(failed == 0 ? "✓ see: \(passed) checks" : "✗ \(failed) of \(passed + failed) failed")
    exit(failed == 0 ? 0 : 1)
  }
}
