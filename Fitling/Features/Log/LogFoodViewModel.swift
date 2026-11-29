import Foundation
import Observation
import SwiftData
import FitlingCore

/// Choosing what to log: search by name (on the device first, then online), what is usual at this
/// meal, recent products, favourites, or a scanned barcode.
@Observable
@MainActor
final class LogFoodViewModel {
    /// What a scan led to.
    enum ScanOutcome: Equatable {
        /// Ready to log: the product sheet opens.
        case product(UUID)
        /// Nobody knows this barcode: offer to add it as the user's own product.
        case unknown(gtin: String)
        /// Offline and not on the device: keep the barcode, try again later.
        case unavailable(gtin: String)
    }

    /// Online results appear from this many characters on, so a single letter does not ask the
    /// server for everything.
    /// "ei" and "ui" are foods, so two letters already search all products (UNFORGET A2); one letter stays on the device.
    static let onlineSearchMinimum = 2
    static let onlineSearchLimit = 30

    let meal: MealSlot
    let day: Day
    var query = ""
    private(set) var localResults: [Product] = []
    private(set) var onlineResults: [Product] = []
    /// What Open Food Facts finds that the lists above do not show (the same barcode).
    private(set) var openFoodFactsResults: [OpenFoodFactsHit] = []
    /// Open Food Facts could not be asked for the last term: the list says why there are no more.
    private(set) var openFoodFactsFailed = false
    /// The hit being looked up, which shows that it is busy until its portion opens.
    private(set) var lookingUpGtin: String?
    private(set) var isSearchingOnline = false
    /// What the user usually eats at this meal (FoodDiary.usualProducts); not under `recent` as well.
    private(set) var usual: [Product] = []
    private(set) var recent: [Product] = []
    private(set) var favorites: [Product] = []
    /// The same meal as on an earlier day, to log again with one tap (UNFORGET A7).
    private(set) var again: MealAgain?

    struct MealAgain {
        let day: Day
        let entries: [FoodEntry]

        var kcal: Double {
            entries.reduce(0) { $0 + $1.kcal }
        }
    }
    private(set) var scanOutcome: ScanOutcome?

    let diary: FoodDiary
    private let lookup: ProductLookup
    private let search: any ProductSearching
    private let openFoodFacts: any OpenFoodFactsSearching
    private var searchGeneration = 0

    init(
        meal: MealSlot, day: Day, diary: FoodDiary, lookup: ProductLookup, search: any ProductSearching,
        openFoodFacts: any OpenFoodFactsSearching
    ) {
        self.meal = meal
        self.day = day
        self.diary = diary
        self.lookup = lookup
        self.search = search
        self.openFoodFacts = openFoodFacts
        reloadLists()
    }

    func reloadLists() {
        usual = diary.usualProducts(at: meal)
        let usualIDs = Set(usual.map(\.id))
        recent = diary.recentProducts().filter { !usualIDs.contains($0.id) }
        favorites = diary.favoriteProducts()
        again = diary.mealAgain(meal, before: day).map { MealAgain(day: $0.day, entries: $0.entries) }
    }

    /// Shared and own recipes, to log one straight away (UNFORGET A7); none without a profile on this device.
    func recipes() -> [Recipe] {
        guard let profile = diary.context.profile(of: diary.userID) else { return [] }
        return MenuStore(context: diary.context, profile: profile).recipes()
    }

