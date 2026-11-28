import SwiftUI
import FitlingCore

/// A logged entry with another amount or in another meal (UNFORGET A6), as a sheet over the day.
struct EntryEditView: View {
    @State private var viewModel: EntryEditViewModel
    @Environment(\.dismiss) private var dismiss
    private let onSaved: () -> Void

    init(viewModel: EntryEditViewModel, onSaved: @escaping () -> Void) {
        _viewModel = State(initialValue: viewModel)
        self.onSaved = onSaved
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: Spacing.s) {
                        TextField("portion.quantity", value: $viewModel.quantity, format: .number)
                            .accessibilityLabel(Text("portion.quantity"))
                            .keyboardType(.decimalPad)
                            .font(.title3.weight(.semibold))
                            .monospacedDigit()
                            .accessibilityIdentifier("entry.edit.quantity")
                        unitText
                            .foregroundStyle(Color.inkSoft)
                    }
                } footer: {
                    // Save is off for such an amount; this says why.
                    if let problem = viewModel.problem {
                        Text(problemText(problem)).footerStyle()
                            .accessibilityIdentifier("entry.edit.problem")
                    }
                }
                .listRowBackground(Color.card)

                Section {
                    Picker("day.entry.meal", selection: $viewModel.meal) {
                        ForEach(MealSlot.allCases, id: \.self) { meal in
                            Text(meal.titleKey).tag(meal)
                        }
                    }
                    .tint(Color.ink)
                    .accessibilityIdentifier("entry.edit.meal")
                }
                .listRowBackground(Color.card)

                if let preview = viewModel.preview {
                    Section {
                        LabeledContent("portion.energy") {
                            Text(energy(preview.kcal)).fontWeight(.heavy).monospacedDigit()
                        }
                        .accessibilityIdentifier("entry.edit.energy")
                        macroRow("targets.protein", preview.proteinG)
                        macroRow("targets.carbs", preview.carbsG)
                        macroRow("targets.fat", preview.fatG)
                    }
                    .listRowBackground(Color.card)
                }

                Section {
                    SubmitButton(title: "common.save", isWorking: false) {
                        // Save is on only for an amount that can be stored: false means the entry is gone (deleted on
                        // another device meanwhile), and the form has nothing left to change.
                        if viewModel.save() { onSaved() } else { dismiss() }
                    }
                    .disabled(!viewModel.canSave)
                    .accessibilityIdentifier("entry.edit.save")
                    .buttonRow()
                }
            }
            .foregroundStyle(Color.ink)
            .groundBackground()
            .accessibilityIdentifier("entry.edit.form")
            .navigationTitle(viewModel.name)
            .navigationBarTitleDisplayMode(.inline)
            // VoiceOver hears why Save went off while typing, not only when it reaches the footer.
            .onChange(of: viewModel.problem) { _, problem in
                if let problem { AccessibilityNotification.Announcement(String(localized: problemText(problem))).post() }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("common.cancel") { dismiss() }
                }
            }
        }
    }

    @ViewBuilder
    private var unitText: some View {
        switch viewModel.unit {
        case .serving: Text("day.entry.servings")
        case .millilitre: Text(verbatim: UnitVolume.milliliters.symbol)
        case .gram: Text(verbatim: UnitMass.grams.symbol)
        }
    }

    private func problemText(_ problem: Portion.Problem) -> LocalizedStringResource {
        switch problem {
        case .tooLittle: "portion.tooLittle"
        case .tooMuch: "portion.tooMuch"
        }
    }

    private func macroRow(_ key: LocalizedStringKey, _ grams: Double?) -> some View {
        LabeledContent(key) {
            if let grams {
                Text(Measurement(value: grams, unit: UnitMass.grams), format: .measurement(width: .abbreviated, usage: .asProvided))
                    .monospacedDigit()
            } else {
                Text("portion.unknown").foregroundStyle(Color.inkSoft)
            }
        }
    }

    private func energy(_ kcal: Double) -> String {
        Measurement(value: kcal.rounded(), unit: UnitEnergy.kilocalories).formatted(.measurement(width: .abbreviated, usage: .asProvided))
    }
}
