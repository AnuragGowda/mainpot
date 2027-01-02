import MainpotKit
import SwiftUI

/// One game, showing what its stage needs.
struct GameScreen: View {
    let id: String
    @Environment(AppModel.self) private var model
    @State private var reviewing = false

    var body: some View {
        if let game = model.game(id) {
            Group {
                switch game.status {
                case .active: RoomScreen(game: game)
                case .settling where reviewing && game.canSeeWhoPays: ReviewScreen(game: game) { reviewing = false }
                case .settling: CountScreen(game: game) { reviewing = true }
                case .ended: FinishedScreen(game: game).onAppear { reviewing = false }
                }
            }
            .background(.white)
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}
