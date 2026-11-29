#if os(WASI)
import FoundationEssentials
#else
import Foundation
#endif

/// Picks recipes per day: greedy per meal, then a correction per day. See docs/ARCHITECTURE.md
/// for why this beats an exact optimisation here.
public enum WeekMenuPlanner {
    /// A day counts as solved inside this share around the kcal target.
    public static let kcalTolerance = 0.05
    /// More protein makes a meal at most this much bigger than its share of the day, also when 5 % of the whole day is
    /// more: a snack-only menu of 200 kcal grew to 300 (review of Fable 5.2 on the branch menu-eiwitwissel).
    static let proteinGrowth = 0.15
    public static let servingStep = 0.25
    public static let servingRange: ClosedRange<Double> = 0.5...2.0
    /// A recipe appears on at most this many days in one plan.
    public static let maxUsesPerRecipe = 2
    /// Recipes scoring at most this much worse than the best one are as good a choice: the seed picks among them, so
    /// another seed gives another menu (Fable 5.2 measured 85-98% the same menu before).
    static let nearScore = 0.25
    /// How much a meal short of its share of protein weighs; capped, so such a meal still gets its turn and
    /// `raiseProtein` makes up the day.
    static let proteinWeight = 0.6
    static let proteinShortfallCap = 0.5
    /// Each time a recipe is already on the menu.
    static let usePenalty = 0.35
    /// Each time a recipe was planned in the days before the plan (MenuRequest.recentMeals), at most `recentCap` times:
    /// once tilts the choice, twice or more makes last week's meals wait their turn without ruling them out.
    static let recentPenalty = 0.2
    static let recentCap = 3
    /// The same recipe as the day before or after, in any meal. More than the whole memory (`recentPenalty` times
    /// `recentCap`) and `nearScore` together, so two weeks of other meals never bring yesterday's back (review of
    /// Fable 5.2 on PR #83).
    static let yesterdayPenalty = 1.5
    /// The same kind (meat or fish) as yesterday in this meal.
    static let sameKindPenalty = 0.15
    static let kindTags: Set<String> = ["meat", "fish"]

    /// How often each recipe counts as planned before the plan: a leftover is the same cooking, so it does not count
    /// again, and no recipe counts more than `recentCap` times.
    static func recentUses(_ meals: [PlannedMeal]) -> [UUID: Int] {
        meals.filter { !$0.isLeftover }
            .reduce(into: [:]) { counts, meal in counts[meal.recipeID, default: 0] += 1 }
            .mapValues { min($0, recentCap) }
    }

    /// The share of the day's energy per meal; scaled to the slots that are planned.
    static let slotShares: [MealSlot: Double] = [.breakfast: 0.25, .lunch: 0.30, .dinner: 0.35, .snack: 0.10]

    /// The part of the day the planned meals stand for, which the menu plans for. A main meal that is not on the menu is
    /// still eaten, so its share stays out: a menu of dinners only plans dinner's part of the day, not the whole day in
    /// one dinner. A snack that is not on the menu is not eaten, so its share goes to the meals: breakfast, lunch and
    /// dinner together are the whole day.
    public static func dayShare(of slots: Set<MealSlot>) -> Double {
        // All main meals on the menu: exactly the whole day, with or without a snack, as before.
        if MealSlot.allCases.allSatisfy({ $0 == .snack || slots.contains($0) }) { return 1 }
        // Added in a fixed order, so the same meals always give the same share.
        let planned = MealSlot.allCases.filter(slots.contains).reduce(0) { $0 + (slotShares[$1] ?? 0) }
        let snack = slotShares[.snack] ?? 0
        return slots.contains(.snack) ? planned : planned / (1 - snack)
    }

    public static func plan(_ request: MenuRequest, recipes: [PlannerRecipe]) -> MenuPlan {
        guard !request.days.isEmpty, !request.slots.isEmpty, request.kcalTarget > 0 else {
            return MenuPlan(meals: [], issues: [])
        }
        var planner = Planner(request: request, recipes: recipes)
        return planner.run()
    }
}

