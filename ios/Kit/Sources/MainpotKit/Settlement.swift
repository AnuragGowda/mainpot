// The rules of lib/settlement.ts that a single phone needs. Change both together.

/// A player's result, in cents.
public struct Net: Equatable, Sendable {
    public let id: String
    public var cents: Int

    public init(id: String, cents: Int) {
        self.id = id
        self.cents = cents
    }
}

public struct Transfer: Equatable, Hashable, Sendable {
    public let from: String
    public let to: String
    public let cents: Int

    public init(from: String, to: String, cents: Int) {
        self.from = from
        self.to = to
        self.cents = cents
    }
}

/// Largest first; equal amounts keep their order, as JavaScript's sort does.
func largestFirst<T>(_ items: [T], by size: (T) -> Int) -> [T] {
    items.enumerated()
        .sorted { (size($0.element), $1.offset) > (size($1.element), $0.offset) }
        .map(\.element)
}

/// The largest winner and the largest loser settle what they can, until everyone is even.
public func minTransfers(_ nets: [Net]) -> [Transfer] {
    var creditors = largestFirst(nets.filter { $0.cents > 0 }) { $0.cents }
    var debtors = largestFirst(nets.filter { $0.cents < 0 }) { -$0.cents }
    var transfers: [Transfer] = []
    while let creditor = creditors.first, let debtor = debtors.first {
        let amount = min(creditor.cents, -debtor.cents)
        transfers.append(Transfer(from: debtor.id, to: creditor.id, cents: amount))
        creditors[0].cents -= amount
        debtors[0].cents += amount
        if creditors[0].cents == 0 { creditors.removeFirst() }
        if debtors[0].cents == 0 { debtors.removeFirst() }
    }
    return largestFirst(transfers) { $0.cents }
}

/// Everyone pays, or is paid by, one player.
public func bankTransfers(_ nets: [Net], bank: String) -> [Transfer] {
    nets.compactMap { net in
        if net.id == bank || net.cents == 0 { return nil }
        return net.cents < 0
            ? Transfer(from: net.id, to: bank, cents: -net.cents)
            : Transfer(from: bank, to: net.id, cents: net.cents)
    }
}

/// The proportional split of a count difference. Positive `difference` (chips missing) goes back
/// to the losers; negative comes off the winners. Each share is in cents, without a sign.
public func splitShares(_ nets: [Net], difference: Int, wholeDollars: Bool) -> [String: Int] {
    var sharing = nets.filter { difference > 0 ? $0.cents < 0 : $0.cents > 0 }
    let amount = abs(difference)
    guard amount > 0, sharing.reduce(0, { $0 + abs($1.cents) }) >= amount else { return [:] }
    let unit = wholeDollars && amount % 100 == 0 && nets.allSatisfy { $0.cents % 100 == 0 } ? 100 : 1
    var shares = apportion(amount / unit, sharing.map { abs($0.cents) / unit })
    // In whole dollars, as wholeDollarAllocation does, a share of nothing leaves and it is split again.
    while unit == 100, shares.contains(0) {
        sharing = zip(sharing, shares).filter { $0.1 > 0 }.map(\.0)
        shares = apportion(amount / unit, sharing.map { abs($0.cents) / unit })
    }
    return Dictionary(uniqueKeysWithValues: zip(sharing.map(\.id), shares.map { $0 * unit }).filter { $0.1 > 0 })
}

public func apply(_ shares: [String: Int], to nets: [Net], difference: Int) -> [Net] {
    nets.map { Net(id: $0.id, cents: $0.cents + (difference > 0 ? 1 : -1) * (shares[$0.id] ?? 0)) }
}

/// Largest remainder in whole units. Stable input order breaks ties.
private func apportion(_ amount: Int, _ capacities: [Int]) -> [Int] {
    let total = capacities.reduce(0, +)
    // The product of two ledger amounts does not fit in 64 bits.
    let quotas = capacities.map { total.dividingFullWidth(amount.multipliedFullWidth(by: $0)) }
    var shares = quotas.map(\.quotient)
    let spare = amount - shares.reduce(0, +)
    for index in largestFirst(Array(shares.indices), by: { quotas[$0].remainder }).prefix(spare) {
        shares[index] += 1
    }
    return shares
}
