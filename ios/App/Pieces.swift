import MainpotKit
import SwiftUI

/// The filled, soft and outlined buttons of the web app.
struct BlockButton: ButtonStyle {
    enum Kind { case primary, soft, outline }
    var kind = Kind.primary
    var wide = true
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.words(.body, bold: true))
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: wide ? 54 : 44)
            .foregroundStyle(kind == .primary ? Color.white : .ink)
            .background(kind == .primary ? Color.plum : kind == .soft ? .soft : .white, in: .rect(cornerRadius: 12))
            .overlay {
                if kind == .outline { RoundedRectangle(cornerRadius: 12).strokeBorder(Color.fieldBorder) }
            }
            .opacity(!isEnabled ? 0.45 : configuration.isPressed ? 0.75 : 1)
            .contentShape(.rect)
    }
}

/// A plain plum text button.
struct LinkStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.words(.body, bold: true))
            .foregroundStyle(Color.plum)
            .frame(minWidth: 44, minHeight: 44)
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(.rect)
    }
}

/// The floating capsule with Undo, above whatever the screen keeps at the bottom.
struct NoticeBar: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let notice = model.notice {
            HStack(spacing: 14) {
                Text(notice.message)
                if let undo = notice.undo {
                    Button("Undo") {
                        model.notice = nil
                        undo()
                    }
                    .buttonStyle(LinkStyle())
                }
            }
            .font(.words(.subheadline))
            .padding(.leading, 18)
            .padding(.trailing, notice.undo == nil ? 18 : 10)
            .frame(minHeight: 48)
            .glassEffect()
            .task(id: notice.id) {
                try? await Task.sleep(for: .seconds(6))
                if !Task.isCancelled, model.notice?.id == notice.id { model.notice = nil }
            }
        }
    }
}

extension View {
    /// What stays at the bottom of a screen: the notice, then the screen's button.
    func bottomBar(@ViewBuilder _ content: () -> some View) -> some View {
        let content = content()
        return safeAreaInset(edge: .bottom, spacing: 0) {
            // Each part pads itself, so an empty bar takes no room and hides nothing.
            VStack(spacing: 0) {
                NoticeBar().padding(.top, 8)
                content.padding(.vertical, 10)
            }
            .padding(.horizontal, 20)
            .frame(maxWidth: .infinity)
            .background(.white)
        }
    }

    /// A list row as the web's tables have it.
    func tableRow() -> some View {
        listRowInsets(EdgeInsets(top: 4, leading: 20, bottom: 4, trailing: 20))
            .listRowBackground(Color.white)
            .listRowSeparatorTint(.hairline)
            .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
    }

    /// A row that is not part of a table.
    func plainRow() -> some View {
        tableRow().listRowSeparator(.hidden)
    }

    /// A sheet as tall as what is in it, up to the full screen.
    func fittedSheet() -> some View {
        modifier(FittedSheet())
    }
}

private struct FittedSheet: ViewModifier {
    @State private var height: CGFloat = 320