private struct Planner {
    let request: MenuRequest
    let days: [Day]
    let slots: [MealSlot]
    let byID: [UUID: PlannerRecipe]
    let candidates: [MealSlot: [PlannerRecipe]]
    let shares: [MealSlot: Double]
    /// The kcal and protein the planned meals of a day are aimed at: their part of the day's target
    /// (WeekMenuPlanner.dayShare).
    let kcalTarget: Double
    let proteinTarget: Double
    /// How far a day may be from `kcalTarget`: 5 % of the whole day, also when the menu plans part of it. In quarter
    /// servings one dinner often cannot land within 5 % of its own share, and 55 kcal off a dinner is no day out of its
    /// target (review of Fable 5.2 on PR #92).
    let kcalMargin: Double
    /// The meals that stay on other days (MenuRequest.alreadyPlanned); one on a day being planned is replaced, so it
    /// does not count.
    let others: [PlannedMeal]
    /// The meals of the days before the plan (MenuRequest.recentMeals) and how often each recipe counts among them.
    let recent: [PlannedMeal]
    let recentUses: [UUID: Int]
    var uses: [UUID: Int] = [:]
    var meals: [PlannedMeal] = []

    init(request: MenuRequest, recipes: [PlannerRecipe]) {
        let slots = MealSlot.allCases.filter { request.slots.contains($0) }
        let byID = Dictionary(recipes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })

        // Sorted, so the plan does not depend on the order in which recipes arrive.
        let allowed = byID.values
            .filter { recipe in
                recipe.kcalPerServing > 0
                    && recipe.tags.isDisjoint(with: request.excludedTags)
                    && recipe.ingredientIDs.isDisjoint(with: request.excludedIngredientIDs)
                    && recipe.cookMinutes <= (request.maxCookMinutes ?? .max)
            }
            .sorted { $0.id.uuidString < $1.id.uuidString }
        var bySlot: [MealSlot: [PlannerRecipe]] = [:]
        for slot in slots {
            bySlot[slot] = allowed.filter { $0.slots.contains(slot) }
        }

