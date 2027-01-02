import MainpotKit
import SwiftUI

struct NewGameScreen: View {
    private enum Field { case name, buyIn, host }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var buyIn: String
    @State private var host = ""
    @State private var other = false
    @State private var errors: [Field: String] = [:]
    @FocusState private var focus: Field?
    private let presets: [Int]

    init(seed: NewGame) {
        _name = State(initialValue: seed.name)
        _buyIn = State(initialValue: boxText(seed.buyIn))
        // Another last amount takes the nearest preset's place, so the row stays in order.
        var row = [1000, 2000, 5000]
        if !row.contains(seed.buyIn) {
            let nearest = row.indices.min { abs(row[$0] - seed.buyIn) < abs(row[$1] - seed.buyIn) }!
            row[nearest] = seed.buyIn
        }
        presets = row
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    SheetTitle(title: "New game")
                    labelled("Name", .name) {
                        TextField("Name", text: $name)
                            .focused($focus, equals: .name)
                            .submitLabel(.next)
                            .onSubmit { focus = .host }
                    }
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Buy-in").font(.words(.subheadline))
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: 8)], spacing: 8) {
                            ForEach(presets, id: \.self) { amount in
                                choice(money(amount), pressed: !other && cents(buyIn) == amount) {
                                    other = false
                                    buyIn = boxText(amount)
                                }
                            }
                            choice("Other", pressed: other) {
                                other = true
                                buyIn = ""
                                focus = .buyIn
                            }
                        }
                    }
                    if other {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Buy-in amount").font(.words(.subheadline))
                            AmountField(error: errors[.buyIn] != nil, focused: focus == .buyIn) {
                                TextField("Buy-in amount", text: $buyIn)
                                    .keyboardType(.decimalPad)
                                    .focused($focus, equals: .buyIn)
                                    .onChange(of: buyIn) { _, text in buyIn = cleanAmount(text) }
                            }
                        }
                    }
                    if let error = errors[.buyIn] { Text(error).font(.words(.subheadline)).foregroundStyle(.red) }
                    labelled("Your name", .host) {
                        TextField("Your name", text: $host)
                            .textContentType(.givenName)
                            .focused($focus, equals: .host)
                            .submitLabel(.go)
                            .onSubmit(start)
                    }
                    Button("Start game", action: start).buttonStyle(BlockButton())
                }
                .padding(.horizontal, 20)
                .padding(.top, 24)
            }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if focus == nil { TableEdge() }
            }
            .toolbarVisibility(.hidden, for: .navigationBar)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") { focus = nil }
                }
            }
        }
        .presentationBackground(.white)
        .font(.words(.body))
        .foregroundStyle(Color.ink)
        .tint(.plum)
        .onAppear { host = model.saved.playerName }
    }

    private func labelled(_ label: String, _ field: Field, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.words(.subheadline)).accessibilityHidden(true)
            content().modifier(FieldBox(focused: focus == field))
            if let error = errors[field] { Text(error).font(.words(.subheadline)).foregroundStyle(.red) }
        }
    }

    private func choice(_ label: String, pressed: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.words(.body, bold: true))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity, minHeight: 50)
                .foregroundStyle(pressed ? Color.white : .ink)
                .background(pressed ? Color.plum : .soft, in: .rect(cornerRadius: 10))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(pressed ? .isSelected : [])
    }

    private func start() {
        errors[.name] = gameNameError(name)
        errors[.host] = playerNameError(host)
        errors[.buyIn] = buyInError(buyIn)
        guard errors.isEmpty, let amount = cents(buyIn) else { return }
        do {
            try model.start(name: name, host: host, buyIn: amount)
            dismiss()
        } catch {
            errors[.host] = error.localizedDescription
        }
    }
}
