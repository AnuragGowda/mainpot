import Foundation
import Testing
@testable import MainpotKit

private func night() throws -> (Game, [String]) {
    var game = try Game(name: "Saturday Night", host: "Maya", buyIn: 2000)
    for name in ["Sam", "Jordan", "Riley"] { try game.addPlayer(name, buyIn: 2000) }
    return (game, game.players.map(\.id))
}

@Suite struct Night {
    @Test func theWholeNight() throws {
        var (game, ids) = try night()
        let (maya, jordan, riley) = (ids[0], ids[2], ids[3])
        try game.addBuyIn(jordan)
        #expect(game.total == 10000)
        try game.startCounting()
        for (id, count) in zip(ids, [8000, 2000, 0, 2000]) { try game.setCount(id, count) }
        #expect(game.difference == -2000)
        #expect(!game.canSeeWhoPays)

        try game.addBuyIn(riley)
        #expect(game.difference == 0)
        #expect(game.canSeeWhoPays)

        try game.finish(bank: nil)
        #expect(game.payments == [
            Transfer(from: jordan, to: maya, cents: 4000),
            Transfer(from: riley, to: maya, cents: 2000),
        ])
        #expect(game.results.map { game.name(of: $0.id) } == ["Maya", "Sam", "Riley", "Jordan"])
        #expect(game.results.map(\.cents) == [6000, 0, -2000, -4000])
    }

    @Test func removedEntryStaysInTheLogAndGoesBackOnce() throws {
        var (game, ids) = try night()
        let rebuy = try game.addBuyIn(ids[2])
        #expect(game.log.first?.text == "Jordan rebought $20")
        try game.setRemoved(rebuy, true)
        #expect(game.total == 8000)
        #expect(game.log.first?.removed == true)
        try game.setRemoved(rebuy, false)
        try game.setRemoved(rebuy, false)
        #expect(game.total == 10000)
        #expect(game.log.first?.removed == false)
        #expect(game.log.count == 5)
        #expect(game.log.last?.text == "Maya bought in for $20")
    }

    @Test func oneOfEachNameAndTwelveSeats() throws {
        var (game, _) = try night()
        #expect(throws: LedgerError("There’s already a sam here.")) { try game.addPlayer("sam", buyIn: 2000) }
        for number in 5...12 { try game.addPlayer("P\(number)", buyIn: 0) }
        #expect(throws: LedgerError("This game already has the maximum number of players.")) {
            try game.addPlayer("Thirteen", buyIn: 0)
        }
    }

    @Test func aSplitIsAskedAgainWhenACountChanges() throws {
        var (game, ids) = try night()
        try game.startCounting()
        for (id, count) in zip(ids, [3500, 2500, 2000, 500]) { try game.setCount(id, count) }
        #expect(game.difference == -500)
        try game.split()
        #expect(game.canSeeWhoPays)
        try game.setCount(ids[0], 3000)
        try game.setCount(ids[1], 3000)
        #expect(game.difference == -500)
        #expect(!game.canSeeWhoPays)
    }

    @Test func nothingIsLockedWhileCountsAreMissing() throws {
        var (game, ids) = try night()
        try game.startCounting()
        try game.setCount(ids[0], 8000)
        #expect(!game.canSeeWhoPays)
        #expect(throws: LedgerError.self) { try game.finish(bank: nil) }
    }

    @Test func aFinishedGameIsOpenUntilPaidOrTwoDaysOn() throws {
        var (game, ids) = try night()
        try game.startCounting()
        for (id, count) in zip(ids, [4000, 2000, 0, 2000]) { try game.setCount(id, count) }
        let locked = Date(timeIntervalSince1970: 1_000_000)
        try game.finish(bank: nil, at: locked)
        #expect(game.unpaid.count == 1)
        #expect(game.isOpen(at: locked.addingTimeInterval(47 * 3600)))
        #expect(!game.isOpen(at: locked.addingTimeInterval(48 * 3600)))
        game.mark(game.payments[0], paid: true)
        #expect(!game.isOpen(at: locked))
        #expect(throws: LedgerError.self) { try game.reopenCount(at: locked) }
        game.mark(game.payments[0], paid: false)
        try game.reopenCount(at: locked)
        #expect(game.status == .settling)
    }

    @Test func aBuyInBelowNothingOrTooLargeSeatsNobody() throws {
        var (game, _) = try night()
        #expect(throws: LedgerError("Enter the buy-in.")) { try game.addPlayer("Casey", buyIn: -1) }
        #expect(throws: LedgerError("Enter the buy-in.")) { try game.addPlayer("Casey", buyIn: maxCents + 1) }
        #expect(game.players.count == 4)
        #expect(game.total == 8000)
    }

    /// A night of four at $20, counted, with any difference split.
    private func counted(_ counts: [Int]) throws -> (Game, [String]) {
        var (game, ids) = try night()
        try game.startCounting()
        for (id, count) in zip(ids, counts) { try game.setCount(id, count) }
        if game.difference != 0 { try game.split() }
        return (game, ids)
    }

    @Test func anAgreedWholeDollarSplitReachesResultsAndPayments() throws {
        var (game, ids) = try counted([3500, 2500, 2500, 0])
        try game.finish(bank: nil)
        #expect(game.results.map(\.cents) == [1200, 400, 400, -2000])
        #expect(game.payments == [
            Transfer(from: ids[3], to: ids[0], cents: 1200),
            Transfer(from: ids[3], to: ids[1], cents: 400),
            Transfer(from: ids[3], to: ids[2], cents: 400),
        ])
    }

    @Test func anAgreedSplitInCentsReachesResultsAndPayments() throws {
        var (game, ids) = try counted([3500, 2500, 2550, 0])
        try game.finish(bank: nil)
        #expect(game.results.map(\.cents) == [1177, 431, 392, -2000])
        #expect(game.payments == [
            Transfer(from: ids[3], to: ids[0], cents: 1177),
            Transfer(from: ids[3], to: ids[2], cents: 431),
            Transfer(from: ids[3], to: ids[1], cents: 392),
        ])
    }

    @Test func closingEvenGivesEveryoneBackWhatTheyPutIn() throws {
        var (game, ids) = try night()
        try game.addBuyIn(ids[2])
        try game.closeEven()
        #expect(game.status == .ended)
        #expect(ids.map { game.count($0) } == [2000, 2000, 4000, 2000])
        #expect(game.results.map(\.cents) == [0, 0, 0, 0])
        #expect(game.payments == [])
        #expect(!game.isOpen())
    }

    @Test func everyonePaysThroughOnePlayer() throws {
        var (game, ids) = try counted([1000, 3500, 3000, 500])
        try game.finish(bank: ids[0])
        #expect(game.payments == [
            Transfer(from: ids[0], to: ids[1], cents: 1500),
            Transfer(from: ids[0], to: ids[2], cents: 1000),
            Transfer(from: ids[3], to: ids[0], cents: 1500),
        ])
    }

    @Test func equalAmountsKeepTheOrderAtTheTable() throws {
        var (game, ids) = try counted([3000, 3000, 1000, 1000])
        try game.finish(bank: nil)
        #expect(game.results.map(\.id) == ids)
        #expect(game.payments == [
            Transfer(from: ids[2], to: ids[0], cents: 1000),
            Transfer(from: ids[3], to: ids[1], cents: 1000),
        ])
    }

    @Test func noWayBackToTheCountAfterTwoDays() throws {
        var (game, _) = try counted([4000, 2000, 0, 2000])
        let locked = Date(timeIntervalSince1970: 1_000_000)
        try game.finish(bank: nil, at: locked)
        #expect(game.canReopenCount(at: locked.addingTimeInterval(47 * 3600)))
        #expect(!game.canReopenCount(at: locked.addingTimeInterval(48 * 3600)))
        #expect(throws: LedgerError.self) { try game.reopenCount(at: locked.addingTimeInterval(48 * 3600)) }
        #expect(game.status == .ended)
    }
}

