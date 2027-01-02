import MainpotKit
import SwiftUI

/// A finished game: your own payments first, then your result.
struct FinishedScreen: View {
    let game: Game
    @Environment(AppModel.self) private var model
    @State private var showAll = false

    private var me: String { game.host.id }
    private var mine: [Transfer] {
        // What you get comes before what you pay.
        game.payments.filter { $0.to == me } + game.payments.filter { $0.from == me }
    }
    private var next: Transfer? { mine.first { !game.isPaid($0) } }
    private var closed: Bool { Date.now >= (game.closesAt ?? .now) }
    private var done: Bool { closed || next == nil }
    private var myNet: Int { game.results.first { $0.id == me }?.cents ?? 0 }

    private var heading: String {
        let unmarked = mine.filter { !game.isPaid($0) }
        let owes = unmarked.filter { $0.from == me }.reduce(0) { $0 + $1.cents }
        let gets = unmarked.filter { $0.to == me }.reduce(0) { $0 + $1.cents }
        if owes > 0 && gets > owes { return "You get \(money(gets))" }
        if owes > 0 { return "You owe \(money(owes))" }
        return "You’re getting \(money(gets))"
    }

    var body: some View {
        List {
            header.plainRow()
            if done {
                ForEach(game.results, id: \.id) { result in
                    HStack {
                        Text(game.name(of: result.id) + (result.id == me ? " (you)" : ""))
                        Spacer()
                        Text(signedMoney(result.cents)).font(.words(.body, bold: true)).monospacedDigit()
                    }
                    .frame(minHeight: 52)
                    .accessibilityElement(children: .combine)
                    .tableRow()
                }
            } else {
                ForEach(mine, id: \.self) { transfer in
                    check(transfer, label: transfer.from == me ? "Pay \(game.name(of: transfer.to))" : "From \(game.name(of: transfer.from))")
                }
            }
            if !closed { ledger }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .bottomBar {
            if done {
                Button("Play again") {
                    model.path = []
                    model.newGame = NewGame(name: game.name, buyIn: game.buyIn)
                }
                .buttonStyle(BlockButton(kind: closed ? .primary : .soft))
            } else if let next {
                Button(next.from == me ? "I paid \(game.name(of: next.to)) \(money(next.cents))" : "I got \(money(next.cents)) from \(game.name(of: next.from))") {
                    mark([next])
                }
                .buttonStyle(BlockButton())
            }
        }
        .navigationTitle(game.name)
        .sensoryFeedback(.selection, trigger: game.unpaid.count)
    }

    @ViewBuilder private var header: some View {
        let finished = game.count(me) ?? 0
        if done {
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(myNet > 0 ? "Up \(money(myNet))" : myNet < 0 ? "Down \(money(-myNet))" : "Even")
                        .font(.words(.largeTitle, bold: true))
                        .accessibilityAddTraits(.isHeader)
                    Text("You put in \(money(game.invested(me))), finished with \(money(finished)).")
                        .foregroundStyle(Color.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.bottom, 12)
                // He only ever squints happily, so he sits a losing night out.
                if myNet >= 0 { Ace(pose: myNet > 0 ? .won : .glad).frame(width: 104) }
            }
            .overlay(alignment: .bottom) { Color.rule.frame(height: 1) }
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text(heading).font(.words(.largeTitle, bold: true)).accessibilityAddTraits(.isHeader)
                HStack(alignment: .bottom) {
                    VStack(alignment: .leading) {
                        Text("You put in \(money(game.invested(me))) and finished with \(money(finished)).")
                        if mine.count > 1, let next {
                            Text(next.from == me ? "Mark it paid when you’re done." : "Mark it when it arrives.")
                        }
                    }
                    .foregroundStyle(Color.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.bottom, 12)
                    AceOnLine()
                }
                .overlay(alignment: .bottom) { Color.rule.frame(height: 1) }
            }
        }
    }

    /// Everyone's payments, the count of them done, and the way back to the count.
    @ViewBuilder private var ledger: some View {
        let payments = game.payments
        let marked = payments.count - game.unpaid.count
        let others = done ? payments : payments.filter { !mine.contains($0) }
        if !payments.isEmpty {
            HStack {
                Text(marked == payments.count ? "Paid up" : "\(marked) of \(payments.count) \(payments.count == 1 ? "payment" : "payments") done")
                    .foregroundStyle(Color.muted)
                Spacer()
                if !others.isEmpty {
                    Button(showAll ? "Hide" : "See all") { withAnimation { showAll.toggle() } }.buttonStyle(LinkStyle())
                } else if game.unpaid.count > 1 {
                    Button("Mark all") { mark(game.unpaid) }.buttonStyle(LinkStyle())
                }
            }
            .plainRow()
            if showAll && !others.isEmpty {
                Text("You’re the host, so you can mark anyone’s.").font(.words(.subheadline)).foregroundStyle(Color.muted).plainRow()
                ForEach(others, id: \.self) { transfer in
                    check(transfer, label: "\(game.name(of: transfer.from)) to \(game.name(of: transfer.to))")
                }
                if game.unpaid.count > 0 {
                    Button("Mark all") { mark(game.unpaid) }.buttonStyle(BlockButton(kind: .soft)).plainRow()
                }
            }
            if !game.unpaid.isEmpty, let closesAt = game.closesAt {
                Text("The game closes when everyone’s paid, or by itself on \(closingDay(closesAt)).")
                    .font(.words(.subheadline))
                    .foregroundStyle(Color.muted)
                    .plainRow()
            }
        }
        if game.canReopenCount() {
            Button("Fix a count") { model.change(game.id) { try $0.reopenCount() } }
                .buttonStyle(LinkStyle())
                .plainRow()
        }
    }

    /// A payment with its box; swiping does the same as tapping.
    private func check(_ transfer: Transfer, label: String) -> some View {
        let paid = game.isPaid(transfer)
        return Button { toggle(transfer) } label: {
            HStack(spacing: 12) {
                Image(systemName: paid ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(paid ? Color.plum : .fieldBorder)
                Text(label)
                Spacer()
                Text(money(transfer.cents)).font(.words(.title3, bold: true)).monospacedDigit()
            }
            .font(.words(.title3))
            .frame(minHeight: 58)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(label), \(money(transfer.cents))")
        .accessibilityValue(paid ? "Paid" : "Not yet")
        .accessibilityAddTraits(.isToggle)
        .swipeActions(edge: .leading) {
            Button(paid ? "Not yet" : "Paid") { toggle(transfer) }.tint(.plum)
        }
        .tableRow()
    }

    private func toggle(_ transfer: Transfer) {
        if game.isPaid(transfer) {
            model.change(game.id) { $0.mark(transfer, paid: false) }
        } else {
            mark([transfer])
        }
    }

    private func mark(_ payments: [Transfer]) {
        guard let first = payments.first else { return }
        let id = game.id
        model.change(id) { game in payments.forEach { game.mark($0, paid: true) } }
        let message = payments.count > 1 ? "Marked \(payments.count) payments"
            : first.from == me ? "Paid \(game.name(of: first.to)) \(money(first.cents))"
            : first.to == me ? "Got \(money(first.cents)) from \(game.name(of: first.from))"
            : "\(game.name(of: first.from)) paid \(game.name(of: first.to))"
        model.say(message) { [model] in
            model.change(id) { game in payments.forEach { game.mark($0, paid: false) } }
        }
    }
}
