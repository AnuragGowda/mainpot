import MainpotKit
import SwiftUI

struct CountScreen: View {
    private enum Panel: String, Identifiable {
        case forgot, split, log
        var id: String { rawValue }
    }

    let game: Game
    let seePays: () -> Void
    @Environment(AppModel.self) private var model
    @State private var drafts: [String: String] = [:]
    @State private var panel: Panel?
    @State private var note = ""
    @FocusState private var typing: String?
    @Environment(\.dynamicTypeSize) private var typeSize

    private var tooMuch: Bool { game.difference < 0 }
    private var size: String { money(abs(game.difference)) }
    private var wholeBuyIns: Int? {
        abs(game.difference) % game.buyIn == 0 && game.difference != 0 ? abs(game.difference) / game.buyIn : nil
    }
    private var mismatch: Bool { game.missingCounts.isEmpty && game.difference != 0 && !game.splitStands }
    private var onlyZeroLeft: Bool { game.difference == 0 && game.missingCounts.count == 1 }

    private var status: String {
        let missing = game.missingCounts
        if onlyZeroLeft { return "All \(money(game.total)) counted. Does \(missing[0].name) have $0?" }
        if game.splitStands && missing.isEmpty { return "\(size) split. All set." }
        if missing.isEmpty { return "\(note.isEmpty ? "" : note + " ")All \(money(game.total)) counted." }
        let who = missing.count > 1 ? "\(missing.count) players to go"
            : missing[0].id == game.host.id ? "just you to go" : "\(missing[0].name) to go"
        return "\(money(game.counted)) of \(money(game.total)) counted, \(who)"
    }

