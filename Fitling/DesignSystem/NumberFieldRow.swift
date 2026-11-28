import SwiftUI

/// A number with its name beside it, so a filled-in form still says which number is which (UNFORGET A12). The field
/// carries the name for VoiceOver, once; the text beside it is only for the eye. At the largest text sizes the field
/// moves under its name instead of squeezing it (review of Fable 5.2 on PR #73).
struct NumberFieldRow: View {
    let label: LocalizedStringKey
    @Binding var value: Double?
    var unit: String?
    var fieldWidth: CGFloat = 120
    let identifier: String
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let stacked = dynamicTypeSize.isAccessibilitySize
        let layout = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Spacing.xs))
            : AnyLayout(HStackLayout(spacing: Spacing.s))
        layout {
            Text(label)
                .accessibilityHidden(true)
            if !stacked {
                Spacer(minLength: 0)
            }
            HStack(spacing: Spacing.s) {
                // No placeholder: the name is already beside the field.
                TextField(label, value: $value, format: .number, prompt: Text(verbatim: ""))
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(stacked ? .leading : .trailing)
                    .monospacedDigit()
                    .frame(maxWidth: stacked ? .infinity : fieldWidth)
                    // The title of a TextField is only its placeholder: without one the field would have no name for
                    // VoiceOver (CI run 46161419704).
                    .accessibilityLabel(Text(label))
                    .accessibilityIdentifier(identifier)
                if let unit {
                    Text(verbatim: unit).foregroundStyle(Color.inkSoft)
                }
            }
        }
    }
}
