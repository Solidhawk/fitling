import Foundation
import Testing
@testable import FitlingCore

/// The week menu as the app and the web share it (web phase 5); MenuTests in the app check the same through MenuStore.
@Suite struct MenuBookTests {
    let user = UUID()
    let today = Day(isoString: "2026-11-18")!
    let targets = NutritionTargets(kcal: 2200, proteinG: 120, carbsG: 250, fatG: 70)

    /// Three recipes per meal, so the planner can fill every day.
    var recipes: [MenuRecipe] {
        ["breakfast", "lunch", "dinner"].flatMap { slot in
            (1...3).map { number in
                MenuRecipe(
                    id: UUID(), ownerID: nil, title: LocalizedText(["nl": "\(slot) \(number)"]), servings: 2, cookMinutes: 20,
                    kcalPerServing: slot == "dinner" ? 800 : 600, proteinGPerServing: 35, carbsGPerServing: 70, fatGPerServing: 20, mealSlots: [slot]
                )
            }
        }
    }

    func book(_ recipes: [MenuRecipe], _ entries: [MenuEntry], settings: MenuSettings = MenuSettings()) -> MenuBook {
        MenuBook(userID: user, recipes: recipes, entries: entries, settings: settings, excludedProductIDs: [], today: today, languages: ["nl"])
    }

    func entry(_ days: Int, _ meal: String, _ recipe: MenuRecipe, pinned: Bool = false, logged: Bool = false) -> MenuEntry {
        MenuEntry(id: UUID(), plannedOn: today.adding(days), meal: meal, recipeID: recipe.id, servings: 1, isPinned: pinned, loggedEntryID: logged ? UUID() : nil)
    }

    @Test func pinnedAndLoggedMealsStay() {
        let all = recipes
        let pinned = entry(0, "dinner", all[6], pinned: true)
        let logged = entry(1, "lunch", all[3], logged: true)
        let plain = entry(0, "breakfast", all[0])
        let change = book(all, [pinned, logged, plain]).generate(days: 7, seed: 1, targets: targets)
        #expect(change.removed == [plain.id])
        #expect(!change.added.contains { $0.day == pinned.plannedOn && $0.slot == .dinner })
        #expect(!change.added.contains { $0.day == logged.plannedOn && $0.slot == .lunch })
        // One meal per slot per day, less the two that stayed.
        #expect(change.added.count == 7 * 3 - 2)
        #expect(change.added.allSatisfy { !$0.isPinned })
    }

    @Test func renewingADayLeavesTheOthers() {
        let all = recipes
        let todays = [entry(0, "breakfast", all[0]), entry(0, "dinner", all[6])]
        let tomorrows = entry(1, "lunch", all[3])
        let change = book(all, todays + [tomorrows]).renew(today, seed: 9, targets: targets)
        #expect(Set(change.removed) == Set(todays.map(\.id)))
        #expect(change.added.allSatisfy { $0.day == today })
        #expect(change.added.count == 3)
    }

    /// A renewed day counts the rest of the week: a dinner already planned on two days does not come back, also when it
    /// fits best (review of the week menu by Fable 5.2, 2026-11-28).
    @Test func aRenewedDayCountsTheRestOfTheWeek() {
        func dinner(_ protein: Double) -> MenuRecipe {
            MenuRecipe(
                id: UUID(), ownerID: nil, title: LocalizedText(["nl": "Diner \(protein)"]), servings: 2, cookMinutes: 20,
                kcalPerServing: 800, proteinGPerServing: protein, carbsGPerServing: 70, fatGPerServing: 20, mealSlots: ["dinner"]
            )
        }
        let best = dinner(60)
        let other = dinner(30)
        let all = recipes.filter { !$0.mealSlots.contains("dinner") } + [best, other, dinner(31)]
        let week = [entry(1, "dinner", best), entry(2, "dinner", other), entry(3, "dinner", best)]
        let change = book(all, week).renew(today.adding(2), seed: 4, targets: targets)
        let dinners = change.added.filter { $0.slot == .dinner }
        #expect(dinners.count == 1)
        #expect(dinners.first?.recipeID != best.id)
    }

