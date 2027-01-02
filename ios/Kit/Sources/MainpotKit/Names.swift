import Foundation

// The rules of lib/name-validation.ts.

public let gameNameLimit = 40
public let playerNameLimit = 32

private let invisible: [ClosedRange<UInt32>] = [
    0xAD...0xAD, 0x34F...0x34F, 0x61C...0x61C, 0x180E...0x180E, 0x200B...0x200F, 0x202A...0x202E,
    0x2060...0x206F, 0xFE00...0xFE0F, 0xFEFF...0xFEFF,
]

/// Spacing, case and Unicode width cannot tell two people apart.
public func nameKey(_ value: String) -> String {
    let visible = value.precomposedStringWithCompatibilityMapping.unicodeScalars
        .filter { scalar in !invisible.contains { $0.contains(scalar.value) } }
    return String(String.UnicodeScalarView(visible)).precomposedStringWithCompatibilityMapping
        .split(whereSeparator: \.isWhitespace).joined(separator: " ").lowercased()
}

private func nameError(_ value: String, label: String, limit: Int, required: String) -> String? {
    let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return required }
    if nameKey(trimmed).isEmpty { return "\(label) must include a visible character." }
    if value.unicodeScalars.contains(where: { $0.value < 0x20 || (0x7F...0x9F).contains($0.value) || $0.value == 0x2028 || $0.value == 0x2029 }) {
        return "\(label) cannot contain line breaks or control characters."
    }
    if trimmed.unicodeScalars.count > limit { return "\(label) must be \(limit) characters or fewer." }
    return nil
}

public func gameNameError(_ value: String) -> String? {
    nameError(value, label: "Game name", limit: gameNameLimit, required: "Enter a game name.")
}

public func playerNameError(_ value: String) -> String? {
    nameError(value, label: "Player name", limit: playerNameLimit, required: "Enter your name.")
}
