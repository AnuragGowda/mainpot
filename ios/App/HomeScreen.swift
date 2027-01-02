import MainpotKit
import SwiftUI

struct HomeScreen: View {
    @Environment(AppModel.self) private var model
    @State private var closing: Game?

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $model.path) {
            let games = model.openGames
            GeometryReader { screen in
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Logo().padding(.top, 4)
                        if let newest = games.first {
                            panel(newest)
                            ForEach(games.dropFirst()) { row($0) }
                            Button("Host a game") { host() }.buttonStyle(BlockButton(kind: .soft))
                        } else {
                            landing
                        }
                    }
                    .padding(.horizontal, 20)
                    .frame(maxWidth: .infinity, minHeight: screen.size.height, alignment: .top)
                }
                .scrollBounceBehavior(.basedOnSize)
            }
            .overlay(alignment: .bottom) { NoticeBar().padding(.horizontal, 20).padding(.bottom, 10) }
            .toolbarVisibility(.hidden, for: .navigationBar)
            .navigationTitle("Home")
            .navigationDestination(for: String.self) { GameScreen(id: $0) }
        }
        .sheet(item: $model.newGame) { NewGameScreen(seed: $0) }
        .sheet(item: $closing) { game in
            VStack(alignment: .leading, spacing: 10) {
                SheetTitle(title: "Close \(game.name)?")
                Text("Everyone gets back what they put in.").foregroundStyle(Color.muted)
                Button("Close it") {
                    model.change(game.id) { try $0.closeEven() }
                    closing = nil
                }
                .buttonStyle(BlockButton())
                Button("Keep it open") { closing = nil }.buttonStyle(BlockButton(kind: .soft))
            }
            .fittedSheet()
        }
    }

    private func host() {
        model.newGame = NewGame(name: defaultGameName(), buyIn: model.saved.lastBuyIn)
    }

    private var landing: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Enjoy poker night.\nWe’ll keep track.")
                .font(.words(.largeTitle, bold: true))
                .padding(.top, 20)
                .accessibilityAddTraits(.isHeader)
            Text("Buy-ins, chip counts, who owes who.\nFree. No sign-up.")
                .font(.words(.title3))
                .foregroundStyle(Color.muted)
            Button("Host a game") { host() }.buttonStyle(BlockButton()).padding(.top, 8)
            Spacer(minLength: 24)
            TableEdge().padding(.horizontal, -20)
        }
    }

    private func detail(_ game: Game) -> String {
        let left = game.unpaid.count
        return game.status == .ended ? "Still open, \(left) \(left == 1 ? "payment" : "payments") left" : "Still open"
    }

    /// The web's plum panel for the game to go back to.
    private func panel(_ game: Game) -> some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                Text(game.name)
                    .font(.words(.largeTitle, bold: true))
                    .lineLimit(3)
                    .accessibilityAddTraits(.isHeader)
                Text(detail(game))
                Spacer(minLength: 12)
                // He stands behind the lower block.
                Ace()
                    .frame(width: 190)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(height: 150, alignment: .top)
                    .clipped()
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
            .frame(maxWidth: .infinity, minHeight: 300, alignment: .topLeading)
            .padding([.horizontal, .top], 20)
            VStack(spacing: 4) {
                Button("Open") { model.path = [game.id] }.buttonStyle(PanelButton())
                if game.status == .ended {
                    Button("Mark all paid and close") { markAllPaid(game) }.buttonStyle(QuietPanelButton())
                } else if game.canCloseEven {
                    Button("Close it, nobody won or lost") { closing = game }.buttonStyle(QuietPanelButton())
                }
            }
            .padding(16)
            .background(Color.deepPlum)
        }
        .foregroundStyle(.white)
        .background(Color.plum)
        .clipShape(.rect(cornerRadius: 20))
    }

    private func row(_ game: Game) -> some View {
        Button { model.path = [game.id] } label: {
            HStack {
                VStack(alignment: .leading) {
                    Text(game.name).font(.words(.title3, bold: true))
                    Text(detail(game)).font(.words(.subheadline)).foregroundStyle(Color.muted)
                }
                Spacer()
                Text("Open").font(.words(.body, bold: true))
            }
            .padding(16)
            .background(Color.soft, in: .rect(cornerRadius: 16))
        }
        .buttonStyle(.plain)
    }

    private func markAllPaid(_ game: Game) {
        let marked = game.unpaid
        model.change(game.id) { game in marked.forEach { game.mark($0, paid: true) } }
        model.say("\(game.name) closed, \(marked.count) \(marked.count == 1 ? "payment" : "payments") marked paid") {
            model.change(game.id) { game in marked.forEach { game.mark($0, paid: false) } }
        }
    }
}

private struct PanelButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.words(.title3, bold: true))
            .foregroundStyle(Color.plum)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(.white, in: .rect(cornerRadius: 12))
            .opacity(configuration.isPressed ? 0.75 : 1)
    }
}

private struct QuietPanelButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.words(.body, bold: true))
            .frame(maxWidth: .infinity, minHeight: 44)
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(.rect)
    }
}
