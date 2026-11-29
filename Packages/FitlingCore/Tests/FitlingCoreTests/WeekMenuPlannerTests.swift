import Foundation
import Testing
@testable import FitlingCore

@Suite struct WeekMenuPlannerTests {
    static let fishIngredient = UUID(uuidString: "00000000-0000-0000-0000-00000000F001")!

    static func id(_ number: Int) -> UUID {
        UUID(uuidString: String(format: "00000000-0000-0000-0000-%012d", number))!
    }

    static func recipe(
        _ number: Int, _ slot: MealSlot, kcal: Double, protein: Double, minutes: Int, cents: Int,
        tags: Set<String> = [], ingredients: Set<UUID> = []
    ) -> PlannerRecipe {
        PlannerRecipe(
            id: id(number), kcalPerServing: kcal, proteinPerServing: protein, cookMinutes: minutes, costCentsPerServing: cents,
            slots: [slot], tags: tags, ingredientIDs: ingredients, keepsWell: slot == .dinner
        )
    }

    static let breakfasts = [
        recipe(101, .breakfast, kcal: 450, protein: 30, minutes: 5, cents: 100),
        recipe(102, .breakfast, kcal: 500, protein: 33, minutes: 10, cents: 110),
        recipe(103, .breakfast, kcal: 420, protein: 28, minutes: 5, cents: 120),
        recipe(104, .breakfast, kcal: 520, protein: 35, minutes: 10, cents: 130),
        recipe(105, .breakfast, kcal: 480, protein: 32, minutes: 5, cents: 150),
    ]
    static let lunches = [
        recipe(201, .lunch, kcal: 600, protein: 40, minutes: 10, cents: 200),
        recipe(202, .lunch, kcal: 650, protein: 42, minutes: 15, cents: 210, tags: ["fish"]),
        recipe(203, .lunch, kcal: 580, protein: 38, minutes: 10, cents: 220),
        recipe(204, .lunch, kcal: 700, protein: 46, minutes: 25, cents: 240),
        recipe(205, .lunch, kcal: 620, protein: 41, minutes: 20, cents: 280),
        recipe(206, .lunch, kcal: 640, protein: 42, minutes: 15, cents: 300),
    ]
    static let dinners = [
        recipe(301, .dinner, kcal: 750, protein: 50, minutes: 20, cents: 300, ingredients: [fishIngredient]),
        recipe(302, .dinner, kcal: 800, protein: 53, minutes: 25, cents: 320),
        recipe(303, .dinner, kcal: 700, protein: 48, minutes: 30, cents: 340, tags: ["fish"]),
        recipe(304, .dinner, kcal: 850, protein: 56, minutes: 30, cents: 360),
        recipe(305, .dinner, kcal: 720, protein: 47, minutes: 45, cents: 420),
        recipe(306, .dinner, kcal: 780, protein: 51, minutes: 60, cents: 480),
        recipe(307, .dinner, kcal: 760, protein: 50, minutes: 25, cents: 500),
    ]
    static let snacks = [
        recipe(401, .snack, kcal: 200, protein: 15, minutes: 0, cents: 60),
        recipe(402, .snack, kcal: 180, protein: 12, minutes: 0, cents: 50),
        recipe(403, .snack, kcal: 250, protein: 18, minutes: 5, cents: 80),
        recipe(404, .snack, kcal: 220, protein: 14, minutes: 0, cents: 70),
    ]
    static let pool = breakfasts + lunches + dinners
    static let byID = Dictionary(uniqueKeysWithValues: (pool + snacks).map { ($0.id, $0) })

    let week = (0..<7).map { day(2026, 11, 16).adding($0) }

    func request(
        slots: [MealSlot] = [.breakfast, .lunch, .dinner], excludedIngredients: Set<UUID> = [], excludedTags: Set<String> = [],
        maxCookMinutes: Int? = nil, budgetCents: Int? = nil, mealPrep: Bool = false, pinned: [PlannedMeal] = [], seed: UInt64 = 1
    ) -> MenuRequest {
        MenuRequest(
            days: week, kcalTarget: 2200, proteinTargetG: 130, slots: slots,
            excludedIngredientIDs: excludedIngredients, excludedTags: excludedTags, maxCookMinutes: maxCookMinutes,
            budgetCents: budgetCents, mealPrep: mealPrep, pinned: pinned, seed: seed
        )
    }