    func recipe(_ id: UUID) -> Recipe? {
        var descriptor = FetchDescriptor<Recipe>(predicate: #Predicate<Recipe> { $0.id == id && $0.deletedAt == nil })
        descriptor.fetchLimit = 1
        return (try? diary.context.fetch(descriptor))?.first
    }

    /// What was eaten then, logged again today.
    func logAgain() {
        guard let again else { return }
        diary.logAgain(again.entries, meal: meal, on: day)
    }

    /// Local results at once; online results and those of Open Food Facts after them, without the products already
    /// shown.
    func runSearch() async {
        searchGeneration += 1
        let generation = searchGeneration
        let term = FoodDiary.searchKey(query)
        localResults = diary.searchLocally(term)
        onlineResults = []
        openFoodFactsResults = []
        openFoodFactsFailed = false
        guard term.count >= Self.onlineSearchMinimum else { return }
        isSearchingOnline = true
        defer { if generation == searchGeneration { isSearchingOnline = false } }
        // Open Food Facts is asked at the same time, with the term as typed: its index does not fold accents.
        let source = openFoodFacts
        let typed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        async let fromOpenFoodFacts = LogFoodViewModel.hits(from: source, for: typed)
        if let records = try? await search.search(term, limit: Self.onlineSearchLimit), generation == searchGeneration {
            let shown = Set(localResults.map(\.id))
            onlineResults = records.filter { !shown.contains($0.id) }.map(store)
        }
        let hits = await fromOpenFoodFacts
        // Typing on cancels this search, and the request fails for that alone: that is no failure to tell (review of
        // Fable 5.2 on PR #91).
        guard generation == searchGeneration, !Task.isCancelled else { return }
        guard let hits else {
            openFoodFactsFailed = true
            return
        }
        let shownGtins = Set((localResults + onlineResults).compactMap(\.gtin))
        openFoodFactsResults = hits.filter { !shownGtins.contains($0.gtin) }
    }

    /// What Open Food Facts finds in the user's languages and region; nil when it could not be asked.
    nonisolated private static func hits(from source: any OpenFoodFactsSearching, for query: String) async -> [OpenFoodFactsHit]? {
        try? await source.search(query, languages: Locale.preferredLanguages, region: Locale.current.region?.identifier)
    }

    /// A hit of Open Food Facts is looked up as a scanned barcode: the product sheet opens once Fitling has it.
    func choose(_ hit: OpenFoodFactsHit) async {
        guard lookingUpGtin == nil else { return }
        lookingUpGtin = hit.gtin
        defer { lookingUpGtin = nil }
        await handleScan(hit.gtin)
    }

    /// One letter only searches this device: the list says to type on instead of "nothing found" (A2).
    var asksToTypeMore: Bool {
        let term = FoodDiary.searchKey(query)
        return !term.isEmpty && term.count < Self.onlineSearchMinimum && localResults.isEmpty
    }

    /// A typed code that is no barcode (UNFORGET A3): the scan sheet says so, and nothing is asked.
    private(set) var typedCodeIsInvalid = false
    /// While a code is looked up, the scan sheet says so: the camera would otherwise seem to do nothing (A3). Counted,
    /// so a second code looked up at the same time keeps it on until both are done.
    private var lookups = 0
    var isLookingUp: Bool { lookups > 0 }

    /// The code in the field changed, or the sheet opened again: a message about the last one no longer applies.
    func typedCodeChanged() {
        typedCodeIsInvalid = false
    }

    /// A code typed in the scan sheet. Unlike a misread from the camera, a wrong one is told.
    func handleTyped(_ code: String) async {
        guard Barcode.normalized(code) != nil else {
            typedCodeIsInvalid = true
            return
        }
        typedCodeIsInvalid = false
        await handleScan(code)
    }

    /// A barcode from the camera or typed in. A misread does nothing: the scanner keeps looking.
    func handleScan(_ code: String) async {
        // A code from the camera, or a good typed one: a message about a wrong typed code no longer applies.
        typedCodeIsInvalid = false
        lookups += 1
        defer { lookups -= 1 }
        switch await lookup.lookUp(scanned: code) {
        case let .found(id):
            scanOutcome = .product(id)
        case .notFound:
            scanOutcome = Barcode.normalized(code).map { .unknown(gtin: $0) }
        case .unavailable:
            scanOutcome = Barcode.normalized(code).map { .unavailable(gtin: $0) }
        case .invalidBarcode:
            break
        }
    }

    func clearScanOutcome() {
        scanOutcome = nil
    }

    func product(_ id: UUID) -> Product? {
        diary.product(id)
    }

    /// A search result from the server is kept on the device, so it can be logged and shows up
    /// under recent afterwards.
    private func store(_ record: ProductRecord) -> Product {
        if let existing = diary.product(record.id) {
            existing.apply(record)
            return existing
        }
        let product = Product.make(from: record)
        diary.context.insert(product)
        try? diary.context.save()
        return product
    }
}
