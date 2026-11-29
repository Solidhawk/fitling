#if os(WASI)
import FoundationEssentials
#else
import Foundation
#endif

/// The rules for logging food that the app and the web share (D-24): how a search term is matched, which products
/// count as recent or as usual for a meal, and what an entry stores.
public enum FoodLog {
    /// How many products "recent" shows (ARCHITECTURE: the last 20 different products).
    public static let recentLimit = 20
    /// A product logged at one meal on at least this many different days is usual there.
    public static let usualMinimumDays = 3
    /// The screen shows at most this many usual products per meal, of those it still finds.
    public static let usualLimit = 5
    /// The database keeps at most this many characters of a name.
    public static let nameLimit = 200
    /// How many days back "the same as" looks for a meal to log again (UNFORGET A7): six, so a weekday never names the
    /// day shown itself.
    public static let againDays = 6

    /// The latest day before `day`, at most `againDays` back, on which `meal` was logged: the meal the user can log
    /// again with one tap. Nil when there is none, and when `day` has that meal already: a tap would log it twice.
    /// `logged` holds the days before and `day` itself.
    public static func againDay(for meal: MealSlot, before day: Day, logged: [(day: Day, meal: MealSlot)]) -> Day? {
        if logged.contains(where: { $0.meal == meal && $0.day == day }) { return nil }
        let earliest = day.adding(-againDays)
        return logged.filter { $0.meal == meal && $0.day < day && $0.day >= earliest }.map(\.day).max()
    }

    /// Lower case, without accents and without white space around it: the form `search_name` is stored in.
    public static func searchKey(_ text: String) -> String {
        text.folded.trimmingWhitespace()
    }

    /// A search key as a regular expression that finds it anywhere, each character taken literally. The server is
    /// searched with `imatch`: in a LIKE pattern PostgREST reads "*" as "%", and that cannot be escaped. Escaped per
    /// scalar, as Postgres reads it: the "*" of a keycap is one character with its mark, but a "*" to the regex.
    public static func searchPattern(_ key: String) -> String {
        let special = "\\^$.|?*+()[]{}".unicodeScalars
        var pattern = String.UnicodeScalarView()
        for scalar in key.unicodeScalars {
            if special.contains(scalar) { pattern.append("\\") }
            pattern.append(scalar)
        }
        return String(pattern)
    }

    /// The words of a search key, each once, in the order they were typed. Split on the plain space only, as the server
    /// does (supabase/search-products.sql): Postgres's `\s` and Swift's white space differ on a no-break space.
    public static func searchWords(_ key: String) -> [String] {
        var seen = Set<String>()
        return key.split(separator: " ").map(String.init).filter { seen.insert($0).inserted }
    }

    /// The items whose search name holds every word of the key, in any order, best first. NEVO turns names around
    /// ("Melk halfvolle") and has many matches, so the order counts. It is the order of public.search_products
    /// (supabase/search-products.sql), so the device and the server rank alike: the first word as the name's first
    /// word, then a name that starts with it, then names where more words start a word, then checked products (NEVO),
    /// then the shortest name. Names are compared per Unicode scalar, as Postgres compares them.
    public static func bestMatches<Item>(
        _ items: [Item], key: String, searchName: (Item) -> String, isVerified: (Item) -> Bool
    ) -> [Item] {
        let words = searchWords(key)
        guard let first = words.first else { return [] }
        let scored = items.enumerated().compactMap { index, item -> (rank: (Int, Int, Int, Int, Int, Int), item: Item)? in
            let name = searchName(item)
            let scalars = name.unicodeScalars
            guard words.allSatisfy({ scalars.firstRange(of: $0.unicodeScalars) != nil }) else { return nil }
            let spaced = (" " + name).unicodeScalars
            let wordStarts = words.filter { spaced.firstRange(of: (" " + $0).unicodeScalars) != nil }.count
            let firstWord = name.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init)
            let rank = (
                firstWord == first ? 0 : 1,
                scalars.starts(with: first.unicodeScalars) ? 0 : 1,
                words.count - wordStarts,
                isVerified(item) ? 0 : 1,
                scalars.count,
                index
            )
            return (rank, item)
        }
        return scored.sorted { $0.rank < $1.rank }.map(\.item)
    }

    /// The products of the newest entries first, each once. The caller keeps the first `recentLimit` it still has.
    public static func recentProductIDs(_ logged: [(productID: UUID, updatedAt: Date)]) -> [UUID] {
        var seen = Set<UUID>()
        return logged.sorted { $0.updatedAt > $1.updatedAt }.compactMap { entry in
            seen.insert(entry.productID).inserted ? entry.productID : nil
        }
    }

    /// What someone usually eats at a meal, from the entries of that meal: the products logged on at least
    /// `usualMinimumDays` different days, the most days first, then the most recently logged (review of the app by
    /// Fable 5.2, 2026-11-28). The caller keeps the first `usualLimit` it still has, so a removed product takes no place.
    public static func usualProductIDs(_ logged: [(productID: UUID, day: Day, updatedAt: Date)]) -> [UUID] {
        var products: [UUID: (days: Set<Day>, newest: Date)] = [:]
        for entry in logged {
            var product = products[entry.productID] ?? (days: [], newest: entry.updatedAt)
            product.days.insert(entry.day)
            product.newest = max(product.newest, entry.updatedAt)
            products[entry.productID] = product
        }
        let usual = products.filter { $0.value.days.count >= usualMinimumDays }
            .map { (id: $0.key, days: $0.value.days.count, newest: $0.value.newest) }
        // The id last, so equal products come in the same order on every device.
        return usual.sorted { ($0.days, $0.newest, $1.id.uuidString) > ($1.days, $1.newest, $0.id.uuidString) }.map(\.id)
    }

    /// The name an entry keeps: what the product was called when it was logged, at most 200 characters as the database
    /// counts them.
    public static func storedName(_ name: String) -> String {
        name.limited(toScalars: nameLimit)
    }

    /// The amount an entry keeps, to one decimal as the database stores it.
    public static func storedQuantity(_ quantity: Double) -> Double {
        (quantity * 10).rounded() / 10
    }
}

