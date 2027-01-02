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

    @Test func aDamagedFileIsNeverReplaced() throws {
        try Data("not a ledger".utf8).write(to: file)
        #expect(throws: (any Error).self) { try Saved.load(from: file) }
        #expect(try Data(contentsOf: file) == Data("not a ledger".utf8))
    }
}