    /// Nor the dinner of the day after: a renewed day sits between two planned ones (review of Fable 5.2 on PR #81).
    @Test func aRenewedDayLeavesTomorrowsDinnerToTomorrow() {
        func dinner(_ protein: Double) -> MenuRecipe {
            MenuRecipe(
                id: UUID(), ownerID: nil, title: LocalizedText(["nl": "Diner \(protein)"]), servings: 2, cookMinutes: 20,
                kcalPerServing: 800, proteinGPerServing: protein, carbsGPerServing: 70, fatGPerServing: 20, mealSlots: ["dinner"]
            )
        }
        let best = dinner(60)
        let other = dinner(30)
        let all = recipes.filter { !$0.mealSlots.contains("dinner") } + [best, other, dinner(31)]
        let week = [entry(2, "dinner", other), entry(3, "dinner", best)]
        for seed in 1...10 {
            let change = book(all, week).renew(today.adding(2), seed: UInt64(seed), targets: targets)
            let dinners = change.added.filter { $0.slot == .dinner }
            #expect(dinners.count == 1)
            #expect(dinners.first?.recipeID != best.id, "seed \(seed)")
        }
    }

    /// Planned servings as people say them: 1¾, not 1,75 (review of the week menu by Fable 5.2, 2026-11-28).
    @Test func servingsComeAsAFraction() {
        #expect(MenuBook.servingsText(0.25) == "¼")
        #expect(MenuBook.servingsText(0.5) == "½")
        #expect(MenuBook.servingsText(0.75) == "¾")
        #expect(MenuBook.servingsText(1) == "1")
        #expect(MenuBook.servingsText(1.25) == "1¼")
        #expect(MenuBook.servingsText(1.5) == "1½")
        #expect(MenuBook.servingsText(1.75) == "1¾")
        #expect(MenuBook.servingsText(2) == "2")
        // Not a quarter, or nothing at all: the screen shows the number.
        #expect(MenuBook.servingsText(1.3) == nil)
        #expect(MenuBook.servingsText(0) == nil)
        #expect(MenuBook.servingsText(.nan) == nil)
        #expect(MenuBook.servingsText(-0.5) == nil)
        #expect(MenuBook.servingsText(100) == "100")
        #expect(MenuBook.servingsText(100.25) == nil)
    }

    /// A new menu remembers the two weeks before: yesterday's dinner is not today's (review of the week menu by Fable
    /// 5.2, 2026-11-28).
    @Test func aNewMenuRemembersYesterday() {
        let all = recipes
        let yesterday = entry(-1, "dinner", all[6])
        for seed in 1...20 {
            let change = book(all, [yesterday]).generate(days: 7, seed: UInt64(seed), targets: targets)
            let todays = change.added.first { $0.day == today && $0.slot == .dinner }
            #expect(todays != nil && todays?.recipeID != all[6].id, "seed \(seed)")
            #expect(!change.removed.contains(yesterday.id))
        }
        let tooLongAgo = entry(-15, "lunch", all[3])
        #expect(book(all, [tooLongAgo, yesterday, entry(0, "lunch", all[4])]).recentMeals().map(\.recipeID) == [all[6].id])
    }

    /// Renewing today remembers yesterday too (review of Fable 5.2 on PR #83).
    @Test func aRenewedTodayRemembersYesterday() {
        let all = recipes
        let yesterday = entry(-1, "dinner", all[6])
        for seed in 1...20 {
            let change = book(all, [yesterday, entry(0, "dinner", all[7])]).renew(today, seed: UInt64(seed), targets: targets)
            let dinner = change.added.first { $0.slot == .dinner }
            #expect(dinner != nil && dinner?.recipeID != all[6].id, "seed \(seed)")
        }
    }

    /// A menu for fewer days counts the pinned and logged meals that stay after those days, as a renewed day counts the
    /// rest of the week: a dinner on two of them does not come a third time, also when it fits best (review of Fable 5.2
    /// on PR #83).
    @Test func aShorterMenuCountsTheMealsThatStay() {
        func dinner(_ protein: Double) -> MenuRecipe {
            MenuRecipe(
                id: UUID(), ownerID: nil, title: LocalizedText(["nl": "Diner \(protein)"]), servings: 2, cookMinutes: 20,
                kcalPerServing: 800, proteinGPerServing: protein, carbsGPerServing: 70, fatGPerServing: 20, mealSlots: ["dinner"]
            )
        }
        let best = dinner(60)
        let all = recipes.filter { !$0.mealSlots.contains("dinner") } + [best, dinner(5), dinner(6)]
        let staying = [entry(4, "dinner", best, pinned: true), entry(5, "dinner", best, logged: true)]
        let change = book(all, staying).generate(days: 3, seed: 1, targets: targets)
        #expect(change.removed.isEmpty)
        #expect(change.added.filter { $0.slot == .dinner }.count == 3)
        #expect(!change.added.contains { $0.recipeID == best.id })
    }

