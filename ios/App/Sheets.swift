import MainpotKit
import SwiftUI

/// Seats people who have no phone: from earlier games, or by a new name.
struct AddPlayerSheet: View {
    let gameID: String
    @Environment(AppModel.self) private var model
    @State private var name = ""
    @State private var amount = ""
    @State private var error: String?
    @State private var added: String?
    @FocusState private var typing: Bool
    @FocusState private var typingAmount: Bool
    @ScaledMetric private var amountWidth = 104.0

    private var earlier: [String] {
        guard let game = model.game(gameID) else { return [] }
        var seen = Set(game.players.map { nameKey($0.name) })
        return model.saved.games.sorted { $0.createdAt > $1.createdAt }
            .flatMap { $0.players.dropFirst().map(\.name) }
            .filter { seen.insert(nameKey($0)).inserted }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SheetTitle(title: "Add player")
            HStack(alignment: .bottom, spacing: 10) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Name").font(.words(.subheadline)).accessibilityHidden(true)
                    TextField("Name", text: $name)
                        .accessibilityLabel("Player name")
                        .textInputAutocapitalization(.words)
                        .focused($typing)
                        .submitLabel(.done)
                        .onSubmit {
                            add(name)
                            // Return gives up the keyboard; take it back for the next name.
                            Task { typing = true }
                        }
                        .modifier(FieldBox(focused: typing))
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Buy-in").font(.words(.subheadline)).accessibilityHidden(true)
                    AmountField(focused: typingAmount) {
                        TextField("0", text: $amount)
                            .keyboardType(.decimalPad)
                            .focused($typingAmount)
                            .accessibilityLabel("Opening buy-in")
                            .onChange(of: amount) { _, text in amount = cleanAmount(text) }
                    }
                }
                .frame(width: amountWidth)
            }
            if let error { Text(error).font(.words(.subheadline)).foregroundStyle(.red) }
            Button("Add") { add(name) }
                .buttonStyle(BlockButton())
                .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
            if let added { Text("\(added) added.").font(.words(.subheadline)).foregroundStyle(Color.muted) }
            ForEach(earlier.prefix(8), id: \.self) { person in
                Button { add(person) } label: {
                    HStack {
                        Text(person).font(.words(.title3, bold: true))
                        Spacer()
                        Text("Add").font(.words(.body, bold: true)).foregroundStyle(Color.plum)
                    }
                    .frame(minHeight: 48)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Add \(person)")
            }
        }
        .fittedSheet()
        .onAppear {
            amount = model.game(gameID).map { boxText($0.buyIn) } ?? ""
            typing = true
        }
    }

    private func add(_ person: String) {
        guard let opening = cents(amount) else {
            error = "Enter an opening buy-in, or 0 to add it later."
            return
        }
        model.change(gameID) { game in
            do {
                try game.addPlayer(person, buyIn: opening)
                added = person.trimmingCharacters(in: .whitespaces)
                error = nil
                name = ""
            } catch {
                self.error = error.localizedDescription
            }
        }
        typing = true
    }
}

/// Every buy-in, newest first. Swipe to remove; a removed one can be put back.
struct LogSheet: View {
    let gameID: String
    @Environment(AppModel.self) private var model

    var body: some View {
        VStack(spacing: 0) {
            SheetTitle(title: "Game log")
                .padding(.horizontal, 20)
                .padding(.top, 24)
                .padding(.bottom, 8)
            List {
                if let game = model.game(gameID) {
                    ForEach(game.log) { entry in
                        row(entry, in: game).tableRow()
                    }
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .bottomBar {}
        }
        // Tall enough that a night's first entries stay clear of the Undo capsule.
        .presentationDetents([.fraction(0.65), .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(.white)
        .font(.words(.body))
        .foregroundStyle(Color.ink)
        .tint(.plum)
    }

    private func row(_ entry: LogEntry, in game: Game) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.text)
                    .strikethrough(entry.removed)
                    .foregroundStyle(entry.removed ? Color.muted : .ink)
                Text(entry.at.formatted(date: .omitted, time: .shortened) + (entry.removed ? ", removed by \(game.host.name)" : ""))
                    .font(.words(.subheadline))
                    .foregroundStyle(Color.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if entry.removed {
                Button("Put back") { set(entry, removed: false) }
                    .buttonStyle(BlockButton(kind: .soft, wide: false))
                    .accessibilityLabel("Put back: \(entry.text)")
            }
        }
        .frame(minHeight: 56)
        .swipeActions(edge: .trailing) {
            if !entry.removed {
                Button("Remove", role: .destructive) {
                    set(entry, removed: true)
                    model.say("Removed: \(entry.text)") { set(entry, removed: false) }
                }
            }
        }
    }

    private func set(_ entry: LogEntry, removed: Bool) {
        withAnimation { _ = model.change(gameID) { try $0.setRemoved(entry.id, removed) } }
    }
}
