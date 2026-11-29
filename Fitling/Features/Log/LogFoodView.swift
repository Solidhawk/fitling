import SwiftUI
import FitlingCore

/// Where the app gets products from: the Edge Function for barcodes and the shared cache for
/// names. Real in the app, fakes in the tests and the UI test.
struct FoodServices {
    let source: any ProductSource
    let search: any ProductSearching
    let openFoodFacts: any OpenFoodFactsSearching
    let sharing: any ProductSharing
}

struct LogFoodView: View {
    @State private var viewModel: LogFoodViewModel
    @State private var path: [LogStep] = []
    @State private var scanning = false
    @State private var pickingRecipe = false
    @State private var recipesToPick: [Recipe] = []
    /// The recipe picked, opened once the picker is gone: a push while the sheet is still going away can be lost.
    @State private var pickedRecipe: UUID?
    @Environment(\.dismiss) private var dismiss
    private let onLogged: () -> Void
    private let sharing: any ProductSharing

    enum LogStep: Hashable {
        case portion(UUID)
        case addProduct(gtin: String?)
        case recipe(UUID)
    }

    init(viewModel: LogFoodViewModel, sharing: any ProductSharing, onLogged: @escaping () -> Void) {
        _viewModel = State(initialValue: viewModel)
        self.sharing = sharing
        self.onLogged = onLogged
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if viewModel.query.isEmpty {
                    Section {
                        Button {
                            scanning = true
                        } label: {
                            Label("log.scan", systemImage: "barcode.viewfinder")
                        }
                        .accessibilityIdentifier("log.scan")
                        Button {
                            path.append(.addProduct(gtin: nil))
                        } label: {
                            Label("log.ownProduct", systemImage: "square.and.pencil")
                        }
                        .accessibilityIdentifier("log.ownProduct")
                        // A recipe straight away, not only from the week menu (UNFORGET A7). The recipes are read once,
                        // as the picker opens.
                        Button {
                            recipesToPick = viewModel.recipes()
                            pickingRecipe = true
                        } label: {
                            Label("log.recipe", systemImage: "fork.knife")
                        }
                        .accessibilityIdentifier("log.recipe")
                    }
                    .listRowBackground(Color.card)
                    // Under scanning, as on the web.
                    if let again = viewModel.again {
                        Section {
                            Button {
                                viewModel.logAgain()
                                onLogged()
                            } label: {
                                Label {
                                    VStack(alignment: .leading, spacing: Spacing.xs) {
                                        Text(againTitle(again.day))
                                        Text(verbatim: "\(again.entries.map(\.name).joined(separator: ", ")) · \(kcalText(again.kcal))")
                                            .font(.footnote)
                                            .foregroundStyle(Color.inkSoft)
                                            .lineLimit(2)
                                    }
                                } icon: {
                                    Image(systemName: "repeat")
                                }
                            }
                            .accessibilityIdentifier("log.again")
                        }
                        .listRowBackground(Color.card)
                    }
                    productSection(usualKey(viewModel.meal), viewModel.usual)
                    productSection("log.favorites", viewModel.favorites)
                    productSection("log.recent", viewModel.recent)
                    if viewModel.usual.isEmpty && viewModel.favorites.isEmpty && viewModel.recent.isEmpty {
                        Section {
                            Text("log.empty").footerStyle()
                        }
                        .listRowBackground(Color.clear)
                    }
                } else {
                    productSection("log.results.device", viewModel.localResults)
                    productSection("log.results.online", viewModel.onlineResults)
                    openFoodFactsSection
                    if viewModel.isSearchingOnline {
                        ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
                    } else if viewModel.asksToTypeMore {
                        Section {
                            Text("log.results.typeMore").footerStyle()
                        }
                        .listRowBackground(Color.card)
                    } else if viewModel.localResults.isEmpty && viewModel.onlineResults.isEmpty && viewModel.openFoodFactsResults.isEmpty {
                        Section {
                            Text("log.results.none").footerStyle()
                            Button("log.ownProduct") { path.append(.addProduct(gtin: nil)) }
                        }
                        .listRowBackground(Color.card)
                    }
                    if viewModel.openFoodFactsFailed && !viewModel.isSearchingOnline {
                        Section {
                            Text("log.results.openFoodFacts.failed").footerStyle()
                        }
                        .listRowBackground(Color.clear)
                    }
                }
            }
            .foregroundStyle(Color.ink)
            .groundBackground()
            .accessibilityIdentifier("log.list")
            .navigationTitle(viewModel.meal.titleKey)
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $viewModel.query, prompt: Text("log.search.prompt"))
            .task(id: viewModel.query) {
                // Waits for a pause in typing, so every keystroke does not search online.
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
                await viewModel.runSearch()
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("common.cancel") { dismiss() }
                }
            }
            .navigationDestination(for: LogStep.self) { step in
                switch step {
                case let .portion(id):
                    if let product = viewModel.product(id) {
                        PortionView(
                            viewModel: PortionViewModel(product: product, diary: viewModel.diary, meal: viewModel.meal, day: viewModel.day),
                            onSaved: onLogged
                        )
                    }
                case let .addProduct(gtin):
                    AddProductView(viewModel: AddProductViewModel(diary: viewModel.diary, gtin: gtin, sharing: sharing)) { product in
                        path.removeLast()
                        path.append(.portion(product.id))
                    }
                case let .recipe(id):
                    if let recipe = viewModel.recipe(id) {
                        RecipePortionView(
                            viewModel: RecipePortionViewModel(recipe: recipe, diary: viewModel.diary, meal: viewModel.meal, day: viewModel.day),
                            onSaved: onLogged
                        )
                    }
                }
            }
            .sheet(isPresented: $pickingRecipe, onDismiss: {
                if let pickedRecipe { path.append(.recipe(pickedRecipe)) }
                pickedRecipe = nil
            }) {
                RecipePicker(recipes: recipesToPick, title: "log.recipe") { recipe in
                    pickedRecipe = recipe.id
                }
            }
            .sheet(isPresented: $scanning) {
                ScanSheet(isLookingUp: viewModel.isLookingUp, typedCodeIsInvalid: viewModel.typedCodeIsInvalid) { code in
                    Task { await viewModel.handleScan(code) }
                } onTyped: { code in
                    Task { await viewModel.handleTyped(code) }
                } onTypedChange: {
                    viewModel.typedCodeChanged()
                }
            }
            .onChange(of: viewModel.scanOutcome) { _, outcome in
                guard let outcome else { return }
                if case let .product(id) = outcome {
                    scanning = false
                    path.append(.portion(id))
                    viewModel.clearScanOutcome()
                }
            }
            .alert(
                "scan.unknown.title",
                isPresented: Binding(get: { unknownGtin != nil }, set: { if !$0 { viewModel.clearScanOutcome() } })
            ) {
                Button("scan.unknown.add") {
                    let gtin = unknownGtin
                    scanning = false
                    viewModel.clearScanOutcome()
                    path.append(.addProduct(gtin: gtin))
                }
                Button("common.cancel", role: .cancel) { viewModel.clearScanOutcome() }
            } message: {
                Text("scan.unknown.body")
            }
            .alert(
                "common.connection.title",
                isPresented: Binding(get: { offlineGtin != nil }, set: { if !$0 { viewModel.clearScanOutcome() } })
            ) {
                Button("common.ok", role: .cancel) { viewModel.clearScanOutcome() }
            } message: {
                Text("scan.offline.body")
            }
        }
    }

    private var unknownGtin: String? {
        if case let .unknown(gtin) = viewModel.scanOutcome { return gtin }
        return nil
    }

    private var offlineGtin: String? {
        if case let .unavailable(gtin) = viewModel.scanOutcome { return gtin }
        return nil
    }

    @ViewBuilder
    private func productSection(_ titleKey: LocalizedStringKey, _ products: [Product]) -> some View {
        if !products.isEmpty {
            Section(titleKey) {
                ForEach(products) { product in
                    Button {
                        path.append(.portion(product.id))
                    } label: {
                        ProductRow(product: product)
                    }
                }
            }
            .listRowBackground(Color.card)
        }
    }

    /// What Open Food Facts finds; a tap looks the product up as a scanned barcode.
    @ViewBuilder
    private var openFoodFactsSection: some View {
        if !viewModel.openFoodFactsResults.isEmpty {
            Section("log.results.openFoodFacts") {
                ForEach(viewModel.openFoodFactsResults) { hit in
                    Button {
                        Task { await viewModel.choose(hit) }
                    } label: {
                        OpenFoodFactsRow(hit: hit, isLookingUp: viewModel.lookingUpGtin == hit.gtin)
                    }
                    .disabled(viewModel.lookingUpGtin != nil)
                }
            }
            .listRowBackground(Color.card)
        }
    }

    /// "Vaak bij het ontbijt" and the like, above Favourites.
    private func usualKey(_ meal: MealSlot) -> LocalizedStringKey {
        switch meal {
        case .breakfast: "log.usual.breakfast"
        case .lunch: "log.usual.lunch"
        case .dinner: "log.usual.dinner"
        case .snack: "log.usual.snack"
        }
    }

    /// "Hetzelfde als gisteren", or the weekday of an earlier day (UNFORGET A7).
    private func againTitle(_ day: Day) -> String {
        // Yesterday as the user lives it, not the day before the one shown (review of Fable 5.2 on PR #77).
        if day == Day(.now, timeZone: .current).adding(-1) { return String(localized: "log.again.yesterday") }
        return String(localized: "log.again.day \(day.startDate.formatted(.dateTime.weekday(.wide)))")
    }

    private func kcalText(_ kcal: Double) -> String {
        Measurement(value: kcal.rounded(), unit: UnitEnergy.kilocalories).formatted(.measurement(width: .abbreviated, usage: .asProvided))
    }
}