@Suite struct Saving {
    private let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)

    @Test func survivesARestart() throws {
        var saved = try Saved.load(from: file)
        saved.games = [try night().0]
        saved.playerName = "Maya"
        try saved.write(to: file)
        #expect(try Saved.load(from: file) == saved)
    }

    @Test func aFinishedGameSurvivesARestart() throws {
        var (game, ids) = try night()
        try game.startCounting()
        for (id, count) in zip(ids, [3500, 2500, 2500, 0]) { try game.setCount(id, count) }
        try game.split()
        try game.finish(bank: ids[1])
        game.mark(game.payments[0], paid: true)
        var saved = Saved()
        saved.games = [game]
        try saved.write(to: file)
        let back = try #require(try Saved.load(from: file).games.first)
        #expect(back == game)
        #expect(ids.map { back.count($0) } == [3500, 2500, 2500, 0])
        #expect(back.results.map(\.cents) == [1200, 400, 400, -2000])
        #expect(back.bank == ids[1])
        #expect(back.payments.map { back.isPaid($0) } == [true, false, false])
    }

    @Test func aDamagedFileIsNeverReplaced() throws {
        try Data("not a ledger".utf8).write(to: file)
        #expect(throws: (any Error).self) { try Saved.load(from: file) }
        #expect(try Data(contentsOf: file) == Data("not a ledger".utf8))
    }
}