/// How much of one product: grams or millilitres, or servings when the product has a serving size (PortionView).
public struct Portion: Sendable, Equatable {
    /// The units this product can be logged in, the serving first.
    public let units: [QuantityUnit]
    public let defaultUnit: QuantityUnit
    public let defaultQuantity: Double

    public init(quantityUnit: String, servingSize: Double?) {
        let base: QuantityUnit = quantityUnit == "ml" ? .millilitre : .gram
        let hasServing = (servingSize ?? 0) > 0
        units = hasServing ? [.serving, base] : [base]
        defaultUnit = hasServing ? .serving : base
        defaultQuantity = hasServing ? 1 : 100
    }

    /// What this portion adds to the day, or nil while the amount is missing or the entry is outside what
    /// `food_entries` accepts: a row the database refuses would stay unsent on the iPhone for good.
    public static func preview(per100: NutrientsPer100, quantity: Double?, unit: QuantityUnit, servingSize: Double?) -> Nutrients? {
        guard let quantity, FoodLog.storedQuantity(quantity) > 0, quantity <= Limits.foodQuantity.upperBound,
              let nutrients = FoodMath.nutrients(per100: per100, quantity: quantity, unit: unit, servingSize: servingSize),
              fitsOneEntry(nutrients)
        else { return nil }
        return nutrients
    }

    /// True when one row of `food_entries` holds these values.
    static func fitsOneEntry(_ nutrients: Nutrients) -> Bool {
        nutrients.kcal <= Limits.entryKcal
            && (nutrients.proteinG ?? 0) <= Limits.entryProteinG
            && (nutrients.carbsG ?? 0) <= Limits.entryCarbsG
            && (nutrients.fatG ?? 0) <= Limits.entryFatG
    }

    /// A logged entry at another amount (UNFORGET A6). What it holds scales from the values it was logged with, not
    /// from the product as it is now: an entry keeps what the product was when it was logged. Nil while the amount is
    /// missing or the row would be refused, as `preview`.
    public static func rescaled(_ logged: Nutrients, from quantity: Double, to newQuantity: Double?) -> Nutrients? {
        guard let newQuantity, quantity > 0 else { return nil }
        let stored = FoodLog.storedQuantity(newQuantity)
        guard stored > 0, newQuantity <= Limits.foodQuantity.upperBound else { return nil }
        let factor = stored / quantity
        func scaled(_ value: Double) -> Double {
            (value * factor * 10).rounded() / 10
        }
        let nutrients = Nutrients(
            kcal: scaled(logged.kcal),
            proteinG: logged.proteinG.map(scaled),
            carbsG: logged.carbsG.map(scaled),
            fatG: logged.fatG.map(scaled)
        )
        return fitsOneEntry(nutrients) ? nutrients : nil
    }

    /// Why a logged entry cannot take the new amount, for the line under it; nil while the field is empty or the
    /// amount can be saved.
    public static func rescaleProblem(_ logged: Nutrients, from quantity: Double, to newQuantity: Double?) -> Problem? {
        guard let newQuantity else { return nil }
        guard FoodLog.storedQuantity(newQuantity) > 0 else { return .tooLittle }
        return rescaled(logged, from: quantity, to: newQuantity) == nil ? .tooMuch : nil
    }

