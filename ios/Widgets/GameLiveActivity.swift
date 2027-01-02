import ActivityKit
import SwiftUI
import WidgetKit

@main
struct MainpotWidgets: WidgetBundle {
    var body: some Widget { GameLiveActivity() }
}

struct GameLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: GameActivity.self) { context in
            HStack(alignment: .bottom, spacing: 14) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(context.attributes.name)
                        .font(.words(.subheadline, bold: true))
                        .foregroundStyle(Color.plum)
                        .lineLimit(1)
                    Text(context.state.total)
                        .font(.words(.largeTitle, bold: true))
                        .foregroundStyle(Color.ink)
                        .contentTransition(.numericText())
                    Text("In play · \(context.state.playersText)")
                        .font(.words(.subheadline))
                        .foregroundStyle(Color.muted)
                }
                .accessibilityElement(children: .combine)
                Spacer(minLength: 0)
                Ace().frame(height: 76)
            }
            .padding(16)
            .activityBackgroundTint(.white)
            .activitySystemActionForegroundColor(.plum)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 0) {
                        Text(context.attributes.name)
                            .font(.words(.subheadline, bold: true))
                            .foregroundStyle(Color.lilac)
                            .lineLimit(1)
                        Text(context.state.total)
                            .font(.words(.largeTitle, bold: true))
                            .foregroundStyle(.white)
                            .contentTransition(.numericText())
                        Text("In play · \(context.state.playersText)")
                            .font(.words(.footnote))
                            .foregroundStyle(Color.lilac)
                    }
                    .accessibilityElement(children: .combine)
                }
            } compactLeading: {
                spade
            } compactTrailing: {
                Text(context.state.total)
                    .font(.words(.subheadline, bold: true))
                    .foregroundStyle(Color.lilac)
                    .accessibilityLabel("\(context.state.total) in play, \(context.state.playersText)")
            } minimal: {
                spade
            }
            .keylineTint(.lilac)
        }
    }

    private var spade: some View {
        Image(systemName: "suit.spade.fill")
            .foregroundStyle(Color.lilac)
            .accessibilityLabel("Mainpot")
    }
}