    var body: some View {
        List {
            ScreenTitle(title: "Count chips", detail: "What does everyone have left?").plainRow()
            if game.countsAreOld {
                Text("These counts are from before you went back. Check each one.").font(.words(.body, bold: true)).plainRow()
            }
            ForEach(game.players) { player in
                row(player).tableRow()
            }
            corrections.plainRow()
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .bottomBar {
            // The number pad takes the room; the totals come back with Done.
            if typing == nil { footer }
        }
        // One way back: to the table.
        .navigationBarBackButtonHidden()
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("Keep playing") { model.change(game.id) { try $0.keepPlaying() } }
            }
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Next") { typing = next }.disabled(next == nil)
                Button("Done") { typing = nil }
            }
        }
        .sensoryFeedback(.warning, trigger: mismatch) { _, now in now }
        .sheet(item: $panel) { panel in
            switch panel {
            case .forgot: forgot
            case .split: split
            case .log: LogSheet(gameID: game.id)
            }
        }
    }

    /// The ways to put a buy-in right.
    private var corrections: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(spacing: 16))
        return layout {
            Text("Buy-ins wrong?")
                .font(.words(.subheadline))
                .foregroundStyle(Color.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Edit log") { panel = .log }.buttonStyle(LinkStyle())
            if !(mismatch && wholeBuyIns != nil && tooMuch) {
                Button("Add a rebuy") { panel = .forgot }.buttonStyle(LinkStyle())
            }
        }
    }

    private var next: String? {
        guard let index = game.players.firstIndex(where: { $0.id == typing }) else { return nil }
        return game.players.dropFirst(index + 1).first?.id
    }

    /// What is being typed, else the saved count.
    private func text(_ playerID: String) -> String {
        drafts[playerID] ?? game.count(playerID).map(boxText) ?? ""
    }

    private func row(_ player: MainpotKit.Player) -> some View {
        NameRow {
            Text(player.name + (player.id == game.host.id ? " (you)" : "")).font(.words(.title3, bold: true))
        } trailing: {
            AmountField(focused: typing == player.id, saved: game.count(player.id) != nil) {
                TextField("", text: Binding(get: { text(player.id) }, set: { typed(player.id, $0) }))
                    .keyboardType(.decimalPad)
                    .focused($typing, equals: player.id)
                    .accessibilityLabel("Cash-out amount for \(player.name)")
            }
            .frame(width: typeSize.isAccessibilitySize ? nil : 150)
        }
    }

    private func typed(_ playerID: String, _ text: String) {
        let clean = cleanAmount(text)
        drafts[playerID] = clean
        note = ""
        // Nothing readable in the box forgets the count, so the tick never vouches for another amount.
        model.change(game.id) { try $0.setCount(playerID, cents(clean)) }
    }

    @ViewBuilder private var footer: some View {
        if mismatch {
            card
        } else {
            VStack(spacing: 6) {
                if game.canSeeWhoPays {
                    AceOnLine()
                        .frame(maxWidth: .infinity, alignment: .trailing)
                        .overlay(alignment: .bottom) { Color.hairline.frame(height: 1) }
                }
                if onlyZeroLeft {
                    Button(status) {
                        let id = game.missingCounts[0].id
                        drafts[id] = nil
                        model.change(game.id) { try $0.setCount(id, 0) }
                    }
                    .font(.words(.body, bold: true))
                    .foregroundStyle(Color.ink)
                    .frame(minHeight: 44)
                } else if let missing = game.missingCounts.first {
                    Button(status) { typing = missing.id }
                        .font(.words(.body, bold: true))
                        .foregroundStyle(Color.ink)
                        .frame(minHeight: 44)
                } else {
                    Text(status).font(.words(.body, bold: true)).multilineTextAlignment(.center).frame(minHeight: 44)
                }
                Button("See who pays", action: seePays)
                    .buttonStyle(BlockButton())
                    .disabled(!game.canSeeWhoPays)
            }
        }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(size) \(tooMuch ? "too much" : "missing")")
                .font(.words(.title2, bold: true))
                .foregroundStyle(Color(hex: 0xB91C1C))
                .accessibilityAddTraits(.isHeader)
            Text(advice).foregroundStyle(Color.muted)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { choices }
                VStack(spacing: 8) { choices }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 18).fill(.white)
                .strokeBorder(Color.hairline)
                .shadow(color: .black.opacity(0.14), radius: 10, y: 4)
        }
    }

    private var advice: String {
        guard let buyIns = wholeBuyIns else { return "Recount the stacks, or split it." }
        let words = buyIns == 1 ? "one buy-in" : "\(buyIns) buy-ins"
        return tooMuch ? "That’s \(words). Did someone forget a rebuy?" : "That’s \(words). Check the log for an extra one."
    }

    @ViewBuilder private var choices: some View {
        if wholeBuyIns != nil {
            Button(tooMuch ? "Add a rebuy" : "Edit log") { panel = tooMuch ? .forgot : .log }
                .buttonStyle(BlockButton())
        }
        Button("Split the \(size)") { panel = .split }
            .buttonStyle(BlockButton(kind: wholeBuyIns == nil ? .primary : .soft))
    }

    private var forgot: some View {
        VStack(alignment: .leading, spacing: 0) {
            SheetTitle(title: "Who forgot a rebuy?")
            Text("It’s added to the log, and the counts stay.").foregroundStyle(Color.muted).padding(.bottom, 12)
            ForEach(game.players) { player in
                Divider()
                Button {
                    panel = nil
                    model.rebuy(game.id, player.id)
                    // The status line says it here, in place of the bar with Undo.
                    model.notice = nil
                    note = "Added \(money(game.buyIn)) for \(player.name)."
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(player.name).font(.words(.title3, bold: true))
                        Text("in for \(money(game.invested(player.id))), has \(money(game.count(player.id) ?? 0))")
                            .font(.words(.subheadline))
                            .foregroundStyle(Color.muted)
                    }
                    .frame(maxWidth: .infinity, minHeight: 58, alignment: .leading)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        }
        .fittedSheet()
    }

    private var split: some View {
        let shares = game.proposedSplit
        return VStack(alignment: .leading, spacing: 0) {
            SheetTitle(title: "Split the \(size)")
            Text(tooMuch ? "It comes off the winners. Whoever won more gives up more." : "It goes back to the players who lost. Whoever lost more gets more.")
                .foregroundStyle(Color.muted)
                .padding(.bottom, 12)
            ForEach(game.players.filter { shares[$0.id] != nil }) { player in
                Divider()
                HStack {
                    Text(player.name)
                    Spacer()
                    Text(signedMoney((tooMuch ? -1 : 1) * shares[player.id]!)).font(.words(.body, bold: true)).monospacedDigit()
                }
                .frame(minHeight: 52)
                .accessibilityElement(children: .combine)
            }
            Button("Split it") {
                panel = nil
                model.change(game.id) { try $0.split() }
            }
            .buttonStyle(BlockButton())
            .disabled(shares.isEmpty)
            .padding(.top, 12)
        }
        .fittedSheet()
    }
}