    /// A meal that stays counts once: a dinner pinned on one day after a menu of three days still comes once in it
    /// (review of Fable 5.2 on PR #87).
    @Test func aMealThatStaysCountsOnce() {
        func dinner(_ protein: Double) -> MenuRecipe {
            MenuRecipe(
                id: UUID(), ownerID: nil, title: LocalizedText(["nl": "Diner \(protein)"]), servings: 2, cookMinutes: 20,
                kcalPerServing: 800, proteinGPerServing: protein, carbsGPerServing: 70, fatGPerServing: 20, mealSlots: ["dinner"]
            )
        }
        let best = dinner(60)
        let all = recipes.filter { !$0.mealSlots.contains("dinner") } + [best, dinner(5), dinner(6)]
        let change = book(all, [entry(4, "dinner", best, pinned: true)]).generate(days: 3, seed: 1, targets: targets)
        #expect(change.added.filter { $0.recipeID == best.id }.count == 1)
    }

    @Test func aMenuCoversTheChosenDaysOnly() {
        let change = book(recipes, []).generate(days: 5, seed: 1, targets: targets)
        #expect(Set(change.added.map(\.day)) == Set((0..<5).map { today.adding($0) }))
        // Never more than a week, never less than a day.
        #expect(Set(book(recipes, []).generate(days: 12, seed: 1, targets: targets).added.map(\.day)).count == 7)
        #expect(Set(book(recipes, []).generate(days: 0, seed: 1, targets: targets).added.map(\.day)) == [today])
    }

    @Test func entriesComeByDayAndMeal() {
        let all = recipes
        let shown = [entry(1, "breakfast", all[0]), entry(0, "dinner", all[6]), entry(0, "breakfast", all[1])]
        let hidden = [entry(-1, "lunch", all[3]), entry(7, "lunch", all[4])]
        let entries = book(all, hidden + shown).entries()
        #expect(entries.map(\.id) == [shown[2].id, shown[1].id, shown[0].id])
    }

    @Test func aLoggedMealHasTheRecipesValuesForItsServings() throws {
        let recipe = MenuRecipe(
            id: UUID(), ownerID: nil, title: LocalizedText(["nl": "Pasta pesto", "en": "Pesto pasta"]), servings: 2, cookMinutes: 20,
            kcalPerServing: 512.34, proteinGPerServing: 20.04, carbsGPerServing: 70, fatGPerServing: 18.33, mealSlots: ["dinner"]
        )
        var planned = entry(0, "dinner", recipe)
        planned.servings = 1.5
        let meal = try #require(book([recipe], [planned]).loggedMeal(planned.id))
        #expect(meal.name == "Pasta pesto" && meal.slot == .dinner && meal.day == today && meal.servings == 1.5)
        #expect(meal.kcal == 768.5 && meal.proteinG == 30.1 && meal.carbsG == 105 && meal.fatG == 27.5)
        planned.loggedEntryID = UUID()
        #expect(book([recipe], [planned]).loggedMeal(planned.id) == nil)
    }

    @Test func anIngredientKeepsWhatTheDatabaseStores() {
        #expect(MenuBook.storedIngredientQuantity(250) == 250)
        #expect(MenuBook.storedIngredientQuantity(0.006) == 0.01)
        #expect(MenuBook.storedIngredientQuantity(0.004) == nil)
        #expect(MenuBook.storedIngredientQuantity(999_999.99) == 999_999.99)
        #expect(MenuBook.storedIngredientQuantity(1_000_000) == nil)
        #expect(MenuBook.storedIngredientQuantity(-1) == nil)
        #expect(MenuBook.storedIngredientQuantity(.nan) == nil)
    }

    /// `food_entries.name` holds 200 characters: a longer title of the user's own is cut, so the entry can be kept.
    @Test func aLoggedMealKeepsAtMost200CharactersOfItsTitle() throws {
        let title = String(repeating: "Soep ", count: 60)
        let recipe = MenuRecipe(
            id: UUID(), ownerID: user, title: LocalizedText(["nl": title]), servings: 1, cookMinutes: 10, kcalPerServing: 300,
            proteinGPerServing: 10, carbsGPerServing: 30, fatGPerServing: 10, mealSlots: ["lunch"]
        )
        let planned = entry(0, "lunch", recipe)
        #expect(try #require(book([recipe], [planned]).loggedMeal(planned.id)).name == String(title.prefix(200)))
    }

