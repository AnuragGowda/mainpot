import SwiftUI

/// The card character, with his happy squint. The paths are the web's own (AceDrawing).
struct Ace: View {
    enum Pose { case glad, won }
    var pose = Pose.glad

    var body: some View {
        let shapes = pose == .glad ? AceDrawing.glad : AceDrawing.won
        ZStack {
            ForEach(shapes.indices, id: \.self) { index in
                // The card and the last shape are lilac, the face and corner letter plum.
                AceShape(commands: shapes[index].commands, values: shapes[index].values)
                    .fill(index == 0 || index == 5 ? Color.lilac : .plum, style: FillStyle(eoFill: index == 1))
            }
        }
        .aspectRatio(330.0 / 378.0, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

private struct AceShape: Shape {
    let commands: String
    let values: [Double]

    func path(in rect: CGRect) -> Path {
        // The web's viewBox: 60 0 330 378.
        let scale = rect.width / 330
        var index = 0
        func point() -> CGPoint {
            defer { index += 2 }
            return CGPoint(x: rect.minX + (values[index] - 60) * scale, y: rect.minY + values[index + 1] * scale)
        }
        var path = Path()
        for command in commands {
            switch command {
            case "M": path.move(to: point())
            case "L": path.addLine(to: point())
            case "Q":
                let control = point()
                path.addQuadCurve(to: point(), control: control)
            case "C":
                let first = point(), second = point()
                path.addCurve(to: point(), control1: first, control2: second)
            default: path.closeSubpath()
            }
        }
        return path
    }
}
