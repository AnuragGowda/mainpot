import MainpotKit
import SwiftUI

/// The host's last look at who pays who, before the counts are locked.
struct ReviewScreen: View {
    let game: Game
    let fix: () -> Void
    @Environment(AppModel.self) private var model
    @State private var bank: String?

    private var payments: [Transfer] { game.payments(through: bank) }

    var body: some View {
        List {
            ScreenTitle(title: "Who pays who", detail: "Check it before you lock it in.").plainRow()
            ForEach(payments, id: \.self) { transfer in
                HStack {
                    Text("\(game.name(of: transfer.from)) pays \(game.name(of: transfer.to))")
                    Spacer()
                    Text(money(transfer.cents)).font(.words(.title3, bold: true)).monospacedDigit()
                }
                .font(.words(.title3))
                .frame(minHeight: 58)
                .accessibilityElement(children: .combine)
                .tableRow()
            }
            if payments.isEmpty {
                Text("Nobody owes anything.").font(.words(.title3)).plainRow()
            }
            if game.splitStands {
                let sign = game.difference < 0 ? -1 : 1
                let changes = game.players.compactMap { player in
                    game.proposedSplit[player.id].map { "\(player.name) \(signedMoney(sign * $0))" }
                }
                Text("\(money(abs(game.difference))) count difference split: \(changes.joined(separator: ", ")).")
                    .font(.words(.subheadline))
                    .foregroundStyle(Color.muted)
                    .plainRow()
            }
            if !payments.isEmpty || bank != nil {
                ways.plainRow()
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .bottomBar {
            Button("Looks right") { model.change(game.id) { try $0.finish(bank: bank) } }
                .buttonStyle(BlockButton())
        }
        // One way back: to the count.
        .navigationBarBackButtonHidden()
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { Button("Fix a count", action: fix) }
        }
    }

    private var ways: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { pair }
                VStack(spacing: 8) { pair }
            }
            if game.players.count > 1 {
                Menu {
                    ForEach(game.players.dropFirst()) { player in
                        Button("All through \(player.name)") { bank = player.id }
                    }
                } label: {
                    Text("Other ways")
                        .font(.words(.body, bold: true))
                        .foregroundStyle(Color.plum)
                        .frame(minHeight: 44)
                }
            }
        }
        .padding(.top, 8)
    }

    @ViewBuilder private var pair: some View {
        choice("Pay each other", active: bank == nil) { bank = nil }
        let through = bank ?? game.host.id
        choice("All through \(game.name(of: through))", active: bank != nil) { bank = through }
    }

    private func choice(_ label: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.words(.body, bold: true))
                .padding(.horizontal, 10)
                .frame(maxWidth: .infinity, minHeight: 48)
                .foregroundStyle(active ? Color.plum : .ink)
                .background(Color.soft, in: .rect(cornerRadius: 10))
                .overlay { if active { RoundedRectangle(cornerRadius: 10).strokeBorder(Color.plum, lineWidth: 2) } }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
    }
}