    func kcal(_ plan: MenuPlan, on day: Day) -> Double {
        plan.meals.filter { $0.day == day }.reduce(0) { $0 + $1.servings * (Self.byID[$1.recipeID]?.kcalPerServing ?? 0) }
    }

    func protein(_ plan: MenuPlan, on day: Day) -> Double {
        plan.meals.filter { $0.day == day }.reduce(0) { $0 + $1.servings * (Self.byID[$1.recipeID]?.proteinPerServing ?? 0) }
    }

    func cost(_ plan: MenuPlan) -> Double {
        plan.meals.reduce(0) { $0 + $1.servings * Double(Self.byID[$1.recipeID]?.costCentsPerServing ?? 0) }
    }

    func dinners(_ plan: MenuPlan) -> [PlannedMeal] {
        plan.meals.filter { $0.slot == .dinner }.sorted { $0.day < $1.day }
    }

    @Test func plansEveryMealOfTheWeek() {
        let plan = WeekMenuPlanner.plan(request(), recipes: Self.pool)
        #expect(plan.meals.count == 21)
        #expect(plan.issues.isEmpty)
        for day in week {
            #expect(Set(plan.meals.filter { $0.day == day }.map(\.slot)) == [.breakfast, .lunch, .dinner])
        }
    }

    @Test func everyDayLandsWithinFivePercentOfTheKcalTarget() {
        let plan = WeekMenuPlanner.plan(request(), recipes: Self.pool)
        for day in week {
            #expect((2090.0...2310.0).contains(kcal(plan, on: day)))
        }
    }

    @Test func everyDayReachesTheProteinTarget() {
        let plan = WeekMenuPlanner.plan(request(), recipes: Self.pool)
        for day in week {
            #expect(protein(plan, on: day) >= 130)
        }
    }

    @Test func servingsStayInQuarterStepsBetweenHalfAndDouble() {
        let plan = WeekMenuPlanner.plan(request(), recipes: Self.pool)
        for meal in plan.meals {
            #expect(WeekMenuPlanner.servingRange.contains(meal.servings))
            #expect((meal.servings / WeekMenuPlanner.servingStep).rounded() == meal.servings / WeekMenuPlanner.servingStep)
        }
    }

    @Test func excludedIngredientsAndTagsNeverAppear() {
        let plan = WeekMenuPlanner.plan(request(excludedIngredients: [Self.fishIngredient], excludedTags: ["fish"]), recipes: Self.pool)
        let used = Set(plan.meals.map(\.recipeID))
        #expect(used.isDisjoint(with: [Self.id(202), Self.id(301), Self.id(303)]))
        #expect(plan.meals.count == 21)
    }

    @Test func respectsTheLongestCookingTime() {
        let plan = WeekMenuPlanner.plan(request(maxCookMinutes: 30), recipes: Self.pool)
        #expect(plan.meals.count == 21)
        for meal in plan.meals {
            #expect((Self.byID[meal.recipeID]?.cookMinutes ?? 0) <= 30)
        }
    }

    @Test func usesNoRecipeOnMoreThanTwoDays() {
        let plan = WeekMenuPlanner.plan(request(), recipes: Self.pool)
        let uses = Dictionary(grouping: plan.meals, by: \.recipeID).mapValues(\.count)
        #expect(uses.values.allSatisfy { $0 <= WeekMenuPlanner.maxUsesPerRecipe })
    }

    @Test func mealPrepCooksDinnerOnceForTwoDays() {
        let plan = WeekMenuPlanner.plan(request(mealPrep: true), recipes: Self.pool)
        let evening = dinners(plan)
        #expect(evening.count == 7)
        for cooked in stride(from: 0, to: 6, by: 2) {
            #expect(evening[cooked].isLeftover == false)
            #expect(evening[cooked + 1].isLeftover)
            #expect(evening[cooked + 1].recipeID == evening[cooked].recipeID)
        }
        #expect(evening[6].isLeftover == false)
        #expect(Set(evening.map(\.recipeID)).count == 4)
    }

