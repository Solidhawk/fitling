import Foundation
import SwiftData
import FitlingCore

/// What the user ate and drank, read and written on the main context. Every write marks the
/// row for the next sync; nothing here talks to the network.
@MainActor
struct FoodDiary {
    let context: ModelContext
    let userID: UUID
    var now: () -> Date = Date.init

    /// How many products "recent" shows (FoodLog.recentLimit).
    static let recentLimit = FoodLog.recentLimit

    func entries(on day: Day) -> [FoodEntry] {
        let dayString = day.isoString
        let descriptor = FetchDescriptor<FoodEntry>(
            predicate: #Predicate<FoodEntry> { $0.consumedOn == dayString && $0.deletedAt == nil },
            sortBy: [SortDescriptor(\.updatedAt)]
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    func waterMl(on day: Day) -> Int {
        let dayString = day.isoString
        let descriptor = FetchDescriptor<WaterEntry>(
            predicate: #Predicate<WaterEntry> { $0.consumedOn == dayString && $0.deletedAt == nil }
        )
        return ((try? context.fetch(descriptor)) ?? []).reduce(0) { $0 + $1.amountMl }
    }

    /// One glass at a time, so two devices that log water offline add up instead of colliding.
    func addWater(_ amountMl: Int, on day: Day) {
        context.insert(WaterEntry(id: UUID(), userID: userID, consumedOn: day, amountMl: amountMl, updatedAt: now()))
        try? context.save()
    }

    /// Takes the newest glass of the day back, as a deletion marker until the server has it; a day without water stays
    /// as it is (UNFORGET A6).
    func removeLastWater(on day: Day) {
        let dayString = day.isoString
        var descriptor = FetchDescriptor<WaterEntry>(
            predicate: #Predicate<WaterEntry> { $0.consumedOn == dayString && $0.deletedAt == nil },
            sortBy: [SortDescriptor(\.updatedAt, order: .reverse)]
        )
        descriptor.fetchLimit = 1
        guard let last = (try? context.fetch(descriptor))?.first else { return }
        last.deletedAt = now()
        last.updatedAt = now()
        last.needsPush = true
        try? context.save()
    }

    /// Stores what `quantity` of the product adds to the day, as it is now: changing the product
    /// later does not change this entry. Nil when the product has no kcal or the amount cannot be
    /// worked out (servings of a product without a serving size).
    @discardableResult
    func log(_ product: Product, quantity: Double, unit: QuantityUnit, meal: MealSlot, on day: Day, languages: [String]) -> FoodEntry? {
        let per100 = NutrientsPer100(kcal: product.kcal100, proteinG: product.protein100, carbsG: product.carbs100, fatG: product.fat100)
        guard let nutrients = FoodMath.nutrients(per100: per100, quantity: quantity, unit: unit, servingSize: product.servingSize) else {
            return nil
        }
        let entry = FoodEntry(
            id: UUID(), userID: userID, consumedOn: day, meal: meal, name: FoodLog.storedName(product.name.text(preferring: languages)),
            quantity: FoodLog.storedQuantity(quantity), quantityUnit: unit.rawValue, kcal: nutrients.kcal, updatedAt: now()
        )
        entry.productID = product.id
        entry.proteinG = nutrients.proteinG
        entry.carbsG = nutrients.carbsG
        entry.fatG = nutrients.fatG
        context.insert(entry)
        try? context.save()
        return entry
    }

    /// A logged entry that is still there.
    func entry(_ id: UUID) -> FoodEntry? {
        var descriptor = FetchDescriptor<FoodEntry>(predicate: #Predicate<FoodEntry> { $0.id == id && $0.deletedAt == nil })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    /// Gives a logged entry another amount and meal (UNFORGET A6). What it holds scales from what it was logged with,
    /// so a product changed since does not change it. False, with nothing changed, when the row would be refused.
    @discardableResult
    func update(_ entry: FoodEntry, quantity: Double, meal: MealSlot) -> Bool {
        let logged = Nutrients(kcal: entry.kcal, proteinG: entry.proteinG, carbsG: entry.carbsG, fatG: entry.fatG)
        guard let nutrients = Portion.rescaled(logged, from: entry.quantity, to: quantity) else { return false }
        entry.quantity = FoodLog.storedQuantity(quantity)
        entry.meal = meal.rawValue
        entry.kcal = nutrients.kcal
        entry.proteinG = nutrients.proteinG
        entry.carbsG = nutrients.carbsG
        entry.fatG = nutrients.fatG
        entry.updatedAt = now()
        entry.needsPush = true
        try? context.save()
        return true
    }

    /// The meal to log again (UNFORGET A7): the latest day within six days before `day` that had it, with what was eaten
    /// then, in the order it was logged; nothing when `day` has that meal already.
    func mealAgain(_ meal: MealSlot, before day: Day) -> (day: Day, entries: [FoodEntry])? {
        let days = (0...FoodLog.againDays).map { day.adding(-$0).isoString }
        let descriptor = FetchDescriptor<FoodEntry>(
            predicate: #Predicate<FoodEntry> { days.contains($0.consumedOn) && $0.deletedAt == nil },
            sortBy: [SortDescriptor(\.updatedAt)]
        )
        let entries = (try? context.fetch(descriptor)) ?? []
        let logged = entries.compactMap { entry in
            Day(isoString: entry.consumedOn).map { (day: $0, meal: MealSlot(rawValue: entry.meal) ?? .snack) }
        }
        guard let found = FoodLog.againDay(for: meal, before: day, logged: logged) else { return nil }
        return (found, entries.filter { $0.consumedOn == found.isoString && $0.meal == meal.rawValue })
    }

    /// Logs what was eaten then once more, as it was then: the same names and values, also when a product changed
    /// since, in the same order (UNFORGET A7).
    @discardableResult
    func logAgain(_ entries: [FoodEntry], meal: MealSlot, on day: Day) -> [FoodEntry] {
        let moment = now()
        let copies = entries.enumerated().map { index, entry in
            // A millisecond apart, so the day lists them in the order they were logged then.
            let copy = FoodEntry(
                id: UUID(), userID: userID, consumedOn: day, meal: meal, name: entry.name, quantity: entry.quantity,
                quantityUnit: entry.quantityUnit, kcal: entry.kcal, updatedAt: moment.addingTimeInterval(Double(index) / 1000)
            )
            copy.productID = entry.productID
            copy.recipeID = entry.recipeID
            copy.proteinG = entry.proteinG
            copy.carbsG = entry.carbsG
            copy.fatG = entry.fatG
            context.insert(copy)
            return copy
        }
        try? context.save()
        return copies
    }

    /// A recipe logged straight from the log sheet (UNFORGET A7): as servings, under its title, with the recipe it came
    /// from, holding `nutrients` (its values per serving times the servings, RecipePortionViewModel).
    @discardableResult
    func logRecipe(_ recipeID: UUID, name: String, servings: Double, nutrients: Nutrients, meal: MealSlot, on day: Day) -> FoodEntry {
        let entry = FoodEntry(
            id: UUID(), userID: userID, consumedOn: day, meal: meal, name: name, quantity: FoodLog.storedQuantity(servings),
            quantityUnit: QuantityUnit.serving.rawValue, kcal: nutrients.kcal, updatedAt: now()
        )
        entry.recipeID = recipeID
        entry.proteinG = nutrients.proteinG
        entry.carbsG = nutrients.carbsG
        entry.fatG = nutrients.fatG
        context.insert(entry)
        try? context.save()
        return entry
    }

    /// A deletion is a marker until the server has it; then the sync removes the row.
    func delete(_ entry: FoodEntry) {
        entry.deletedAt = now()
        entry.updatedAt = now()
        entry.needsPush = true
        try? context.save()
    }

    /// The last different products the user logged, most recent first.
    func recentProducts() -> [Product] {
        var descriptor = FetchDescriptor<FoodEntry>(
            predicate: #Predicate<FoodEntry> { $0.deletedAt == nil && $0.productID != nil },
            sortBy: [SortDescriptor(\.updatedAt, order: .reverse)]
        )
        descriptor.fetchLimit = 200
        let logged = ((try? context.fetch(descriptor)) ?? []).compactMap { entry in
            entry.productID.map { (productID: $0, updatedAt: entry.updatedAt) }
        }
        return Array(FoodLog.recentProductIDs(logged).lazy.compactMap { product($0) }.prefix(Self.recentLimit))
    }

    /// What the user usually eats at this meal (FoodLog.usualProductIDs), from the newest 200 entries of that meal.
    func usualProducts(at meal: MealSlot) -> [Product] {
        let name = meal.rawValue
        var descriptor = FetchDescriptor<FoodEntry>(
            predicate: #Predicate<FoodEntry> { $0.deletedAt == nil && $0.productID != nil && $0.meal == name },
            sortBy: [SortDescriptor(\.updatedAt, order: .reverse)]
        )
        descriptor.fetchLimit = 200
        let logged = ((try? context.fetch(descriptor)) ?? []).compactMap { entry -> (productID: UUID, day: Day, updatedAt: Date)? in
            guard let productID = entry.productID, let day = Day(isoString: entry.consumedOn) else { return nil }
            return (productID: productID, day: day, updatedAt: entry.updatedAt)
        }
        return Array(FoodLog.usualProductIDs(logged).lazy.compactMap { product($0) }.prefix(FoodLog.usualLimit))
    }

    func favoriteProducts() -> [Product] {
        let descriptor = FetchDescriptor<FavoriteProduct>(predicate: #Predicate<FavoriteProduct> { $0.deletedAt == nil })
        var seen = Set<UUID>()
        return ((try? context.fetch(descriptor)) ?? [])
            .filter { seen.insert($0.productID).inserted }
            .compactMap { product($0.productID) }
    }

    func isFavorite(_ product: Product) -> Bool {
        let id = product.id
        let descriptor = FetchDescriptor<FavoriteProduct>(predicate: #Predicate<FavoriteProduct> { $0.productID == id && $0.deletedAt == nil })
        return ((try? context.fetchCount(descriptor)) ?? 0) > 0
    }

    func setFavorite(_ product: Product, _ favorite: Bool) {
        let id = product.id
        let descriptor = FetchDescriptor<FavoriteProduct>(predicate: #Predicate<FavoriteProduct> { $0.productID == id && $0.deletedAt == nil })
        let existing = (try? context.fetch(descriptor)) ?? []
        if favorite, existing.isEmpty {
            context.insert(FavoriteProduct(id: UUID(), userID: userID, productID: id, updatedAt: now()))
        } else if !favorite {
            for row in existing {
                row.deletedAt = now()
                row.updatedAt = now()
                row.needsPush = true
            }
        }
        try? context.save()
    }

    /// Products on this device whose name or brand holds every word of the text, in any order, ignoring case and
    /// accents; the best match first, as the server ranks them (FoodLog.bestMatches).
    func searchLocally(_ text: String) -> [Product] {
        let term = Self.searchKey(text)
        // The longest word narrows the fetch most; FoodLog.bestMatches checks the others and ranks.
        guard let longest = FoodLog.searchWords(term).max(by: { $0.count < $1.count }) else { return [] }
        let descriptor = FetchDescriptor<Product>(
            predicate: #Predicate<Product> { $0.deletedAt == nil && $0.searchName.contains(longest) }
        )
        let candidates = (try? context.fetch(descriptor)) ?? []
        return Array(FoodLog.bestMatches(candidates, key: term, searchName: \.searchName, isVerified: \.isVerified).prefix(30))
    }

    /// For a product the source gave no kcal for: the user's own copy with the kcal they read
    /// on the package. The shared row stays as it is (ARCHITECTURE §5.2).
    func ownCopy(of product: Product, kcal100: Double) -> Product {
        let copy = Product(id: UUID(), ownerID: userID, source: "user", name: product.name, quantityUnit: product.quantityUnit, updatedAt: now())
        copy.gtin = product.gtin
        copy.brand = product.brand
        copy.searchName = product.searchName
        copy.servingSize = product.servingSize
        copy.servingLabel = product.servingLabel
        copy.kcal100 = kcal100
        copy.protein100 = product.protein100
        copy.carbs100 = product.carbs100
        copy.sugars100 = product.sugars100
        copy.fat100 = product.fat100
        copy.saturatedFat100 = product.saturatedFat100
        copy.fiber100 = product.fiber100
        copy.salt100 = product.salt100
        copy.imageURL = product.imageURL
        context.insert(copy)
        try? context.save()
        return copy
    }

    func product(_ id: UUID) -> Product? {
        var descriptor = FetchDescriptor<Product>(predicate: #Predicate<Product> { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    /// Lower case without accents, the form `search_name` is stored in (FoodLog.searchKey).
    static func searchKey(_ text: String) -> String {
        FoodLog.searchKey(text)
    }
}
