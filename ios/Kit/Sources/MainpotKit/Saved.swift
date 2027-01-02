import Foundation

/// Everything the phone keeps, in one file.
public struct Saved: Codable, Equatable, Sendable {
    public var games: [Game] = []
    public var playerName = ""
    public var lastBuyIn = 2000

    public init() {}

    /// Throws on a file it cannot read, so that nothing is written over it.
    public static func load(from file: URL) throws -> Saved {
        guard FileManager.default.fileExists(atPath: file.path) else { return Saved() }
        return try JSONDecoder().decode(Saved.self, from: Data(contentsOf: file))
    }

    public func write(to file: URL) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(self).write(to: file, options: .atomic)
    }
}
