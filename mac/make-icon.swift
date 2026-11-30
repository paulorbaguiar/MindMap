// Draws the MindMap app icon (1024x1024 PNG). Usage: swift make-icon.swift out.png
import Cocoa

let size: CGFloat = 1024
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon.png"
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size),
                           bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                           colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext

func rgb(_ hex: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
             blue: CGFloat(hex & 0xff) / 255, alpha: 1)
}

// macOS icon grid: 824pt rounded square centred in 1024.
let tile = NSRect(x: 100, y: 100, width: 824, height: 824)
let shape = NSBezierPath(roundedRect: tile, xRadius: 185, yRadius: 185)
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: NSColor.black.withAlphaComponent(0.35).cgColor)
rgb(0x1E2235).setFill(); shape.fill()
ctx.restoreGState()
shape.addClip()
NSGradient(starting: rgb(0x2B3150), ending: rgb(0x151827))!.draw(in: tile, angle: -90)

let center = CGPoint(x: 512, y: 512)
let leaves: [(CGPoint, UInt32)] = [
    (CGPoint(x: 268, y: 700), 0xF6AE5B), (CGPoint(x: 760, y: 720), 0x6CC6A0),
    (CGPoint(x: 250, y: 330), 0x7AA7F7), (CGPoint(x: 770, y: 300), 0xF0789A),
]
for (p, hex) in leaves {
    let path = NSBezierPath()
    path.move(to: center)
    path.curve(to: p, controlPoint1: CGPoint(x: (center.x + p.x) / 2, y: center.y),
               controlPoint2: CGPoint(x: (center.x + p.x) / 2, y: p.y))
    path.lineWidth = 26; path.lineCapStyle = .round
    rgb(hex).withAlphaComponent(0.85).setStroke(); path.stroke()
}
for (p, hex) in leaves {
    rgb(hex).setFill()
    NSBezierPath(ovalIn: NSRect(x: p.x - 62, y: p.y - 62, width: 124, height: 124)).fill()
}
rgb(0xF4F1EA).setFill()
NSBezierPath(ovalIn: NSRect(x: center.x - 118, y: center.y - 118, width: 236, height: 236)).fill()
rgb(0x2B3150).setFill()
NSBezierPath(ovalIn: NSRect(x: center.x - 46, y: center.y - 46, width: 92, height: 92)).fill()

NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
