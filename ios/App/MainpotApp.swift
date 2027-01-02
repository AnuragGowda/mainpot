import SwiftUI

@main
struct MainpotApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            Group {
                if model.unreadable {
                    ContentUnavailableView {
                        Label("Couldn’t read the saved games", systemImage: "exclamationmark.triangle")
                    } description: {
                        Text("Your saved games have not been replaced. Restart your iPhone and try again.")
                    }
                } else {
                    HomeScreen()
                }
            }
            .environment(model)
            .font(.words(.body))
            .foregroundStyle(Color.ink)
            .tint(.plum)
            .background(.white)
            .sensoryFeedback(.impact(weight: .medium), trigger: model.rebuys)
            .sensoryFeedback(.success, trigger: model.finishes)
        }
    }
}
