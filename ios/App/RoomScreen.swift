import MainpotKit
import SwiftUI

struct RoomScreen: View {
    private enum Panel: String, Identifiable {
        case add, log, end
        var id: String { rawValue }
    }

    let game: Game
    @Environment(AppModel.self) private var model
    @State private var panel: Panel?

    var body: some View {
        List {
            VStack(alignment: .leading, spacing: 0) {
                Text("In play").font(.words(.subheadline)).foregroundStyle(Color.muted)
                Text(money(game.total))
                    .font(.words(.largeTitle, bold: true))
                    .contentTransition(.numericText(value: Double(game.total)))
                    .animation(.snappy, value: game.total)
                Text("Saved on this device. Live sync is off.").font(.words(.subheadline)).foregroundStyle(Color.muted)
            }
            .accessibilityElement(children: .combine)
            .plainRow()

            ForEach(game.players) { player in
                row(player).tableRow()
            }

            LogLine(game: game) { panel = .log }.tableRow()

            if game.players.count == 1 {
                VStack(spacing: 12) {
                    Ace().frame(width: 96)
                    Text("Nobody’s here yet").font(.words(.title3, bold: true))
                    Button("Add player") { panel = .add }.buttonStyle(BlockButton(wide: false))
                }
                .frame(maxWidth: .infinity)
                .padding(.top, 24)
                .plainRow()
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .bottomBar {
            Button("End game") { panel = .end }.buttonStyle(BlockButton(kind: .outline))
        }
        .navigationTitle(game.name)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Add player", systemImage: "person.badge.plus") { panel = .add }
            }
        }
        .sheet(item: $panel) { panel in
            switch panel {
            case .add: AddPlayerSheet(gameID: game.id)
            case .log: LogSheet(gameID: game.id)
            case .end:
                VStack(alignment: .leading, spacing: 12) {
                    SheetTitle(title: "End the game?")
                    Text("No more buy-ins. Time to count chips.").foregroundStyle(Color.muted)
                    Button("Count chips") {
                        self.panel = nil
                        model.change(game.id) { try $0.startCounting() }
                    }
                    .buttonStyle(BlockButton())
                }
                .fittedSheet()
            }
        }
    }

    private func row(_ player: MainpotKit.Player) -> some View {
        NameRow {
            Text(player.name + (player.id == game.host.id ? " (you)" : ""))
                .font(.words(.title3, bold: true))
        } trailing: {
            Text(money(game.invested(player.id)))
                .font(.words(.title3, bold: true))
                .monospacedDigit()
            Button("+ \(money(game.buyIn))") { model.rebuy(game.id, player.id) }
                .buttonStyle(BlockButton(kind: .soft, wide: false))
                .accessibilityLabel("Add \(money(game.buyIn)) for \(player.name)")
        }
    }
}

/// The latest entry, and the way into the log.
struct LogLine: View {
    let game: Game
    var words: String?
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            HStack {
                Text(words ?? latest).foregroundStyle(Color.muted).frame(maxWidth: .infinity, alignment: .leading)
                Text("Edit log").font(.words(.body, bold: true)).underline().foregroundStyle(Color.plum)
            }
            .font(.words(.subheadline))
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    private var latest: String {
        guard let entry = game.log.first(where: { !$0.removed }) else { return "No buy-ins yet" }
        return "\(entry.at.formatted(date: .omitted, time: .shortened)) \(entry.text)"
    }
}
