import ActivityKit

/// What the app tells the lock screen and Dynamic Island about the running game.
struct GameActivity: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var total: String
        var players: Int

        var playersText: String { "\(players) \(players == 1 ? "player" : "players")" }
    }

    var gameID: String
    var name: String
}