    @Test func withoutMealPrepNoDinnerIsALeftover() {
        let plan = WeekMenuPlanner.plan(request(), recipes: Self.pool)
        #expect(plan.meals.allSatisfy { $0.isLeftover == false })
    }

    @Test func keepsPinnedMealsExactlyAsTheyAre() {
        let pinned = PlannedMeal(day: week[2], slot: .dinner, recipeID: Self.id(306), servings: 1.5, isPinned: true)
        let plan = WeekMenuPlanner.plan(request(pinned: [pinned]), recipes: Self.pool)
        #expect(plan.meals.filter { $0.day == week[2] && $0.slot == .dinner } == [pinned])
        #expect(plan.meals.count == 21)
    }

    @Test func staysWithinTheBudgetWhenCheaperRecipesExist() {
        let free = WeekMenuPlanner.plan(request(), recipes: Self.pool)
        let budget = 6000
        let plan = WeekMenuPlanner.plan(request(budgetCents: budget), recipes: Self.pool)
        #expect(cost(plan) <= Double(budget))
        #expect(plan.issues.isEmpty)
        #expect(cost(plan) <= cost(free))
        for day in week {
            #expect((2090.0...2310.0).contains(kcal(plan, on: day)))
        }
    }

    @Test func reportsBeingOverBudgetWhenNoMenuFits() {
        let plan = WeekMenuPlanner.plan(request(budgetCents: 1000), recipes: Self.pool)
        let overBudget = plan.issues.contains { issue in
            if case let .overBudget(byCents) = issue { return byCents > 0 }
            return false
        }
        #expect(overBudget)
        #expect(plan.meals.count == 21)
    }

    static func isOverBudget(_ issue: MenuIssue) -> Bool {
        if case .overBudget = issue { return true }
        return false
    }

    /// A swap that saves money keeps the variety: it does not put the cheap dinner of the day before on the next day,
    /// nor bring back yesterday's from before the plan (review of Fable 5.2 on PR #83). Then the menu stays over budget
    /// and says so.
    @Test func aCheaperSwapKeepsTheVariety() {
        let dinners = [(501, 100), (502, 300), (503, 600)].map { Self.recipe($0.0, .dinner, kcal: 430, protein: 65, minutes: 20, cents: $0.1) }
        var twoDays = request(slots: [.dinner], budgetCents: 700)
        twoDays.days = Array(week.prefix(2))
        let plan = WeekMenuPlanner.plan(twoDays, recipes: dinners)
        #expect(plan.meals.map(\.recipeID) == [Self.id(501), Self.id(502)])
        #expect(plan.issues.contains(where: Self.isOverBudget))

        var oneDay = request(slots: [.dinner], budgetCents: 400)
        oneDay.days = [week[0]]
        oneDay.recentMeals = [PlannedMeal(day: week[0].adding(-1), slot: .dinner, recipeID: Self.id(501), servings: 2)]
        let today = WeekMenuPlanner.plan(oneDay, recipes: dinners)
        #expect(today.meals.map(\.recipeID) == [Self.id(502)])
        #expect(today.issues.contains(where: Self.isOverBudget))
    }

    /// With meal prep a cooked dinner and its leftover change together, and the swap does not put them right after the
    /// same dinner of yesterday, from before the plan (review of Fable 5.2 on PR #87).
    @Test func aCheaperSwapKeepsALeftoverAwayFromYesterday() {
        let dinners = [(501, 100), (502, 300), (503, 600)].map { Self.recipe($0.0, .dinner, kcal: 430, protein: 65, minutes: 20, cents: $0.1) }
        var asked = request(slots: [.dinner], budgetCents: 1000, mealPrep: true)
        asked.days = Array(week.prefix(2))
        asked.recentMeals = [PlannedMeal(day: week[0].adding(-1), slot: .dinner, recipeID: Self.id(501), servings: 2)]
        let plan = WeekMenuPlanner.plan(asked, recipes: dinners)
        #expect(plan.meals.map(\.recipeID) == [Self.id(502), Self.id(502)])
        #expect(plan.meals.map(\.isLeftover) == [false, true])
        #expect(plan.issues.contains(where: Self.isOverBudget))
    }