    func body(content: Content) -> some View {
        ScrollView {
            content
                .padding(.horizontal, 20)
                .padding(.top, 24)
                .padding(.bottom, 8)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        .presentationDetents([.height(height), .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(.white)
        .font(.words(.body))
        .foregroundStyle(Color.ink)
        .tint(.plum)
    }
}

/// A sheet's title with its Close button.
struct SheetTitle: View {
    let title: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        HStack {
            Text(title)
                .font(.words(.title2, bold: true))
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
            Button("Close", systemImage: "xmark") { dismiss() }
                .labelStyle(.iconOnly)
                .font(.body.weight(.semibold))
                .foregroundStyle(Color.ink)
                .frame(width: 28, height: 30)
                .buttonStyle(.glass)
                .buttonBorderShape(.circle)
        }
    }
}

/// A screen's large title and the line under it.
struct ScreenTitle: View {
    let title: String
    var detail: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.words(.title, bold: true)).accessibilityAddTraits(.isHeader)
            if let detail { Text(detail).foregroundStyle(Color.muted) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A filled field for money, the dollar sign beside the number.
struct AmountField<Field: View>: View {
    var error = false
    var focused = false
    var saved = false
    @ViewBuilder var field: Field

    var body: some View {
        HStack(spacing: 4) {
            Text("$").foregroundStyle(Color.muted).accessibilityHidden(true)
            field
            if saved {
                Image(systemName: "checkmark")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(Color.plum)
                    .accessibilityLabel("Saved")
            }
        }
        .font(.words(.title3, bold: true))
        .modifier(FieldBox(focused: focused, error: error))
    }
}

/// A filled text field, ringed in plum while typing.
struct FieldBox: ViewModifier {
    var focused = false
    var error = false

    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 14)
            .frame(minHeight: 50)
            .background(Color.soft, in: .rect(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12).strokeBorder(error ? Color.red : focused ? .plum : .clear, lineWidth: 2)
            }
    }
}

/// Side by side, or stacked once Dynamic Type reaches the accessibility sizes.
struct NameRow<Name: View, Trailing: View>: View {
    @ViewBuilder var name: Name
    @ViewBuilder var trailing: Trailing
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        Group {
            if size.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 6) {
                    name
                    HStack(spacing: 12) { trailing }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 12) {
                    name.frame(maxWidth: .infinity, alignment: .leading)
                    trailing
                }
            }
        }
        .frame(minHeight: 58)
    }
}

/// The amount in a box, without the dollar sign.
func boxText(_ cents: Int) -> String {
    money(cents).filter { $0 != "$" && $0 != "," }
}

/// The wordmark: a spade dots the i and a chip stands in for the o (components/Logo.tsx).
struct Logo: View {
    @ScaledMetric(relativeTo: .largeTitle) private var size = 34.0

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
            Text("ma")
            Text("ı").overlay(alignment: .top) {
                Image(systemName: "suit.spade.fill")
                    .font(.system(size: size * 0.38))
                    .foregroundStyle(Color.plum)
                    .offset(y: size * 0.06)
            }
            Text("np")
            chip
                .frame(width: size * 0.575, height: size * 0.575)
                .alignmentGuide(.firstTextBaseline) { $0.height - size * 0.015 }
                .padding(.horizontal, size * 0.035)
            Text("t")
        }
        .font(.logo(34))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Mainpot")
    }

    private var chip: some View {
        Canvas { context, canvas in
            let unit = canvas.width / 48
            let circle = { (radius: CGFloat) in
                Path(ellipseIn: CGRect(x: (24 - radius) * unit, y: (24 - radius) * unit, width: radius * 2 * unit, height: radius * 2 * unit))
            }
            context.fill(circle(24), with: .color(.plum))
            var ring = context
            ring.translateBy(x: 24 * unit, y: 24 * unit)
            ring.rotate(by: .degrees(-105))
            ring.translateBy(x: -24 * unit, y: -24 * unit)
            ring.stroke(circle(18.5), with: .color(.lilac), style: StrokeStyle(lineWidth: 6.5 * unit, dash: [9.7 * unit, 9.67 * unit]))
            context.fill(circle(9), with: .color(.white))
        }
    }
}

/// The table edge with Ace on it, along the bottom of a quiet screen.
struct TableEdge: View {
    var body: some View {
        VStack(alignment: .trailing, spacing: 0) {
            Ace().frame(width: 112).padding(.trailing, 44)
            Canvas { context, size in
                context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(.lilac))
                for x in stride(from: 0, to: size.width, by: 46) {
                    context.fill(Path(CGRect(x: x, y: 0, width: 26, height: size.height)), with: .color(.plum))
                }
            }
            .frame(height: 14)
        }
        .accessibilityHidden(true)
    }
}

/// Ace standing on the line below him.
struct AceOnLine: View {
    var body: some View {
        Ace()
            .frame(width: 52)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 4)
    }
}
