import Foundation

/// A refusal, in the words the screen shows.
public struct LedgerError: LocalizedError, Equatable {
    public let message: String
    public init(_ message: String) { self.message = message }
    public var errorDescription: String? { message }
}

public struct Player: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var name: String
}

public struct BuyIn: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var playerID: String
    public var cents: Int
    public var isRebuy: Bool
    public var at: Date
    public var removed = false
}

public struct LogEntry: Equatable, Identifiable, Sendable {
    public let id: String
    public let text: String
    public let at: Date
    public let removed: Bool
}

public enum Status: String, Codable, Sendable { case active, settling, ended }

/// One night's ledger. The first player is the host, who holds the phone.
public struct Game: Codable, Equatable, Identifiable, Sendable {
    public private(set) var id = UUID().uuidString
    public private(set) var name: String
    public private(set) var buyIn: Int
    public private(set) var createdAt: Date
    public private(set) var status = Status.active
    public private(set) var players: [Player] = []
    public private(set) var buyIns: [BuyIn] = []
    /// Chips each player has left, once typed.
    public private(set) var counts: [String: Int] = [:]
    /// True after going back to the game, until the counts are locked again.
    public private(set) var countsAreOld = false
    /// The split of a count difference the host agreed to.
    private var agreedSplit: [String: Int]?
    public private(set) var endedAt: Date?
    /// Who everyone pays through; nil when they pay each other.
    public private(set) var bank: String?
    private var paid: Set<String> = []

    public static let maxPlayers = 12
    public static let openFor: TimeInterval = 48 * 3600

    public init(name: String, host: String, buyIn: Int, at date: Date = .now) throws {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let error = gameNameError(name) { throw LedgerError(error) }
        guard buyIn > 0, buyIn <= maxCents else { throw LedgerError("Enter the buy-in.") }
        self.name = name
        self.buyIn = buyIn
        createdAt = date
        try addPlayer(host, buyIn: buyIn, at: date)
    }

    public var host: Player { players[0] }
    public func name(of id: String) -> String { players.first { $0.id == id }?.name ?? "A player" }

    public func invested(_ id: String) -> Int {
        buyIns.filter { $0.playerID == id && !$0.removed }.reduce(0) { $0 + $1.cents }
    }

    /// Money in play.
    public var total: Int { buyIns.filter { !$0.removed }.reduce(0) { $0 + $1.cents } }

    @discardableResult
    public mutating func addPlayer(_ name: String, buyIn: Int, at date: Date = .now) throws -> String {
        try require(.active, "This game has already ended.")
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let error = playerNameError(name) { throw LedgerError(error) }
        guard buyIn >= 0, buyIn <= maxCents else { throw LedgerError("Enter the buy-in.") }
        if players.contains(where: { nameKey($0.name) == nameKey(name) }) {
            throw LedgerError("There’s already a \(name) here.")
        }
        guard players.count < Self.maxPlayers else {
            throw LedgerError("This game already has the maximum number of players.")
        }
        let player = Player(id: UUID().uuidString, name: name)
        players.append(player)
        if buyIn > 0 { append(player.id, cents: buyIn, at: date) }
        return player.id
    }

    /// The table's buy-in for one player; returns the entry, to take it back.
    @discardableResult
    public mutating func addBuyIn(_ playerID: String, at date: Date = .now) throws -> String {
        try requireOpenLedger()
        guard players.contains(where: { $0.id == playerID }) else { throw LedgerError("The buy-in player is not in this game.") }
        return append(playerID, cents: buyIn, at: date)
    }

    @discardableResult
    private mutating func append(_ playerID: String, cents: Int, at date: Date) -> String {
        let entry = BuyIn(
            id: UUID().uuidString, playerID: playerID, cents: cents,
            isRebuy: buyIns.contains { $0.playerID == playerID && !$0.removed }, at: date
        )
        buyIns.append(entry)
        return entry.id
    }

    public mutating func setRemoved(_ entryID: String, _ removed: Bool) throws {
        try requireOpenLedger()
        guard let index = buyIns.firstIndex(where: { $0.id == entryID }) else { return }
        buyIns[index].removed = removed
    }

    /// Newest first.
    public var log: [LogEntry] {
        buyIns.reversed().map { entry in
            LogEntry(
                id: entry.id,
                text: "\(name(of: entry.playerID)) \(entry.isRebuy ? "rebought" : "bought in for") \(money(entry.cents))",
                at: entry.at, removed: entry.removed
            )
        }
    }

    // MARK: Counting

    public mutating func startCounting() throws {
        try require(.active, "This game has already ended.")
        status = .settling
    }

    public mutating func keepPlaying() throws {
        try require(.settling, "This game is not being counted.")
        status = .active
        countsAreOld = !counts.isEmpty
    }