    /// A menu of only some meals plans their part of the day: the rest the user eats outside the menu. A snack not
    /// planned is not eaten, so its share goes to the meals.
    @Test func theShareOfTheDayIsThatOfThePlannedMeals() {
        let mainMeals = 0.25 + 0.30 + 0.35
        #expect(WeekMenuPlanner.dayShare(of: [.breakfast, .lunch, .dinner]) == 1)
        #expect(WeekMenuPlanner.dayShare(of: Set(MealSlot.allCases)) == 1)
        #expect(abs(WeekMenuPlanner.dayShare(of: [.dinner]) - 0.35 / mainMeals) < 1e-9)
        #expect(abs(WeekMenuPlanner.dayShare(of: [.lunch, .dinner]) - 0.65 / mainMeals) < 1e-9)
        #expect(abs(WeekMenuPlanner.dayShare(of: [.dinner, .snack]) - 0.45) < 1e-9)
        #expect(abs(WeekMenuPlanner.dayShare(of: [.snack]) - 0.10) < 1e-9)
        #expect(WeekMenuPlanner.dayShare(of: []) == 0)
    }

    /// Only dinner on the menu: each dinner is aimed at its share of the day, not at the whole day. Before, every dinner
    /// came at the most servings and each day said it missed its target and its protein (the user's menu, 2026-11-29).
    @Test func aMenuOfDinnersOnlyPlansTheShareOfTheDay() {
        let dinners = (601...604).map { Self.recipe($0, .dinner, kcal: 600, protein: 40, minutes: 20, cents: 300) }
        var asked = request(slots: [.dinner])
        asked.kcalTarget = 2700
        asked.proteinTargetG = 150
        let plan = WeekMenuPlanner.plan(asked, recipes: dinners)
        let share = WeekMenuPlanner.dayShare(of: [.dinner])
        #expect(plan.meals.count == 7)
        #expect(plan.issues.isEmpty)
        for day in week {
            let kcal = plan.meals.filter { $0.day == day }.reduce(0) { $0 + $1.servings * 600 }
            #expect(abs(kcal - 2700 * share) <= 2700 * WeekMenuPlanner.kcalTolerance, "\(day.isoString): \(kcal) kcal")
            #expect(plan.meals.filter { $0.day == day }.allSatisfy { $0.servings < WeekMenuPlanner.servingRange.upperBound })
        }
    }

    /// The margin is 5 % of the whole day, also for a menu of one meal: in quarter servings one dinner often cannot land
    /// within 5 % of its own share, and 55 kcal off a dinner is no day out of its target (review of Fable 5.2 on PR #92).
    @Test func aMenuOfOneMealHasTheMarginOfTheDay() {
        let dinners = (720...721).map { Self.recipe($0, .dinner, kcal: 400, protein: 40, minutes: 20, cents: 300) }
        var asked = request(slots: [.dinner])
        asked.days = Array(week.prefix(2))
        let plan = WeekMenuPlanner.plan(asked, recipes: dinners)
        // Two servings, the most: 800 kcal against a share of 855.6.
        #expect(plan.meals.map(\.servings) == [2, 2])
        #expect(plan.issues.isEmpty)
    }

    /// With one meal on the menu nothing else on the day can make up for a recipe that stays too small at two servings:
    /// it waits while others fit. At 2800 kcal a dinner of 450 kcal came at 900 against a share of 1089, and seeds
    /// picked it on one day in seven (review of Fable 5.2 on the branch menu-eiwitwissel).
    @Test func aMenuOfOneMealPicksRecipesThatCanReachTheDay() {
        let small = (730...732).map { Self.recipe($0, .dinner, kcal: 450, protein: 60, minutes: 20, cents: 300) }
        let large = (740...743).map { Self.recipe($0, .dinner, kcal: 600, protein: 60, minutes: 20, cents: 300) }
        for seed in 1...20 {
            var asked = request(slots: [.dinner], seed: UInt64(seed))
            asked.kcalTarget = 2800
            let plan = WeekMenuPlanner.plan(asked, recipes: small + large)
            #expect(plan.meals.count == 7)
            #expect(!plan.issues.contains { if case .kcalOutOfRange = $0 { true } else { false } }, "seed \(seed)")
        }
    }

