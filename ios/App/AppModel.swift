import ActivityKit
import MainpotKit
import SwiftUI

/// A message along the bottom, with the way back when there is one.
struct Notice: Identifiable {
    let id = UUID()
    let message: String
    var undo: (@MainActor () -> Void)?
}

/// What the new game sheet starts from.
struct NewGame: Identifiable {
    let id = UUID()
    var name: String
    var buyIn: Int
}

@MainActor @Observable
final class AppModel {
    private(set) var saved = Saved()
    /// The file is there but cannot be read, so nothing may be written over it.
    private(set) var unreadable = false
    var path: [String] = []
    var newGame: NewGame?
    var notice: Notice?
    /// Each of these gives one tap on the wrist.
    private(set) var rebuys = 0
    private(set) var finishes = 0

    private let file = URL.applicationSupportDirectory.appending(path: "ledger.json")
    private var activityTask: Task<Void, Never>?

    init() {
        // The UI tests start from an empty phone.
        if ProcessInfo.processInfo.arguments.contains("-reset") { try? FileManager.default.removeItem(at: file) }
        do { saved = try Saved.load(from: file) } catch { unreadable = true }
        showRunningGame()
    }

    var openGames: [Game] { saved.games.filter { $0.isOpen() }.sorted { $0.createdAt > $1.createdAt } }

    func game(_ id: String) -> Game? { saved.games.first { $0.id == id } }

    /// Changes one game and saves it. A refusal or a failed save changes nothing and says why.
    @discardableResult
    func change<T>(_ id: String, _ work: (inout Game) throws -> T) -> T? {
        guard let index = saved.games.firstIndex(where: { $0.id == id }) else { return nil }
        let before = saved.games[index].status
        var next = saved
        do {
            let result = try work(&next.games[index])
            try keep(next)
            let status = saved.games[index].status
            // An offer to undo belongs to the stage it was made in.
            if status != before { notice = nil }
            if status == .ended && before != .ended { finishes += 1 }
            return result
        } catch {
            say(error.localizedDescription)
            return nil
        }
    }

    func start(name: String, host: String, buyIn: Int) throws {
        let game = try Game(name: name, host: host, buyIn: buyIn)
        var next = saved
        next.games.append(game)
        next.playerName = game.host.name
        next.lastBuyIn = buyIn
        try keep(next)
        path = [game.id]
    }

    private func keep(_ next: Saved) throws {
        do { try next.write(to: file) } catch {
            throw LedgerError("This change was not saved. Free some space on your iPhone, then try again.")
        }
        saved = next
        showRunningGame()
    }

    /// The table's buy-in for one player, with the way back.
    func rebuy(_ gameID: String, _ playerID: String) {
        guard let entry = change(gameID, { try $0.addBuyIn(playerID) }), let game = game(gameID) else { return }
        rebuys += 1
        say("Added \(money(game.buyIn)) for \(game.name(of: playerID))") { [weak self] in
            self?.change(gameID) { try $0.setRemoved(entry, true) }
        }
    }

    func say(_ message: String, undo: (@MainActor () -> Void)? = nil) {
        notice = Notice(message: message, undo: undo)
        AccessibilityNotification.Announcement(message).post()
    }

    /// The Live Activity follows the newest game being played, and ends with it.
    private func showRunningGame() {
        let running = saved.games.filter { $0.status == .active }.max { $0.createdAt < $1.createdAt }
        let shown = running.map {
            (GameActivity(gameID: $0.id, name: $0.name), GameActivity.ContentState(total: money($0.total), players: $0.players.count))
        }
        let previous = activityTask
        // One after the other, so an older total never lands last.
        activityTask = Task {
            await previous?.value
            await Self.show(shown)
        }
    }

    private nonisolated static func show(_ shown: (GameActivity, GameActivity.ContentState)?) async {
        var current = false
        for activity in Activity<GameActivity>.activities {
            if let shown, activity.attributes.gameID == shown.0.gameID, activity.activityState == .active {
                current = true
                await activity.update(ActivityContent(state: shown.1, staleDate: nil))
            } else {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
        guard let shown, !current, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        // Refused when the app is not in front; the next change asks again.
        _ = try? Activity.request(attributes: shown.0, content: ActivityContent(state: shown.1, staleDate: nil))
    }
}
