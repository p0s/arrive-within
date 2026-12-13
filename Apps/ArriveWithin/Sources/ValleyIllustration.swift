import SwiftUI

/// A still landscape outside the live Garden. It never represents earned growth.
struct ValleyIllustration: View {
  @Environment(\.colorScheme) private var scheme
  var compact = false

  var body: some View {
    Canvas { context, size in
      let w = size.width
      let h = size.height
      let night = scheme == .dark
      let mist = night ? Color(rgb: 0xFFA884) : Color(rgb: 0xFFE8AB)
      let sky = night ? Color(rgb: 0x272F60) : Color(rgb: 0x85C2CB)
      let water = night ? Color(rgb: 0x19455B) : Color(rgb: 0x488C8B)
      let ink = night ? Color(rgb: 0x0F273B) : Color(rgb: 0x164B50)
      let sun = CGPoint(x: w * (compact ? 0.74 : 0.59), y: h * 0.39)
      let horizon = h * 0.66
      let radius = min(w, h) * 0.115
      context.fill(Path(CGRect(origin: .zero, size: size)), with: .linearGradient(
        Gradient(colors: [sky, night ? Color(rgb: 0x9F7190) : Color(rgb: 0xD6E1C4), mist]),
        startPoint: .zero, endPoint: CGPoint(x: 0, y: horizon)))
      context.fill(Path(CGRect(origin: .zero, size: size)), with: .radialGradient(
        Gradient(colors: [mist, mist.opacity(0)]), center: sun, startRadius: radius,
        endRadius: radius * 3.8))
      context.fill(Path(ellipseIn: CGRect(x: sun.x - radius, y: sun.y - radius,
        width: radius * 2, height: radius * 2)), with: .color(Color(rgb: 0xFFF4CD)))

      for layer in 0..<4 {
        let t = CGFloat(layer)
        let base = 0.42 + 0.065 * t
        let color = [night ? Color(rgb: 0xA47080) : Color(rgb: 0x92B3A0),
          night ? Color(rgb: 0x69557B) : Color(rgb: 0x619899),
          night ? Color(rgb: 0x393F68) : Color(rgb: 0x346E77), ink][layer]
        var ridge = Path()
        ridge.move(to: CGPoint(x: 0, y: horizon))
        for i in 0...180 {
          let u = CGFloat(i) / 180
          let x = u * w
          let wave = sin(u * 9 + t * 4) * 0.062 + sin(u * 25 + t) * 0.017
          let detail = sin(u * 49 - t) * 0.008 + cos(u * 106 + t) * 0.004
          let y = h * (base + wave + detail + 0.07 - abs(u - 0.56) * 0.24)
          ridge.addLine(to: CGPoint(x: x, y: min(y, horizon)))
          if layer > 1, y < horizon {
            let tree = (0.012 + abs(sin(75 * u)) * 0.024) * h * (1 + 0.48 * sin(x))
            ridge.addLine(to: CGPoint(x: x + w / 360, y: y - tree))
            ridge.addLine(to: CGPoint(x: x + w / 180, y: y))
          }
        }
        ridge.addLine(to: CGPoint(x: w, y: horizon))
        ridge.closeSubpath()
        let haze = night ? Color(rgb: 0xBD8181) : Color(rgb: 0xCFDAB4)
        let foot = layer == 0 ? haze : color.opacity(0.48)
        context.fill(ridge, with: .linearGradient(Gradient(colors: [color, foot]),
          startPoint: CGPoint(x: 0, y: h * (base - 0.08)), endPoint: CGPoint(x: 0, y: horizon)))
      }

      context.fill(Path(CGRect(x: 0, y: horizon, width: w, height: h - horizon)),
        with: .linearGradient(Gradient(colors: [mist, water, ink]),
          startPoint: CGPoint(x: 0, y: horizon), endPoint: CGPoint(x: 0, y: h)))
      for i in 0..<58 {
        let t = CGFloat(i) / 58
        let y = horizon + t * h * 0.33
        let offset = sin(t * 133) * 0.53 + sin(t * 245) * 0.47
        let x = sun.x + offset * radius * (0.55 + 0.38 * t)
        let width = radius * (1.18 + sin(t * 84) * 0.68) * (1 - t)
        context.fill(Path(ellipseIn: CGRect(x: x - width / 2, y: y, width: width,
          height: max(0.7, h * 0.005))), with: .color(Color(rgb: 0xFFF5BE).opacity(0.9 - 0.7 * t)))
      }

      for edge in [false, true] {
        let scale: CGFloat = edge ? 0.76 : 1.0
        let span = w * (edge ? 0.39 : 0.54)
        func shore(_ u: CGFloat) -> CGPoint {
          let y = 0.72 + 0.27 * u - 0.042 * sin(5 * u) + 0.012 * sin(12 * u)
          return CGPoint(x: edge ? w - u * span : u * span, y: h * y)
        }
        var bank = Path()
        bank.move(to: CGPoint(x: shore(0).x, y: h))
        for step in 0...90 { bank.addLine(to: shore(CGFloat(step) / 90)) }
        bank.addLine(to: CGPoint(x: shore(1).x, y: h))
        bank.closeSubpath()
        context.fill(bank, with: .color(ink))
        for i in 0..<30 {
          let u = CGFloat(i) / 33
          let p = shore(u)
          let variation: CGFloat = sin(CGFloat(i * 15))
          let height = (0.29 + 0.12 * variation) * h * (1 - u) * scale
          let width = height * 0.18
          var fir = Path()
          fir.addRect(CGRect(x: p.x - width * 0.08, y: p.y - height * 0.72,
            width: width * 0.16, height: height * 0.82))
          for direction: CGFloat in [1, -1] {
            fir.move(to: CGPoint(x: p.x, y: p.y - height))
            for j in 1...7 {
              let t = CGFloat(j) / 7
              let y = p.y - height + t * height
              fir.addLine(to: CGPoint(x: p.x + direction * width * t, y: y))
              fir.addLine(to: CGPoint(x: p.x + direction * width * t * 0.44, y: y - height * 0.03))
            }
            fir.addLine(to: CGPoint(x: p.x - direction * width * 0.06, y: p.y + 2))
            fir.closeSubpath()
            context.fill(fir, with: .color(ink))
            fir = Path()
          }
        }
      }
    }
    .clipped()
    .accessibilityHidden(true)
    .allowsHitTesting(false)
  }
}

private extension Color {
  init(rgb: UInt32) {
    self.init(red: Double(rgb >> 16) / 255,
      green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
  }
}

#Preview("Valley") {
  VStack {
    ValleyIllustration().preferredColorScheme(.light)
    ValleyIllustration(compact: true).environment(\.colorScheme, .dark)
  }
}