struct ProductRow: View {
    let product: Product

    var body: some View {
        HStack(alignment: .center, spacing: Spacing.m) {
            ProductThumbnail(imageURL: product.imageURL, name: product.name.text(preferring: Locale.preferredLanguages))
            VStack(alignment: .leading, spacing: Spacing.xs) {
                Text(product.name.text(preferring: Locale.preferredLanguages))
                    .foregroundStyle(Color.ink)
                if let brand = product.brand {
                    Text(brand).font(.footnote).foregroundStyle(Color.inkSoft)
                }
            }
            Spacer()
            if let kcal = product.kcal100 {
                Text("log.kcalPer100 \(kcal.formatted(.number.precision(.fractionLength(0)))) \(product.quantityUnit)")
                    .font(.footnote)
                    .monospacedDigit()
                    .foregroundStyle(Color.inkSoft)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// A product found in Open Food Facts: photo, name and brand; its values come once it is looked up.
struct OpenFoodFactsRow: View {
    let hit: OpenFoodFactsHit
    let isLookingUp: Bool

    var body: some View {
        HStack(alignment: .center, spacing: Spacing.m) {
            ProductThumbnail(imageURL: hit.imageURL, name: hit.name.text(preferring: Locale.preferredLanguages))
            VStack(alignment: .leading, spacing: Spacing.xs) {
                Text(hit.name.text(preferring: Locale.preferredLanguages))
                    .foregroundStyle(Color.ink)
                if let brand = hit.brand {
                    Text(brand).font(.footnote).foregroundStyle(Color.inkSoft)
                }
            }
            Spacer()
            if isLookingUp {
                ProgressView()
            }
        }
        .accessibilityElement(children: .combine)
    }
}
