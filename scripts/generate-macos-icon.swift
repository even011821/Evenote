import AppKit

let arguments = CommandLine.arguments
guard arguments.count == 3 else {
  fputs("Usage: generate-macos-icon.swift <source.svg> <output.png>\n", stderr)
  exit(1)
}

let sourcePath = arguments[1]
let outputPath = arguments[2]
guard let source = NSImage(contentsOfFile: sourcePath) else {
  fputs("Unable to load source icon: \(sourcePath)\n", stderr)
  exit(1)
}

let canvasSize = NSSize(width: 1024, height: 1024)
let iconFrame = NSRect(x: 96, y: 96, width: 832, height: 832)
guard let bitmap = NSBitmapImageRep(
  bitmapDataPlanes: nil,
  pixelsWide: 1024,
  pixelsHigh: 1024,
  bitsPerSample: 8,
  samplesPerPixel: 4,
  hasAlpha: true,
  isPlanar: false,
  colorSpaceName: .deviceRGB,
  bytesPerRow: 0,
  bitsPerPixel: 0
) else {
  fputs("Unable to create icon bitmap\n", stderr)
  exit(1)
}

bitmap.size = canvasSize
guard let graphicsContext = NSGraphicsContext(bitmapImageRep: bitmap) else {
  fputs("Unable to create icon graphics context\n", stderr)
  exit(1)
}

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = graphicsContext
graphicsContext.imageInterpolation = .high
NSBezierPath(roundedRect: iconFrame, xRadius: 184, yRadius: 184).addClip()
source.draw(in: iconFrame, from: .zero, operation: .sourceOver, fraction: 1)
NSGraphicsContext.restoreGraphicsState()

guard let pngData = bitmap.representation(using: .png, properties: [:]) else {
  fputs("Unable to render macOS icon\n", stderr)
  exit(1)
}

do {
  try pngData.write(to: URL(fileURLWithPath: outputPath), options: .atomic)
} catch {
  fputs("Unable to write icon: \(error.localizedDescription)\n", stderr)
  exit(1)
}