    /// A recipe removed on another device after it was planned: the meal keeps its name and values and can be logged,
    /// but the recipe is no longer offered or planned (MenuStore.recipe finds removed recipes too).
    @Test func aMealWhoseRecipeWasRemovedKeepsItAndCanBeLogged() throws {
        let all = recipes
        let removed = MenuRecipe(
            id: UUID(), ownerID: user, title: LocalizedText(["nl": "Weggehaald"]), servings: 1, cookMinutes: 10, kcalPerServing: 500,
            proteinGPerServing: 20, carbsGPerServing: 50, fatGPerServing: 20, mealSlots: ["dinner"]
        )
        let planned = entry(0, "dinner", removed)
        let book = MenuBook(
            userID: user, recipes: all, removedRecipes: [removed], entries: [planned], settings: MenuSettings(), excludedProductIDs: [],
            today: today, languages: ["nl"]
        )
        #expect(book.entries().map(\.id) == [planned.id])
        #expect(book.recipe(removed.id)?.title.text(preferring: ["nl"]) == "Weggehaald")
        #expect(try #require(book.loggedMeal(planned.id)).kcal == 500)
        #expect(!book.recipes().contains { $0.id == removed.id })
        #expect(!book.generate(days: 7, seed: 1, targets: targets).added.contains { $0.recipeID == removed.id })
        let other = entry(0, "lunch", all[3])
        let withOther = MenuBook(
            userID: user, recipes: all, removedRecipes: [removed], entries: [planned, other], settings: MenuSettings(),
            excludedProductIDs: [], today: today, languages: ["nl"]
        )
        #expect(!withOther.recipes(for: other.id).contains { $0.id == removed.id })
    }

    @Test func recipesForAMealAreThoseOfItsMeal() {
        let all = recipes
        let planned = entry(0, "dinner", all[6])
        let fitting = book(all, [planned]).recipes(for: planned.id)
        #expect(Set(fitting.map(\.id)) == Set([all[7].id, all[8].id]))
    }

    @Test func anOwnRecipeNeedsTitleMealsAndMacros() {
        #expect(MenuBook.ownRecipeIsComplete(title: "Pasta pesto", servings: 2, cookMinutes: 20, kcal: 550, protein: 18, carbs: 70, fat: 20, mealSlots: ["dinner"]))
        #expect(!MenuBook.ownRecipeIsComplete(title: "Pasta pesto", servings: 2, cookMinutes: 20, kcal: 550, protein: 18, carbs: 70, fat: nil, mealSlots: ["dinner"]))
        #expect(!MenuBook.ownRecipeIsComplete(title: "  ", servings: 2, cookMinutes: 20, kcal: 550, protein: 18, carbs: 70, fat: 20, mealSlots: ["dinner"]))
        #expect(!MenuBook.ownRecipeIsComplete(title: "Pasta pesto", servings: 2, cookMinutes: 20, kcal: 550, protein: 18, carbs: 70, fat: 20, mealSlots: []))
        #expect(!MenuBook.ownRecipeIsComplete(title: "Pasta pesto", servings: 21, cookMinutes: 20, kcal: 550, protein: 18, carbs: 70, fat: 20, mealSlots: ["dinner"]))
    }

    @Test func recipesComeByTitle() {
        let titles = ["Zuurdesem toast", "appeltaart", "Éénpansgerecht"]
        let rows = titles.map {
            MenuRecipe(id: UUID(), ownerID: nil, title: LocalizedText(["nl": $0]), servings: 1, cookMinutes: 5, kcalPerServing: 300, proteinGPerServing: 10, carbsGPerServing: 30, fatGPerServing: 10, mealSlots: ["lunch"])
        }
        let other = MenuRecipe(id: UUID(), ownerID: UUID(), title: LocalizedText(["nl": "Van iemand anders"]), servings: 1, cookMinutes: 5, kcalPerServing: 300, proteinGPerServing: 10, carbsGPerServing: 30, fatGPerServing: 10, mealSlots: ["lunch"])
        #expect(book(rows + [other], []).recipes().map { $0.title.text(preferring: ["nl"]) } == ["appeltaart", "Éénpansgerecht", "Zuurdesem toast"])
    }
}
