// Amounts are whole cents. The rules follow lib/format.ts and lib/currency-input.ts.

public let maxCents = 9_999_999_999

/// "$40", "$12.50", "$1,000".
public func money(_ cents: Int) -> String {
    let size = cents.magnitude
    var whole = String(size / 100)
    var index = whole.count - 3
    while index > 0 {
        whole.insert(",", at: whole.index(whole.startIndex, offsetBy: index))
        index -= 3
    }
    let rest = size % 100
    return "\(cents < 0 ? "-" : "")$\(whole)\(rest == 0 ? "" : rest < 10 ? ".0\(rest)" : ".\(rest)")"
}

/// A result: +$20, −$20, $0.
public func signedMoney(_ cents: Int) -> String {
    "\(cents > 0 ? "+" : cents < 0 ? "−" : "")\(money(abs(cents)))"
}

/// What may stand in an amount box: digits and one decimal point with up to two decimals.
public func cleanAmount(_ raw: String) -> String {
    var text = raw.filter { "0123456789.,".contains($0) }
    if text.wholeMatch(of: /[0-9]{1,3}(?:\.[0-9]{3})+,[0-9]{0,2}/) != nil { text.removeAll { $0 == "." } }
    // A comma is the decimal mark ("12,50") unless it groups thousands ("1,000").
    text = text.wholeMatch(of: /[0-9]*,[0-9]{0,2}/) != nil
        ? text.replacing(",", with: ".")
        : text.replacing(",", with: "")
    let parts = text.split(separator: ".", omittingEmptySubsequences: false)
    return parts.count > 1 ? "\(parts[0]).\(parts.dropFirst().joined().prefix(2))" : text
}

/// The cents in a cleaned amount, or nil when it is not one the ledger takes.
public func cents(_ text: String) -> Int? {
    guard text.wholeMatch(of: /[0-9]+(?:\.[0-9]{0,2})?|\.[0-9]{1,2}/) != nil else { return nil }
    let parts = text.split(separator: ".", omittingEmptySubsequences: false)
    guard let whole = Int(parts[0].isEmpty ? "0" : String(parts[0])), whole <= maxCents / 100 else { return nil }
    let fraction = parts.count > 1 ? Int(String(parts[1]).padding(toLength: 2, withPad: "0", startingAt: 0))! : 0
    return whole * 100 + fraction
}

public func buyInError(_ text: String) -> String? {
    guard !text.isEmpty else { return "Enter the buy-in." }
    guard let amount = cents(text) else {
        return (Double(text) ?? 0) > Double(maxCents) / 100
            ? "Enter an amount no greater than $99,999,999.99." : "Enter a valid amount."
    }
    return amount == 0 ? "Enter an amount of at least $0.01." : nil
}
