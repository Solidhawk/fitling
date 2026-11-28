import Foundation
import Observation
import FitlingCore

/// A logged entry with another amount or in another meal (UNFORGET A6). What it holds scales from what it was logged
/// with, so the form works without the product, also when that product has changed or is gone.
///
/// The form keeps a copy of what it shows, not the entry itself: a sync can delete the entry while the form is open, and
/// a deleted model may not be read. Save looks the entry up again (review of Fable 5.2 on PR #76).
@Observable
@MainActor
final class EntryEditViewModel: Identifiable {
    var quantity: Double?
    var meal: MealSlot

    let name: String
    let unit: QuantityUnit
    private nonisolated let entryID: UUID
    private let loggedQuantity: Double
    private let logged: Nutrients
    private let diary: FoodDiary

    init(entry: FoodEntry, diary: FoodDiary) {
        self.diary = diary
        entryID = entry.id
        name = entry.name
        unit = QuantityUnit(rawValue: entry.quantityUnit) ?? .gram
        loggedQuantity = entry.quantity
        logged = Nutrients(kcal: entry.kcal, proteinG: entry.proteinG, carbsG: entry.carbsG, fatG: entry.fatG)
        quantity = entry.quantity
        meal = MealSlot(rawValue: entry.meal) ?? .snack
    }

    /// The sheet is shown for one entry: its id, readable from anywhere (a constant of the entry, never changed).
    nonisolated var id: UUID {
        entryID
    }

    /// What the entry holds at the typed amount, or nil while it is missing or cannot be stored.
    var preview: Nutrients? {
        Portion.rescaled(logged, from: loggedQuantity, to: quantity)
    }

    /// Why the amount cannot be saved, shown under it.
    var problem: Portion.Problem? {
        Portion.rescaleProblem(logged, from: loggedQuantity, to: quantity)
    }

    var canSave: Bool {
        preview != nil
    }

    /// False, with nothing changed, while the amount cannot be saved or when the entry is gone.
    @discardableResult
    func save() -> Bool {
        guard let quantity, canSave, let entry = diary.entry(entryID) else { return false }
        return diary.update(entry, quantity: quantity, meal: meal)
    }
}