    /// Why an amount cannot be logged, for the line under it: Save alone being off looks broken.
    public enum Problem: String, Sendable, Equatable, Codable {
        /// Less than 0,1, what one entry keeps at the least.
        case tooLittle
        /// More than one entry holds: the amount, or its kcal or macros.
        case tooMuch
    }

    /// Nil while the amount is empty or can be logged, and when the kcal is the problem: missing, or typed from the
    /// package beyond what 100 g can hold (its own field is the one to fix, not the amount).
    public static func problem(per100: NutrientsPer100, quantity: Double?, unit: QuantityUnit, servingSize: Double?) -> Problem? {
        guard let quantity else { return nil }
        guard FoodLog.storedQuantity(quantity) > 0 else { return .tooLittle }
        guard let kcal = per100.kcal, Limits.kcalPer100.contains(kcal),
              preview(per100: per100, quantity: quantity, unit: unit, servingSize: servingSize) == nil,
              FoodMath.nutrients(per100: per100, quantity: quantity, unit: unit, servingSize: servingSize) != nil
        else { return nil }
        return .tooMuch
    }

    /// A product without kcal can be logged once the kcal on the package is within what the database accepts.
    public static func canSave(preview: Nutrients?, needsKcal: Bool, kcalOnPackage: Double?) -> Bool {
        guard preview != nil else { return false }
        if needsKcal {
            return kcalOnPackage.map { Limits.kcalPer100.contains($0) } ?? false
        }
        return true
    }
}

/// A product the user types in from the package (AddProductView), checked against the `check` rules on `products`.
public struct OwnProductDraft: Sendable, Equatable {
    public var name: String
    public var brand: String
    /// Empty for no barcode; a typed code must be a valid one.
    public var gtin: String
    public var isMillilitre: Bool
    public var kcal: Double?
    public var protein: Double?
    public var carbs: Double?
    public var fat: Double?
    public var servingSize: Double?

    public init(
        name: String = "", brand: String = "", gtin: String = "", isMillilitre: Bool = false, kcal: Double? = nil,
        protein: Double? = nil, carbs: Double? = nil, fat: Double? = nil, servingSize: Double? = nil
    ) {
        self.name = name
        self.brand = brand
        self.gtin = gtin
        self.isMillilitre = isMillilitre
        self.kcal = kcal
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
        self.servingSize = servingSize
    }

    /// What is stored, rounded as the database keeps it; nil while the product cannot be saved.
    public func validated() -> OwnProductFields? {
        let trimmedName = name.trimmingWhitespace()
        guard !trimmedName.isEmpty, trimmedName.count <= FoodLog.nameLimit, let kcal, Limits.kcalPer100.contains(kcal) else { return nil }
        let code = gtin.trimmingSpaces()
        let storedGtin: String?
        if code.isEmpty {
            storedGtin = nil
        } else if let normalized = Barcode.normalized(code) {
            storedGtin = normalized
        } else {
            return nil
        }
        guard [protein, carbs, fat].compactMap({ $0 }).allSatisfy({ (0...100).contains($0) }) else { return nil }
        func hundredths(_ value: Double) -> Double { (value * 100).rounded() / 100 }
        // `numeric(7,2) check (serving_size > 0)`: checked as it is stored, so 0,004 does not become 0.
        if let servingSize, !(hundredths(servingSize) > 0 && hundredths(servingSize) <= 99_999.99) { return nil }
        let brandText = brand.trimmingWhitespace()
        return OwnProductFields(
            name: trimmedName,
            brand: brandText.isEmpty ? nil : brandText,
            gtin: storedGtin,
            quantityUnit: isMillilitre ? "ml" : "g",
            servingSize: servingSize.map(hundredths),
            kcal100: (kcal * 10).rounded() / 10,
            protein100: protein.map(hundredths),
            carbs100: carbs.map(hundredths),
            fat100: fat.map(hundredths),
            searchName: FoodLog.searchKey([trimmedName, brandText].filter { !$0.isEmpty }.joined(separator: " "))
        )
    }
}

/// The columns of a product the user typed in, as they go into `products`.
public struct OwnProductFields: Sendable, Equatable, Codable {
    public let name: String
    public let brand: String?
    public let gtin: String?
    public let quantityUnit: String
    public let servingSize: Double?
    public let kcal100: Double
    public let protein100: Double?
    public let carbs100: Double?
    public let fat100: Double?
    public let searchName: String
}