        let total = slots.reduce(0) { $0 + (WeekMenuPlanner.slotShares[$1] ?? 0) }
        var scaled: [MealSlot: Double] = [:]
        for slot in slots {
            scaled[slot] = (WeekMenuPlanner.slotShares[slot] ?? 0) / total
        }
        self.request = request
        self.days = Array(Set(request.days)).sorted()
        self.others = request.alreadyPlanned.filter { !request.days.contains($0.day) }
        let recent = request.recentMeals.filter { !request.days.contains($0.day) }
        self.recent = recent
        self.recentUses = WeekMenuPlanner.recentUses(recent)
        self.slots = slots
        self.byID = byID
        self.candidates = bySlot
        self.shares = scaled
        let dayShare = WeekMenuPlanner.dayShare(of: Set(slots))
        self.kcalTarget = Double(request.kcalTarget) * dayShare
        self.proteinTarget = Double(request.proteinTargetG) * dayShare
        self.kcalMargin = Double(request.kcalTarget) * WeekMenuPlanner.kcalTolerance
    }

    mutating func run() -> MenuPlan {
        var issues: [MenuIssue] = []
        let pinned = request.pinned.filter { days.contains($0.day) && slots.contains($0.slot) && byID[$0.recipeID] != nil }
        for meal in pinned {
            uses[meal.recipeID, default: 0] += 1
        }
        // The rest of the week counts: a renewed day does not bring back what the other days already have twice.
        for meal in others {
            uses[meal.recipeID, default: 0] += 1
        }

        for slot in slots where (candidates[slot] ?? []).isEmpty {
            let everyDayPinned = days.allSatisfy { day in pinned.contains { $0.day == day && $0.slot == slot } }
            if !everyDayPinned { issues.append(.noRecipes(slot: slot)) }
        }

        // Largest meal first: it leaves the least room to correct afterwards.
        let order = slots.sorted { (shares[$0] ?? 0, $1.rawValue) > (shares[$1] ?? 0, $0.rawValue) }
        for day in days {
            var today: [PlannedMeal] = []
            for slot in order {
                if var fixed = pinned.first(where: { $0.day == day && $0.slot == slot }) {
                    fixed.isPinned = true
                    today.append(fixed)
                } else if let reheated = leftover(for: day, slot: slot) {
                    uses[reheated.recipeID, default: 0] += 1
                    today.append(reheated)
                } else if let recipe = pick(for: day, slot: slot, taken: today, pinned: pinned) {
                    uses[recipe.id, default: 0] += 1
                    today.append(PlannedMeal(day: day, slot: slot, recipeID: recipe.id, servings: fittedServings(recipe, slot: slot)))
                }
            }
            refit(&today)
            raiseProtein(&today, pinned: pinned)
            meals += today
        }

        repairBudget()

        meals.sort { ($0.day, Self.slotIndex($0.slot)) < ($1.day, Self.slotIndex($1.slot)) }
        for day in days {
            let dayMeals = meals.filter { $0.day == day }
            let dayKcal = kcal(dayMeals)
            if !isWithinKcal(dayKcal) {
                issues.append(.kcalOutOfRange(day: day, kcal: Int(dayKcal.rounded())))
            }
            let missing = proteinTarget - protein(dayMeals)
            if missing > 1e-9 {
                issues.append(.proteinShort(day: day, missingG: Int(missing.rounded(.up))))
            }
        }
        if let budget = request.budgetCents, cost(meals) > Double(budget) {
            issues.append(.overBudget(byCents: Int((cost(meals) - Double(budget)).rounded(.up))))
        }
        return MenuPlan(meals: meals, issues: issues)
    }

    // MARK: Choosing

    /// Yesterday's cooked dinner again, when meal prep is on and the recipe keeps well.
    private func leftover(for day: Day, slot: MealSlot) -> PlannedMeal? {
        guard request.mealPrep, slot == .dinner,
              let cooked = meals.first(where: { $0.day == day.adding(-1) && $0.slot == slot }),
              !cooked.isLeftover, byID[cooked.recipeID]?.keepsWell == true else { return nil }
        return PlannedMeal(day: day, slot: slot, recipeID: cooked.recipeID, servings: cooked.servings, isLeftover: true)
    }

    private func pick(for day: Day, slot: MealSlot, taken: [PlannedMeal], pinned: [PlannedMeal]) -> PlannerRecipe? {
        let available = fitting(candidates[slot] ?? [], slot: slot).filter { recipe in !taken.contains { $0.recipeID == recipe.id } }
        let fresh = available.filter { (uses[$0.id] ?? 0) < WeekMenuPlanner.maxUsesPerRecipe }
        // With too few recipes a repeat is better than an empty plate; the penalty per use lets the meals take turns, and
        // the one of yesterday still waits (review of Fable 5.2 on PR #81).
        let pool = fresh.isEmpty ? available : fresh
        let cooksForTwo = leavesLeftover(on: day, slot: slot, pinned: pinned)
        let scored = pool.map { (recipe: $0, score: score($0, day: day, slot: slot, cooksForTwo: cooksForTwo)) }
        guard let best = scored.map(\.score).min() else { return nil }
        // Any recipe about as good as the best one may come; the seed chooses among them.
        let near = scored.filter { $0.score <= best + WeekMenuPlanner.nearScore }.map(\.recipe)
        return near.min { jitter(day: day, slot: slot, recipe: $0.id) < jitter(day: day, slot: slot, recipe: $1.id) }
    }

    /// With one meal on the menu, nothing else on the day makes up for a recipe that cannot land within the margin in
    /// quarter servings between a half and two: while any recipe can, only those come. At 2800 kcal a dinner of 450 kcal
    /// came at 900 against a share of 1089 (review of Fable 5.2 on the branch menu-eiwitwissel).
    private func fitting(_ recipes: [PlannerRecipe], slot: MealSlot) -> [PlannerRecipe] {
        guard slots.count == 1 else { return recipes }
        let fits = recipes.filter { abs(fittedServings($0, slot: slot) * $0.kcalPerServing - kcalTarget) <= kcalMargin }
        return fits.isEmpty ? recipes : fits
    }

    /// With meal prep, this dinner is eaten again tomorrow as a leftover, unless tomorrow's dinner is fixed.
    private func leavesLeftover(on day: Day, slot: MealSlot, pinned: [PlannedMeal]) -> Bool {
        request.mealPrep && slot == .dinner && days.contains(day.adding(1))
            && !pinned.contains { $0.day == day.adding(1) && $0.slot == slot }
    }

    /// The meals of a day: planned in this run, fixed by the user, staying from the rest of the week, or planned before.
    private func plannedMeals(on day: Day) -> [PlannedMeal] {
        let planned = meals.filter { $0.day == day }
        if !planned.isEmpty { return planned }
        return request.pinned.filter { $0.day == day } + others.filter { $0.day == day } + recent.filter { $0.day == day }
    }

    /// Lower is better. Every part is a share, so the parts can be weighed against each other.
    private func score(_ recipe: PlannerRecipe, day: Day, slot: MealSlot, cooksForTwo: Bool) -> Double {
        let share = shares[slot] ?? 0
        let slotKcal = kcalTarget * share
        let slotProtein = max(proteinTarget * share, 1)
        let servings = fittedServings(recipe, slot: slot)

        var total = abs(servings * recipe.kcalPerServing - slotKcal) / slotKcal
        let shortfall = max(0, slotProtein - servings * recipe.proteinPerServing) / slotProtein
        total += WeekMenuPlanner.proteinWeight * min(shortfall, WeekMenuPlanner.proteinShortfallCap)
        // Each use counts again, so the meals take turns.
        total += WeekMenuPlanner.usePenalty * Double(uses[recipe.id] ?? 0)
        // And what was on the menu lately (review of the week menu by Fable 5.2, 2026-11-28).
        total += WeekMenuPlanner.recentPenalty * Double(recentUses[recipe.id] ?? 0)
        // Not what is planned the day before or after (a renewed day sits between two planned ones), nor the same kind of
        // meal (meat, fish) as yesterday's.
        let yesterday = plannedMeals(on: day.adding(-1))
        let around = yesterday + plannedMeals(on: day.adding(1))
        if around.contains(where: { $0.recipeID == recipe.id }) { total += WeekMenuPlanner.yesterdayPenalty }
        if let before = yesterday.first(where: { $0.slot == slot }), let kind = byID[before.recipeID]?.tags.intersection(WeekMenuPlanner.kindTags),
           !kind.isDisjoint(with: recipe.tags) {
            total += WeekMenuPlanner.sameKindPenalty
        }
        if cooksForTwo, !recipe.keepsWell { total += 0.5 }
        if let budget = request.budgetCents, let cents = recipe.costCentsPerServing {
            let mealBudget = max(Double(budget) * share / Double(days.count), 1)
            total += 0.5 * servings * Double(cents) / mealBudget
        }
        return total
    }

    private func fittedServings(_ recipe: PlannerRecipe, slot: MealSlot) -> Double {
        let wanted = kcalTarget * (shares[slot] ?? 0) / recipe.kcalPerServing
        let stepped = (wanted / WeekMenuPlanner.servingStep).rounded() * WeekMenuPlanner.servingStep
        return min(max(stepped, WeekMenuPlanner.servingRange.lowerBound), WeekMenuPlanner.servingRange.upperBound)
    }

    // MARK: Correcting a day

    /// Moves servings one step at a time, always the step that brings the day closest to the target.
    private func refit(_ dayMeals: inout [PlannedMeal]) {
        let target = kcalTarget
        for _ in 0..<64 {
            let error = kcal(dayMeals) - target
            if abs(error) <= kcalMargin { return }
            var best: (index: Int, servings: Double, error: Double)?
            for (index, meal) in dayMeals.enumerated() where !meal.isPinned {
                guard let recipe = byID[meal.recipeID] else { continue }
                let servings = meal.servings + (error > 0 ? -WeekMenuPlanner.servingStep : WeekMenuPlanner.servingStep)
                guard WeekMenuPlanner.servingRange.contains(servings) else { continue }
                let newError = abs(error + (servings - meal.servings) * recipe.kcalPerServing)
                if newError < abs(error), newError < (best?.error ?? .infinity) {
                    best = (index, servings, newError)
                }
            }
            guard let best else { return }
            dayMeals[best.index].servings = best.servings
        }
    }

    /// A swap of one meal of a day for a recipe with more protein, and how good a first choice that recipe would be.
    private struct ProteinSwap {
        let meals: [PlannedMeal]
        let protein: Double
        let old: UUID
        let new: PlannedMeal
        let score: Double
    }

    /// First a larger portion of what is already planned, then a swap for a recipe with more protein.
    private mutating func raiseProtein(_ dayMeals: inout [PlannedMeal], pinned: [PlannedMeal]) {
        let target = proteinTarget
        let ceiling = kcalTarget + min(kcalMargin, kcalTarget * WeekMenuPlanner.proteinGrowth)

        var moved = true
        while moved, protein(dayMeals) < target {
            moved = false
            let byProtein = dayMeals.indices
                .filter { !dayMeals[$0].isPinned }
                .sorted { density(dayMeals[$0].recipeID) > density(dayMeals[$1].recipeID) }
            for index in byProtein {
                guard let recipe = byID[dayMeals[index].recipeID] else { continue }
                let servings = dayMeals[index].servings + WeekMenuPlanner.servingStep
                guard WeekMenuPlanner.servingRange.contains(servings),
                      kcal(dayMeals) + WeekMenuPlanner.servingStep * recipe.kcalPerServing <= ceiling else { continue }
                dayMeals[index].servings = servings
                moved = true
                break
            }
        }

        for _ in dayMeals.indices where protein(dayMeals) < target {
            var swaps: [ProteinSwap] = []
            for (index, meal) in dayMeals.enumerated() where !meal.isPinned && !meal.isLeftover {
                // Not a recipe of the day before or after: the swap keeps the variety of the week.
                let around = plannedMeals(on: meal.day.adding(-1)) + plannedMeals(on: meal.day.adding(1))
                for candidate in candidates[meal.slot] ?? [] where density(candidate.id) > density(meal.recipeID) {
                    guard (uses[candidate.id] ?? 0) < WeekMenuPlanner.maxUsesPerRecipe,
                          !dayMeals.contains(where: { $0.recipeID == candidate.id }),
                          !around.contains(where: { $0.recipeID == candidate.id }) else { continue }
                    var trial = dayMeals
                    trial[index].recipeID = candidate.id
                    trial[index].servings = fittedServings(candidate, slot: meal.slot)
                    refit(&trial)
                    guard isWithinKcal(kcal(trial)) || !isWithinKcal(kcal(dayMeals)) else { continue }
                    let gained = protein(trial)
                    guard gained > protein(dayMeals) else { continue }
                    let cooksForTwo = leavesLeftover(on: meal.day, slot: meal.slot, pinned: pinned)
                    swaps.append(ProteinSwap(
                        meals: trial, protein: gained, old: meal.recipeID, new: trial[index],
                        score: score(candidate, day: meal.day, slot: meal.slot, cooksForTwo: cooksForTwo)
                    ))
                }
            }
            guard let chosen = choose(swaps) else { return }
            uses[chosen.old, default: 1] -= 1
            uses[chosen.new.recipeID, default: 0] += 1
            dayMeals = chosen.meals
        }
    }

    /// Every swap that reaches the protein target is good enough for the day, so among them the one the first choice would
    /// make: the best score, and the seed among those about as good (review of Fable 5.2 on PR #92). Without any, the swap
    /// with the most protein, the first of equals.
    private func choose(_ swaps: [ProteinSwap]) -> ProteinSwap? {
        let reaching = swaps.filter { $0.protein >= proteinTarget }
        if let best = reaching.map(\.score).min() {
            return reaching.filter { $0.score <= best + WeekMenuPlanner.nearScore }.min {
                jitter(day: $0.new.day, slot: $0.new.slot, recipe: $0.new.recipeID)
                    < jitter(day: $1.new.day, slot: $1.new.slot, recipe: $1.new.recipeID)
            }
        }
        var most: ProteinSwap?
        for swap in swaps where swap.protein > (most?.protein ?? -.infinity) {
            most = swap
        }
        return most
    }

    // MARK: Budget

    /// Replaces the swap that saves most, as long as the days involved stay as good as they were and the swap keeps the
    /// variety: not a recipe of the day before or after, in this plan or before it (review of Fable 5.2 on PR #83).
    private mutating func repairBudget() {
        guard let budget = request.budgetCents else { return }
        for _ in 0..<(meals.count * 2) {
            let total = cost(meals)
            if total <= Double(budget) { return }
            var best: (meals: [PlannedMeal], saving: Double, old: UUID, new: UUID, count: Int)?

            for (index, meal) in meals.enumerated() where !meal.isPinned && !meal.isLeftover {
                // A cooked dinner and its leftover change together.
                var group = [index]
                if let reheated = meals.firstIndex(where: {
                    $0.isLeftover && $0.slot == meal.slot && $0.day == meal.day.adding(1) && $0.recipeID == meal.recipeID
                }) {
                    group.append(reheated)
                }
                let affectedDays = group.map { meals[$0].day }
                let around = Set(affectedDays.flatMap { [$0.adding(-1), $0.adding(1)] }).subtracting(affectedDays)
                let nearby = around.flatMap { plannedMeals(on: $0) }

                for candidate in candidates[meal.slot] ?? [] where candidate.id != meal.recipeID {
                    guard (uses[candidate.id] ?? 0) + group.count <= WeekMenuPlanner.maxUsesPerRecipe,
                          group.count == 1 || candidate.keepsWell,
                          !meals.contains(where: { affectedDays.contains($0.day) && $0.recipeID == candidate.id }),
                          !nearby.contains(where: { $0.recipeID == candidate.id }) else { continue }
                    var trial = meals
                    for member in group {
                        trial[member].recipeID = candidate.id
                        trial[member].servings = fittedServings(candidate, slot: meal.slot)
                    }
                    var acceptable = true
                    for day in affectedDays {
                        let before = meals.filter { $0.day == day }
                        var after = trial.filter { $0.day == day }
                        refit(&after)
                        let keepsKcal = isWithinKcal(kcal(after)) || !isWithinKcal(kcal(before))
                        let keepsProtein = protein(after) >= proteinTarget || protein(after) >= protein(before)
                        guard keepsKcal, keepsProtein else {
                            acceptable = false
                            break
                        }
                        trial.removeAll { $0.day == day }
                        trial += after
                    }
                    guard acceptable else { continue }
                    let saving = total - cost(trial)
                    if saving > (best?.saving ?? 0.5) {
                        best = (trial, saving, meal.recipeID, candidate.id, group.count)
                    }
                }
            }

            guard let best else { return }
            uses[best.old, default: best.count] -= best.count
            uses[best.new, default: 0] += best.count
            meals = best.meals
        }
    }

    // MARK: Sums

    private func kcal(_ meals: [PlannedMeal]) -> Double {
        meals.reduce(0) { $0 + $1.servings * (byID[$1.recipeID]?.kcalPerServing ?? 0) }
    }

    private func protein(_ meals: [PlannedMeal]) -> Double {
        meals.reduce(0) { $0 + $1.servings * (byID[$1.recipeID]?.proteinPerServing ?? 0) }
    }

    /// Recipes without a known price add nothing: guessing a price would make the budget a guess too.
    private func cost(_ meals: [PlannedMeal]) -> Double {
        meals.reduce(0) { $0 + $1.servings * Double(byID[$1.recipeID]?.costCentsPerServing ?? 0) }
    }

    private func density(_ id: UUID) -> Double {
        guard let recipe = byID[id], recipe.kcalPerServing > 0 else { return 0 }
        return recipe.proteinPerServing / recipe.kcalPerServing
    }

    private func isWithinKcal(_ kcal: Double) -> Bool {
        abs(kcal - kcalTarget) <= kcalMargin
    }

    private static func slotIndex(_ slot: MealSlot) -> Int {
        MealSlot.allCases.firstIndex(of: slot) ?? 0
    }

    /// A number in 0..<1 that depends only on the seed, the day, the meal and the recipe.
    /// `Hasher` is not usable here: its outcome differs per app launch.
    private func jitter(day: Day, slot: MealSlot, recipe: UUID) -> Double {
        var value = Self.mixed(request.seed ^ UInt64(bitPattern: Int64(day.ordinal)))
        value = Self.mixed(value ^ UInt64(Self.slotIndex(slot)))
        let bytes = withUnsafeBytes(of: recipe.uuid) { Array($0) }
        for half in [bytes.prefix(8), bytes.suffix(8)] {
            value = Self.mixed(value ^ half.reduce(UInt64(0)) { $0 << 8 | UInt64($1) })
        }
        return Double(value >> 11) / 9_007_199_254_740_992
    }

    /// SplitMix64.
    private static func mixed(_ input: UInt64) -> UInt64 {
        var value = input &+ 0x9E37_79B9_7F4A_7C15
        value = (value ^ (value >> 30)) &* 0xBF58_476D_1CE4_E5B9
        value = (value ^ (value >> 27)) &* 0x94D0_49BB_1331_11EB
        return value ^ (value >> 31)
    }
}
