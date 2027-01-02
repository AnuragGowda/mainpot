import SwiftUI

/// The web app's colours (app/globals.css).
extension Color {
    static let plum = Color(hex: 0x5A2A6B)
    static let deepPlum = Color(hex: 0x4B2159)
    static let lilac = Color(hex: 0xD9B8E8)
    static let soft = Color(hex: 0xF6F3F7)
    static let ink = Color(hex: 0x1D1A19)
    static let muted = Color(hex: 0x575456)
    static let hairline = Color(hex: 0xEBE6E9)
    static let rule = Color(hex: 0xA79FAE)
    static let fieldBorder = Color(hex: 0x8D8589)

    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// Gabarito for words and Caprasimo for the wordmark, both growing with Dynamic Type.
extension Font {
    static func words(_ style: TextStyle, bold: Bool = false) -> Font {
        let size: CGFloat = switch style {
        case .largeTitle: 34
        case .title: 28
        case .title2: 22
        case .title3: 19
        case .subheadline: 15
        case .footnote: 13
        default: 17
        }
        return .custom(bold ? "Gabarito-ExtraBold" : "Gabarito-Medium", size: size, relativeTo: style)
    }

    static func logo(_ size: CGFloat) -> Font {
        .custom("Caprasimo-Regular", size: size, relativeTo: .largeTitle)
    }
}
