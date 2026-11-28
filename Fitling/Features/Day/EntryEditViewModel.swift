import Foundation
import Observation
import FitlingCore

/// A logged entry with another amount or in another meal (UNFORGET A6). What it holds scales from what it was logged
/// with, so the form works without the product, also when that product has changed or is gone.
@Observable
@MainActor
final class EntryEditViewModel {
    var quantity: Double?
    var meal: MealSlot

    let entry: FoodEntry
    private let diary: FoodDiary

    init(entry: FoodEntry, diary: FoodDiary) {
        self.entry = entry
        self.diary = diary
        quantity = entry.quantity
        meal = MealSlot(rawValue: entry.meal) ?? .snack
    }

    var unit: QuantityUnit {
        QuantityUnit(rawValue: entry.quantityUnit) ?? .gram
    }

    private var logged: Nutrients {
        Nutrients(kcal: entry.kcal, proteinG: entry.proteinG, carbsG: entry.carbsG, fatG: entry.fatG)
    }

    /// What the entry holds at the typed amount, or nil while it is missing or cannot be stored.
    var preview: Nutrients? {
        Portion.rescaled(logged, from: entry.quantity, to: quantity)
    }

    /// Why the amount cannot be saved, shown under it.
    var problem: Portion.Problem? {
        Portion.rescaleProblem(logged, from: entry.quantity, to: quantity)
    }

    var canSave: Bool {
        preview != nil
    }

    /// False, with nothing changed, while the amount cannot be saved.
    @discardableResult
    func save() -> Bool {
        guard let quantity, canSave else { return false }
        return diary.update(entry, quantity: quantity, meal: meal)
    }
}
