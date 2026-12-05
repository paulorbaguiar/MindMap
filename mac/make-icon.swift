// Draws the MindMap app icon (1024x1024 PNG). Usage: swift make-icon.swift out.png
// The mark is the same as src/Logo.tsx: a soft cookie center with four petals
// swirling around it, on a blue-violet-magenta tile.
import Cocoa

let size: CGFloat = 1024
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon.png"
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size),
                           bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                           colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
             blue: CGFloat(hex & 0xff) / 255, alpha: a)
}

// macOS icon grid: an 824pt rounded square centred in 1024.
let tile = NSRect(x: 100, y: 100, width: 824, height: 824)
let shape = NSBezierPath(roundedRect: tile, xRadius: 185, yRadius: 185)
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -14), blur: 30, color: NSColor.black.withAlphaComponent(0.3).cgColor)
rgb(0x5a4fe0).setFill(); shape.fill()
ctx.restoreGState()

ctx.saveGState()
shape.addClip()
// diagonal gradient, top-left blue to bottom-right magenta
NSGradient(colors: [rgb(0x4f6cf0), rgb(0x6a4fd8), rgb(0xb8306a)], atLocations: [0, 0.55, 1], colorSpace: .sRGB)!
    .draw(in: tile, angle: -45)
// a soft light from the top
NSGradient(colors: [rgb(0xffffff, 0.12), rgb(0xffffff, 0)], atLocations: [0, 1], colorSpace: .sRGB)!
    .draw(in: NSRect(x: 100, y: 512, width: 824, height: 412), angle: -90)
// a faint glow behind the flower
NSGradient(colors: [rgb(0xffffff, 0.16), rgb(0xffffff, 0)], atLocations: [0, 1], colorSpace: .sRGB)!
    .draw(fromCenter: CGPoint(x: 512, y: 512), radius: 0, toCenter: CGPoint(x: 512, y: 512), radius: 380, options: [])
ctx.restoreGState()

// The mark, in its 100x100 box, scaled into the middle of the tile (y flipped).
let markSize: CGFloat = 600
let origin = CGPoint(x: 512 - markSize / 2, y: 512 - markSize / 2)
func P(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: origin.x + x / 100 * markSize, y: origin.y + (100 - y) / 100 * markSize) }
let k = markSize / 100

// One layer with one shared shadow; each part first erases a thin ring around
// itself (so the parts read as separate, with the tile showing between them).
let gap = 3 * k
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 30, color: NSColor.black.withAlphaComponent(0.25).cgColor)
ctx.beginTransparencyLayer(auxiliaryInfo: nil)
func part(_ path: NSBezierPath, _ color: NSColor) {
    ctx.saveGState(); ctx.setBlendMode(.clear); path.lineWidth = gap * 2; path.stroke(); path.fill(); ctx.restoreGState()
    color.setFill(); path.fill()
}
let tones: [UInt32] = [0x9fb4ff, 0x7ee0a3, 0xf7c64a, 0xff9cc0]
for i in 0..<4 {
    let a = (-45 + Double(i) * 90) * Double.pi / 180
    let cx = 50 + 25 * cos(a), cy = 50 + 25 * sin(a)
    let rot = -45 + Double(i) * 90 + 35
    let c = P(CGFloat(cx), CGFloat(cy))
    let w = 38 * k, h = 22 * k
    let pill = NSBezierPath(roundedRect: NSRect(x: -w / 2, y: -h / 2, width: w, height: h), xRadius: h / 2, yRadius: h / 2)
    var t = AffineTransform(translationByX: c.x, byY: c.y)
    t.rotate(byRadians: CGFloat(-rot * Double.pi / 180)) // y is flipped, so turn the other way
    pill.transform(using: t)
    part(pill, rgb(tones[i]))
}
// the center: a soft 8-scallop cookie
let center = NSBezierPath()
for i in 0...360 {
    let a = Double(i) / 360 * 2 * Double.pi
    let r = 17 + 1.3 * cos(8 * a)
    let p = P(CGFloat(50 + r * cos(a)), CGFloat(50 + r * sin(a)))
    if i == 0 { center.move(to: p) } else { center.line(to: p) }
}
center.close()
part(center, rgb(0xffffff))
ctx.endTransparencyLayer()

NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