    /// More protein does not make a small meal much bigger: a snack-only menu of 200 kcal grew to 300 for its protein,
    /// within 5 % of the whole day (review of Fable 5.2 on the branch menu-eiwitwissel).
    @Test func moreProteinGrowsAMealByAtMostFifteenPercent() {
        var asked = request(slots: [.snack])
        asked.days = [week[0]]
        asked.kcalTarget = 2000
        asked.proteinTargetG = 300
        let plan = WeekMenuPlanner.plan(asked, recipes: [Self.recipe(750, .snack, kcal: 200, protein: 5, minutes: 0, cents: 60)])
        #expect(plan.meals.map(\.servings) == [1])
    }

    /// A swap for more protein chooses among the recipes that reach the target as the first choice does, so the seed,
    /// the uses and the recent meals count: not each day the recipe with the most protein, which gave A B A B C and the
    /// same menu for every seed (review of Fable 5.2 on PR #92).
    @Test func aProteinSwapKeepsTheVariety() {
        let reaching = (0..<6).map { Self.recipe(700 + $0, .dinner, kcal: 600, protein: Double(45 - $0), minutes: 20, cents: 300) }
        let short = (0..<4).map { Self.recipe(710 + $0, .dinner, kcal: 600, protein: 30, minutes: 20, cents: 300) }
        for seed in 1...20 {
            var asked = request(slots: [.dinner], seed: UInt64(seed))
            asked.days = Array(week.prefix(5))
            asked.proteinTargetG = 150
            let plan = WeekMenuPlanner.plan(asked, recipes: reaching + short)
            #expect(Set(plan.meals.map(\.recipeID)).count >= 4, "seed \(seed)")
            #expect(!plan.issues.contains { if case .proteinShort = $0 { true } else { false } }, "seed \(seed)")
        }
    }

    @Test func reportsASlotWithoutRecipesOnceAndPlansTheRest() {
        let plan = WeekMenuPlanner.plan(request(), recipes: Self.lunches + Self.dinners)
        #expect(plan.issues.filter { $0 == .noRecipes(slot: .breakfast) }.count == 1)
        #expect(plan.meals.count == 14)
    }

    @Test func reportsDaysThatCannotReachTheKcalTarget() {
        let tiny = [
            Self.recipe(901, .breakfast, kcal: 100, protein: 20, minutes: 5, cents: 100),
            Self.recipe(902, .lunch, kcal: 100, protein: 20, minutes: 5, cents: 100),
            Self.recipe(903, .dinner, kcal: 100, protein: 20, minutes: 5, cents: 100),
        ]
        let plan = WeekMenuPlanner.plan(request(), recipes: tiny)
        #expect(plan.issues.contains(.kcalOutOfRange(day: week[0], kcal: 600)))
    }

    @Test func reportsDaysThatStayShortOfProtein() {
        let lean = (Self.pool).map { recipe in
            var copy = recipe
            copy.proteinPerServing = recipe.kcalPerServing * 0.02
            return copy
        }
        let plan = WeekMenuPlanner.plan(request(), recipes: lean)
        let shortDays = plan.issues.filter { issue in
            if case .proteinShort = issue { return true }
            return false
        }
        #expect(shortDays.count == 7)
    }

    @Test func plansASnackWhenAsked() {
        let plan = WeekMenuPlanner.plan(request(slots: [.breakfast, .lunch, .dinner, .snack]), recipes: Self.pool + Self.snacks)
        #expect(plan.meals.count == 28)
        #expect(plan.issues.isEmpty)
        for day in week {
            #expect((2090.0...2310.0).contains(kcal(plan, on: day)))
        }
    }

    @Test func theSameSeedGivesTheSameMenu() {
        #expect(WeekMenuPlanner.plan(request(seed: 7), recipes: Self.pool) == WeekMenuPlanner.plan(request(seed: 7), recipes: Self.pool))
        #expect(WeekMenuPlanner.plan(request(seed: 7), recipes: Self.pool.reversed()) == WeekMenuPlanner.plan(request(seed: 7), recipes: Self.pool))
    }

    @Test func anotherSeedGivesAnotherMenu() {
        let menus = Set((1...5).map { seed in
            WeekMenuPlanner.plan(request(seed: UInt64(seed)), recipes: Self.pool).meals.map(\.recipeID)
        })
        #expect(menus.count > 1)
    }

