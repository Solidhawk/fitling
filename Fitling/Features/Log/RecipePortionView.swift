import SwiftUI
import FitlingCore

/// How many servings of a recipe, logged straight from the log sheet (UNFORGET A7).
struct RecipePortionView: View {
    @State private var viewModel: RecipePortionViewModel
    private let onSaved: () -> Void

    init(viewModel: RecipePortionViewModel, onSaved: @escaping () -> Void) {
        _viewModel = State(initialValue: viewModel)
        self.onSaved = onSaved
    }

    var body: some View {
        Form {
            Section {
                HStack(spacing: Spacing.s) {
                    TextField("portion.unit.serving", value: $viewModel.servings, format: .number)
                        .keyboardType(.decimalPad)
                        .font(.title3.weight(.semibold))
                        .monospacedDigit()
                        .accessibilityLabel(Text("portion.unit.serving"))
                        .accessibilityIdentifier("recipe.servings")
                    Text("day.entry.servings")
                        .foregroundStyle(Color.inkSoft)
                }
            } footer: {
                // Save is off for such an amount; this says why.
                if let problem = viewModel.problem {
                    Text(problemText(problem)).footerStyle()
                }
            }
            .listRowBackground(Color.card)

            if let preview = viewModel.preview {
                Section {
                    LabeledContent("portion.energy") {
                        Text(energy(preview.kcal)).fontWeight(.heavy).monospacedDigit()
                    }
                    macroRow("targets.protein", preview.proteinG)
                    macroRow("targets.carbs", preview.carbsG)
                    macroRow("targets.fat", preview.fatG)
                }
                .listRowBackground(Color.card)
            }

            Section {
                SubmitButton(title: "portion.save", isWorking: false) {
                    if viewModel.save() != nil { onSaved() }
                }
                .disabled(!viewModel.canSave)
                .accessibilityIdentifier("recipe.save")
                .buttonRow()
            }
        }
        .foregroundStyle(Color.ink)
        .groundBackground()
        .accessibilityIdentifier("recipe.form")
        .navigationTitle(Text(verbatim: viewModel.title))
        .navigationBarTitleDisplayMode(.inline)
        // VoiceOver hears why Save went off while typing, not only when it reaches the footer.
        .onChange(of: viewModel.problem) { _, problem in
            if let problem { AccessibilityNotification.Announcement(String(localized: problemText(problem))).post() }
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