    /// Nil forgets the count. Someone who put nothing in needs none.
    public mutating func setCount(_ playerID: String, _ cents: Int?) throws {
        try require(.settling, "Finalized games are read-only.")
        if let cents, cents < 0 || cents > maxCents { throw LedgerError("Enter a valid amount.") }
        counts[playerID] = cents
    }

    public func count(_ playerID: String) -> Int? {
        counts[playerID] ?? (invested(playerID) == 0 ? 0 : nil)
    }

    public var missingCounts: [Player] { players.filter { count($0.id) == nil } }
    public var counted: Int { players.reduce(0) { $0 + (count($1.id) ?? 0) } }
    /// Buy-ins minus counted chips: positive when chips are missing.
    public var difference: Int { total - counted }

    private var rawNets: [Net] { players.map { Net(id: $0.id, cents: (count($0.id) ?? 0) - invested($0.id)) } }

    public var proposedSplit: [String: Int] {
        let amounts = buyIns.filter { !$0.removed }.map(\.cents) + players.compactMap { count($0.id) }
        return splitShares(rawNets, difference: difference, wholeDollars: amounts.allSatisfy { $0 % 100 == 0 })
    }

    public mutating func split() throws {
        try require(.settling, "Finalized games are read-only.")
        agreedSplit = proposedSplit
    }

    /// True while the agreed split still settles the counts.
    public var splitStands: Bool {
        difference != 0 && agreedSplit?.isEmpty == false && agreedSplit == proposedSplit
    }

    public var canSeeWhoPays: Bool { missingCounts.isEmpty && (difference == 0 || splitStands) }

    /// Results with any agreed split, biggest winner first.
    public var results: [Net] { largestFirst(nets) { $0.cents } }

    private var nets: [Net] {
        splitStands ? apply(proposedSplit, to: rawNets, difference: difference) : rawNets
    }

    // MARK: Paying

    public func payments(through bank: String?) -> [Transfer] {
        bank.map { bankTransfers(nets, bank: $0) } ?? minTransfers(nets)
    }

    public var payments: [Transfer] { payments(through: bank) }

    public mutating func finish(bank: String?, at date: Date = .now) throws {
        try require(.settling, "Finalized games are read-only.")
        guard canSeeWhoPays else { throw LedgerError("A count changed. Fix a count to carry on.") }
        status = .ended
        self.bank = bank
        endedAt = date
        countsAreOld = false
    }

    private func key(_ transfer: Transfer) -> String { "\(transfer.from):\(transfer.to):\(transfer.cents)" }
    public func isPaid(_ transfer: Transfer) -> Bool { paid.contains(key(transfer)) }
    public var unpaid: [Transfer] { payments.filter { !isPaid($0) } }

    public mutating func mark(_ transfer: Transfer, paid isPaid: Bool) {
        if isPaid { paid.insert(key(transfer)) } else { paid.remove(key(transfer)) }
    }

    public var closesAt: Date? { endedAt?.addingTimeInterval(Self.openFor) }

    /// Open until every payment is marked, or for 48 hours after the count was locked.
    public func isOpen(at date: Date = .now) -> Bool {
        guard let closesAt else { return true }
        return !unpaid.isEmpty && date < closesAt
    }

    /// The way back to the count: not under a marked payment, nor once closed by time.
    public func canReopenCount(at date: Date = .now) -> Bool {
        status == .ended && date < (closesAt ?? date) && !payments.contains(where: isPaid)
    }

    public mutating func reopenCount(at date: Date = .now) throws {
        guard canReopenCount(at: date) else { throw LedgerError("To fix a count, unmark the paid payments first.") }
        status = .settling
        endedAt = nil
        bank = nil
    }

    // MARK: Closing early

    /// "Everyone gets back what they put in" holds while no chips have been counted.
    public var canCloseEven: Bool {
        status != .ended && players.allSatisfy { counts[$0.id] == nil || invested($0.id) == 0 }
    }

    public mutating func closeEven(at date: Date = .now) throws {
        guard canCloseEven else { return }
        status = .settling
        for player in players { counts[player.id] = invested(player.id) }
        try finish(bank: nil, at: date)
    }

    private func require(_ wanted: Status, _ message: String) throws {
        guard status == wanted else { throw LedgerError(message) }
    }

    private func requireOpenLedger() throws {
        guard status != .ended else { throw LedgerError("Finalized games are read-only.") }
    }
}

/// "Sunday night": the evening before still counts until 5 in the morning.
public func closingDay(_ date: Date, calendar: Calendar = .current) -> String {
    let hour = calendar.component(.hour, from: date)
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US")
    formatter.timeZone = calendar.timeZone
    formatter.dateFormat = "EEEE"
    let part = hour >= 17 || hour < 5 ? "night" : hour < 12 ? "morning" : "afternoon"
    return "\(formatter.string(from: date.addingTimeInterval(-5 * 3600))) \(part)"
}

public func defaultGameName(_ date: Date = .now) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US")
    formatter.dateFormat = "EEEE"
    return "\(formatter.string(from: date)) Night"
}