    // Variety (review of the week menu by Fable 5.2, 2026-11-28): with few recipes the same meal kept coming back, a new
    // menu was 85-98% the old one, and meals with less protein never got a turn.

    /// One breakfast that fits clearly best: before, it came on two days in a row and then again as soon as it could.
    static let bestBreakfast = recipe(109, .breakfast, kcal: 550, protein: 60, minutes: 5, cents: 100)

    /// A recipe does not come back the day after while others fit, also the one that fits best.
    @Test func aRecipeDoesNotComeBackTheNextDay() {
        for seed in 1...10 {
            let meals = WeekMenuPlanner.plan(request(seed: UInt64(seed)), recipes: Self.pool + [Self.bestBreakfast]).meals
            for meal in meals {
                let next = meals.first { $0.day == meal.day.adding(1) && $0.slot == meal.slot }
                #expect(next?.recipeID != meal.recipeID, "seed \(seed): \(meal.slot) on \(meal.day.isoString) and the day after")
            }
        }
    }

    /// With too few recipes the least used one comes back, not the one that fits best every day.
    @Test func withTooFewRecipesTheLeastUsedComesBack() {
        let meals = WeekMenuPlanner.plan(request(slots: [.breakfast]), recipes: [Self.bestBreakfast, Self.breakfasts[0]]).meals
        let counts = Dictionary(grouping: meals, by: \.recipeID).mapValues(\.count).values.sorted()
        #expect(meals.count == 7)
        #expect(counts == [3, 4])
    }

    /// A day planned again counts the rest of the week: no recipe goes past two days.
    @Test func aRenewedDayCountsTheRestOfTheWeek() {
        let day = week[3]
        for seed in 1...6 {
            let others = WeekMenuPlanner.plan(request(seed: UInt64(seed)), recipes: Self.pool).meals.filter { $0.day != day }
            var single = request(seed: UInt64(seed) + 100)
            single.days = [day]
            single.alreadyPlanned = others
            let meals = WeekMenuPlanner.plan(single, recipes: Self.pool).meals
            let mostUses = Dictionary(grouping: others + meals, by: \.recipeID).values.map(\.count).max() ?? 0
            #expect(meals.count == 3)
            #expect(mostUses <= WeekMenuPlanner.maxUsesPerRecipe, "seed \(seed)")
        }
    }

    /// A meal with less protein than the rest still gets its turn: the day's protein is reached with the others.
    @Test func aMealWithLessProteinStillGetsItsTurn() {
        let soup = Self.recipe(308, .dinner, kcal: 700, protein: 20, minutes: 30, cents: 300)
        let planned = (1...12).filter { seed in
            var asked = request(seed: UInt64(seed))
            asked.proteinTargetG = 90
            return WeekMenuPlanner.plan(asked, recipes: Self.pool + [soup]).meals.contains { $0.recipeID == soup.id }
        }
        #expect(!planned.isEmpty)
    }

    /// Another seed gives mostly other meals, not the same week with a meal swapped.
    @Test func anotherSeedChangesMostOfTheMenu() {
        func meals(_ seed: UInt64) -> Set<String> {
            Set(WeekMenuPlanner.plan(request(seed: seed), recipes: Self.pool).meals.map { "\($0.day.isoString) \($0.slot) \($0.recipeID)" })
        }
        let first = meals(1)
        let shared = (2...6).map { Double(meals(UInt64($0)).intersection(first).count) / Double(first.count) }
        let average = shared.reduce(0, +) / Double(shared.count)
        #expect(average < 0.6, "on average \(average) of the menu stayed the same")
    }

    // Memory across weeks (review of the week menu by Fable 5.2, 2026-11-28): a new menu did not know what was eaten the
    // week before.

