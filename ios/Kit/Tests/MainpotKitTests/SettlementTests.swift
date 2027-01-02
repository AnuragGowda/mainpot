import Testing
@testable import MainpotKit

/// The cases of lib/settlement.test.ts, settlement-plan.test.ts, format.test.ts,
/// currency-input.test.ts and name-validation.test.ts. Money is in cents.
private func net(_ id: String, _ dollars: Double) -> Net { Net(id: id, cents: Int((dollars * 100).rounded())) }

@Suite struct Settlement {
    @Test func twoPartyDebt() {
        #expect(minTransfers([net("A", 30), net("B", -30)]) == [Transfer(from: "B", to: "A", cents: 3000)])
    }

    @Test func largestFirst() {
        #expect(minTransfers([net("A", 50), net("B", -30), net("C", -20)])
            == [Transfer(from: "B", to: "A", cents: 3000), Transfer(from: "C", to: "A", cents: 2000)])
    }

    @Test func nothingWhenEven() {
        #expect(minTransfers([net("A", 0), net("B", 0)]) == [])
    }

    @Test func throughOnePlayer() {
        #expect(bankTransfers([net("A", -30), net("B", 30), net("C", -15)], bank: "A")
            == [Transfer(from: "A", to: "B", cents: 3000), Transfer(from: "C", to: "A", cents: 1500)])
        #expect(bankTransfers([net("host", 0), net("A", -30), net("B", 30)], bank: "host")
            == [Transfer(from: "A", to: "host", cents: 3000), Transfer(from: "host", to: "B", cents: 3000)])
    }

    /// Results after counting `counts` against $20 buy-ins, and the change a split makes.
    private func split(_ counts: [Double], buyIn: Int = 2000) -> (changes: [Int], total: Int) {
        let nets = counts.enumerated().map { Net(id: "p\($0.offset)", cents: Int(($0.element * 100).rounded()) - buyIn) }
        let difference = nets.count * buyIn - counts.reduce(0) { $0 + Int(($1 * 100).rounded()) }
        let whole = counts.allSatisfy { $0 == $0.rounded() } && buyIn % 100 == 0
        let shares = splitShares(nets, difference: difference, wholeDollars: whole)
        let after = apply(shares, to: nets, difference: difference)
        return (zip(after, nets).map { $0.cents - $1.cents }.filter { $0 != 0 }, after.reduce(0) { $0 + $1.cents })
    }

    @Test func wholeDollarGamesSplitInWholeDollars() {
        let result = split([35, 25, 25, 0])
        #expect(result.changes == [-300, -100, -100])
        #expect(result.total == 0)
    }

    @Test func neverMoreThanSomeoneWon() {
        let result = split([21, 21, 38, 19])
        #expect(result.total == 0)
        #expect(result.changes == [-100, -100, -1700])
    }

    /// As wholeDollarAllocation does: a share of nothing leaves the split, and it is worked out again.
    @Test func aWholeDollarShareOfNothingIsSplitAmongTheRest() {
        let nets = [net("A", 46), net("B", 8), net("C", 14), net("D", -66)]
        #expect(splitShares(nets, difference: -200, wholeDollars: true) == ["A": 200])
    }

    @Test func centsWhenAnyCountHasThem() {
        let result = split([35, 25, 25.5, 0])
        #expect(result.total == 0)
        #expect(result.changes.contains { $0 % 100 != 0 })
    }

    @Test func spareCentGoesToTheLargestRemainder() {
        let nets = [net("a", -1), net("b", -1), net("c", -2), net("w", 4.01)]
        let shares = splitShares(nets, difference: 1, wholeDollars: false)
        #expect(shares == ["c": 1])
    }

    @Test func missingChipsGoBackToTheLosers() {
        let nets = [net("A", 10), net("B", -15), net("C", -5)]
        let after = apply(splitShares(nets, difference: 1000, wholeDollars: false), to: nets, difference: 1000)
        #expect(after.map(\.cents) == [1000, -750, -250])
    }
}

@Suite struct Money {
    @Test func onlyTheDigitsZeroToNineAreMoney() {
        #expect(cents("١٢") == nil)
        #expect(cents("１２") == nil)
        #expect(cents("1.١") == nil)
        #expect(cleanAmount("١٢") == "")
    }

    @Test func tooManyDecimalsIsNotTooLarge() {
        #expect(buyInError("99999999.123") == "Enter a valid amount.")
        #expect(buyInError("100000000") == "Enter an amount no greater than $99,999,999.99.")
    }

    @Test func tableMoney() {
        #expect(money(4000) == "$40")
        #expect(money(1250) == "$12.50")
        #expect(money(100_000) == "$1,000")
        #expect(signedMoney(6000) == "+$60")
        #expect(signedMoney(-2000) == "−$20")
        #expect(signedMoney(0) == "$0")
    }

    @Test func amountBox() {
        #expect(cleanAmount("12,50") == "12.50")
        #expect(cleanAmount("1,000") == "1000")
        #expect(cleanAmount("1.000,50") == "1000.50")
        #expect(cleanAmount("$-12.345") == "12.34")
        #expect(cents("80") == 8000)
        #expect(cents("0") == 0)
        #expect(cents("") == nil)
        #expect(cents(".5") == 50)
        #expect(cents("100000000") == nil)
    }

    @Test func requiredBuyIn() {
        #expect(buyInError("") == "Enter the buy-in.")
        #expect(buyInError("0") == "Enter an amount of at least $0.01.")
        #expect(buyInError("100000000") == "Enter an amount no greater than $99,999,999.99.")
        #expect(buyInError("20") == nil)
    }
}

@Suite struct Names {
    @Test func limits() {
        #expect(playerNameError("  ") == "Enter your name.")
        #expect(playerNameError(String(repeating: "a", count: 33)) == "Player name must be 32 characters or fewer.")
        #expect(gameNameError(String(repeating: "a", count: 41)) == "Game name must be 40 characters or fewer.")
        #expect(playerNameError("José O’Brien-Smith 🃏") == nil)
        #expect(playerNameError("A\nB") == "Player name cannot contain line breaks or control characters.")
        #expect(playerNameError("\u{200B}\u{2060}") == "Player name must include a visible character.")
    }

    @Test func sameName() {
        #expect(nameKey("  Sam\u{200B}  Lee ") == nameKey("ｓａｍ lee"))
    }
}
