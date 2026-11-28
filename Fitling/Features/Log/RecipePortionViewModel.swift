import Foundation
import Observation
import FitlingCore

/// How many servings of a recipe to log straight from the log sheet, not only from the week menu (UNFORGET A7). What
/// it adds is the recipe's values per serving times the servings, within what one row of `food_entries` holds.
@Observable
@MainActor
final class RecipePortionViewModel {
    var servings: Double? = 1

    let title: String
    private let recipeID: UUID
    private let perServing: Nutrients
    private let diary: FoodDiary
    private let meal: MealSlot
    private let day: Day

    init(recipe: Recipe, diary: FoodDiary, meal: MealSlot, day: Day, languages: [String] = Locale.preferredLanguages) {
        recipeID = recipe.id
        title = FoodLog.storedName(recipe.title.text(preferring: languages))
        perServing = Nutrients(
            kcal: recipe.kcalPerServing, proteinG: recipe.proteinGPerServing, carbsG: recipe.carbsGPerServing, fatG: recipe.fatGPerServing
        )
        self.diary = diary
        self.meal = meal
        self.day = day
    }

    /// What these servings add to the day, or nil while the amount is missing or cannot be stored.
    var preview: Nutrients? {
        Portion.rescaled(perServing, from: 1, to: servings)
    }

    /// Why the servings cannot be logged, shown under them.
    var problem: Portion.Problem? {
        Portion.rescaleProblem(perServing, from: 1, to: servings)
    }

    var canSave: Bool {
        preview != nil
    }

    /// Nil, with nothing logged, while the servings cannot be stored.
    @discardableResult
    func save() -> FoodEntry? {
        guard let servings, let nutrients = preview else { return nil }
        return diary.logRecipe(recipeID, name: title, servings: servings, nutrients: nutrients, meal: meal, on: day)
    }
}