    /// What was eaten in the days before the plan waits its turn: the breakfasts not eaten lately come first.
    @Test func lastWeeksMealsWaitTheirTurn() {
        let eaten = [(101, -6), (102, -5), (103, -4), (101, -3), (102, -2), (103, -1)].map {
            PlannedMeal(day: week[0].adding($0.1), slot: .breakfast, recipeID: Self.id($0.0), servings: 1)
        }
        for seed in 1...10 {
            var asked = request(slots: [.breakfast], seed: UInt64(seed))
            asked.recentMeals = eaten
            let firstTwo = WeekMenuPlanner.plan(asked, recipes: Self.pool).meals.prefix(2).map(\.recipeID)
            #expect(Set(firstTwo) == [Self.id(104), Self.id(105)], "seed \(seed)")
        }
    }

    /// Yesterday's meal, from before the plan, is not today's; also when it fits best.
    @Test func yesterdaysMealBeforeThePlanIsNotTodays() {
        let yesterday = PlannedMeal(day: week[0].adding(-1), slot: .breakfast, recipeID: Self.id(104), servings: 1)
        for seed in 1...30 {
            var asked = request(slots: [.breakfast], seed: UInt64(seed))
            asked.recentMeals = [yesterday]
            let first = WeekMenuPlanner.plan(asked, recipes: Self.pool).meals.first
            #expect(first != nil && first?.recipeID != Self.id(104), "seed \(seed)")
        }
    }

    /// Two weeks of two breakfasts taking turns do not outweigh "not two days in a row" once a third comes (review of
    /// Fable 5.2 on PR #83: without a cap the memory could bring yesterday's breakfast back).
    @Test func aLongMemoryDoesNotBringYesterdayBack() {
        let eaten = (1...14).map { day in
            PlannedMeal(day: week[0].adding(-day), slot: .breakfast, recipeID: Self.id(day.isMultiple(of: 2) ? 101 : 102), servings: 1)
        }
        let three = Array(Self.breakfasts.prefix(3))
        for seed in 1...20 {
            var asked = request(slots: [.breakfast], seed: UInt64(seed))
            asked.recentMeals = eaten
            let meals = WeekMenuPlanner.plan(asked, recipes: three).meals
            #expect(meals.count == 7)
            for (today, tomorrow) in zip(meals, meals.dropFirst()) {
                #expect(today.recipeID != tomorrow.recipeID, "seed \(seed): \(today.day.isoString) and the day after")
            }
        }
    }

    /// Meals of the days before the plan wait their turn but do not use up the two days a recipe may have in it.
    @Test func recentMealsDoNotUseUpARecipesDays() {
        let eaten = [-2, -4].map { PlannedMeal(day: week[0].adding($0), slot: .breakfast, recipeID: Self.id(101), servings: 1) }
        var asked = request(slots: [.breakfast], seed: 3)
        asked.days = Array(week.prefix(4))
        asked.recentMeals = eaten
        let meals = WeekMenuPlanner.plan(asked, recipes: Array(Self.breakfasts.prefix(2))).meals
        let counts = Dictionary(grouping: meals, by: \.recipeID).mapValues(\.count)
        #expect(counts == [Self.id(101): 2, Self.id(102): 2])
    }

    /// A leftover is the same cooking, so it counts once, and the count stops at three (review of Fable 5.2 on PR #83).
    @Test func aLeftoverBeforeThePlanCountsOnceAndTheCountStops() {
        var reheated = PlannedMeal(day: week[0].adding(-4), slot: .dinner, recipeID: Self.id(305), servings: 1)
        reheated.isLeftover = true
        let cooked = PlannedMeal(day: week[0].adding(-5), slot: .dinner, recipeID: Self.id(305), servings: 1)
        let often = (6...10).map { PlannedMeal(day: week[0].adding(-$0), slot: .dinner, recipeID: Self.id(301), servings: 1) }
        #expect(WeekMenuPlanner.recentUses([cooked, reheated] + often) == [Self.id(305): 1, Self.id(301): WeekMenuPlanner.recentCap])
        #expect(WeekMenuPlanner.recentCap == 3)
    }

    @Test func givesAnEmptyPlanWithoutDaysOrTarget() {
        var noDays = request()
        noDays.days = []
        #expect(WeekMenuPlanner.plan(noDays, recipes: Self.pool) == MenuPlan(meals: [], issues: []))
        var noTarget = request()
        noTarget.kcalTarget = 0
        #expect(WeekMenuPlanner.plan(noTarget, recipes: Self.pool) == MenuPlan(meals: [], issues: []))
    }
}
