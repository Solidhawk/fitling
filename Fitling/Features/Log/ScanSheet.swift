import SwiftUI
import Vision
import VisionKit

/// The camera looks for EAN-13, EAN-8 and UPC barcodes. Where scanning is not possible (no
/// camera, no permission, the simulator), the barcode can be typed in.
struct ScanSheet: View {
    /// A code is being looked up (UNFORGET A3).
    let isLookingUp: Bool
    /// The last typed code was no barcode (A3).
    let typedCodeIsInvalid: Bool
    /// A code the camera read; a misread is ignored, so the camera keeps looking.
    let onCode: @MainActor (String) -> Void
    /// A code typed in; a wrong one is told.
    let onTyped: @MainActor (String) -> Void
    /// The typed code changed, or the sheet opened: an old message goes.
    let onTypedChange: @MainActor () -> Void
    @State private var typed = ""
    @Environment(\.dismiss) private var dismiss

    private var canScan: Bool {
        DataScannerViewController.isSupported && DataScannerViewController.isAvailable
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: Spacing.l) {
                if canScan {
                    BarcodeScanner(onCode: onCode)
                        .clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                        .accessibilityLabel(Text("scan.title"))
                } else {
                    Text("scan.unavailable")
                        .foregroundStyle(Color.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                HStack(spacing: Spacing.s) {
                    TextField("scan.manual.field", text: $typed)
                        .accessibilityLabel(Text("scan.manual.field"))
                        .keyboardType(.numberPad)
                        .textFieldStyle(.roundedBorder)
                        .accessibilityIdentifier("scan.manual")
                    Button("scan.manual.submit") { onTyped(typed) }
                        .buttonStyle(SecondaryButtonStyle())
                        .fixedSize()
                        .disabled(typed.isEmpty)
                        .accessibilityIdentifier("scan.manual.submit")
                }
                if typedCodeIsInvalid {
                    Text("scan.manual.invalid")
                        .font(.footnote)
                        .foregroundStyle(Color.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if isLookingUp {
                    ProgressView("scan.lookingUp")
                        .foregroundStyle(Color.ink)
                }
            }
            .padding(Spacing.l)
            .onAppear { onTypedChange() }
            .onChange(of: typed) { onTypedChange() }
            .onChange(of: typedCodeIsInvalid) { _, invalid in
                // Read out: the message appears under the field while focus stays on the button.
                if invalid { AccessibilityNotification.Announcement(String(localized: "scan.manual.invalid")).post() }
            }
            .frame(maxHeight: .infinity, alignment: .top)
            .background(Color.ground)
            .navigationTitle("scan.title")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("common.cancel") { dismiss() }
                }
            }
        }
    }
}

private struct BarcodeScanner: UIViewControllerRepresentable {
    let onCode: @MainActor (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.ean13, .ean8, .upce])],
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: false,
            isHighlightingEnabled: true
        )
        scanner.delegate = context.coordinator
        try? scanner.startScanning()
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {}

    static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
        scanner.stopScanning()
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onCode: onCode)
    }

    // Main actor, like the scanner; @preconcurrency in case the SDK declares the delegate without it.
    @MainActor
    final class Coordinator: NSObject, @preconcurrency DataScannerViewControllerDelegate {
        let onCode: @MainActor (String) -> Void
        /// The scanner reports the same code many times while it is in view.
        private var lastCode: String?

        init(onCode: @escaping @MainActor (String) -> Void) {
            self.onCode = onCode
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in addedItems {
                guard case let .barcode(barcode) = item, let code = barcode.payloadStringValue, code != lastCode else { continue }
                lastCode = code
                onCode(code)
                return
            }
        }
    }
}
