import Foundation
import Testing
@testable import FitlingCore

/// The rules for logging food that the app and the web share (web phase 2, D-24).
@Suite struct FoodLogRulesTests {
    @Test func searchKeyFoldsCaseAndAccents() {
        #expect(FoodLog.searchKey("  Crème Brûlée\n") == "creme brulee")
        #expect(FoodLog.searchKey("   ") == "")
        // ß has no decomposition: it stays, as on the server (lookup-product and submit-product, NFD without marks).
        // A German product is found as it is written, "straße", not as "strasse".
        #expect(FoodLog.searchKey("Straße") == "straße")
        // Letters without a decomposition stay too, and a stroke is no accent.
        #expect(FoodLog.searchKey("Ærøskøbing Łódź") == "ærøskøbing łodz")
        #expect(FoodLog.searchKey("Йогурт") == "иогурт")
    }

    @Test func recentShowsEachProductOnceNewestFirst() {
        let a = UUID()
        let b = UUID()
        let logged = [
            (productID: a, updatedAt: Date(timeIntervalSince1970: 1)),
            (productID: b, updatedAt: Date(timeIntervalSince1970: 2)),
            (productID: a, updatedAt: Date(timeIntervalSince1970: 3)),
        ]
        #expect(FoodLog.recentProductIDs(logged) == [a, b])
    }

    /// What someone usually eats at a meal comes first in the log sheet of that meal (review of the app by Fable 5.2,
    /// 2026-11-28): a product logged there on at least three different days, the most days first, then the newest.
    @Test func theUsualProductsOfAMealAreThoseOfSeveralDays() {
        let oats = UUID()
        let bread = UUID()
        let banana = UUID()
        let once = UUID()
        func entry(_ product: UUID, _ day: Int, at second: Int) -> (productID: UUID, day: Day, updatedAt: Date) {
            (productID: product, day: Day(isoString: "2026-11-01")!.adding(day), updatedAt: Date(timeIntervalSince1970: TimeInterval(second)))
        }
        let logged = [
            entry(oats, 0, at: 1), entry(oats, 1, at: 2), entry(oats, 2, at: 3), entry(oats, 3, at: 4),
            entry(bread, 0, at: 5), entry(bread, 2, at: 6), entry(bread, 4, at: 7),
            entry(banana, 1, at: 8), entry(banana, 3, at: 9), entry(banana, 5, at: 10),
            // Three times on one day is one day.
            entry(once, 6, at: 11), entry(once, 6, at: 12), entry(once, 6, at: 13),
        ]
        // Oats on four days; bread and banana on three, the banana logged last.
        #expect(FoodLog.usualProductIDs(logged) == [oats, banana, bread])
        #expect(FoodLog.usualProductIDs([]) == [])
    }

    /// Every usual product, most days first: the screen keeps `usualLimit` of those it still finds, so a removed product
    /// does not take a place (review of Fable 5.2 on PR #85).
    @Test func everyUsualProductMostDaysFirst() {
        let products = (0..<7).map { _ in UUID() }
        let logged = products.enumerated().flatMap { index, product in
            (0..<(3 + index)).map { day in
                (productID: product, day: Day(isoString: "2026-11-01")!.adding(day), updatedAt: Date(timeIntervalSince1970: TimeInterval(index * 100 + day)))
            }
        }
        #expect(FoodLog.usualProductIDs(logged) == products.reversed())
        #expect(FoodLog.usualLimit == 5 && FoodLog.usualMinimumDays == 3)
    }

    /// Equal days and equally new: the id decides, so every device shows the same order.
    @Test func equalUsualProductsComeInTheOrderOfTheirIDs() {
        let first = UUID(uuidString: "00000000-0000-0000-0000-000000000001")!
        let second = UUID(uuidString: "00000000-0000-0000-0000-000000000002")!
        let same = Date(timeIntervalSince1970: 9)
        let logged = (0..<3).flatMap { day in
            [second, first].map { (productID: $0, day: Day(isoString: "2026-11-01")!.adding(day), updatedAt: same) }
        }
        #expect(FoodLog.usualProductIDs(logged) == [first, second])
    }

    /// The server searches with a regular expression: every character of the term counts as itself, a "*" too
    /// (diary.test.ts, aSearchTermIsTakenLiterally, runs the same search against PostgREST).
    @Test func aSearchPatternTakesEveryCharacterLiterally() {
        #expect(FoodLog.searchPattern("pindakaas") == "pindakaas")
        #expect(FoodLog.searchPattern("50% *x*. (a+b)") == #"50% \*x\*\. \(a\+b\)"#)
        #expect(FoodLog.searchPattern(#"^$|?{2} [c] \_"#) == #"\^\$\|\?\{2\} \[c\] \\_"#)
        // A keycap is one character of "*" and an enclosing mark (review of Fable 5.2): its "*" is escaped all the same.
        #expect(FoodLog.searchPattern(FoodLog.searchKey("*️⃣ ab")) == "\\*\u{20E3} ab")
    }

    @Test func anEntryKeepsAtMost200CharactersAndOneDecimal() {
        #expect(FoodLog.storedName(String(repeating: "a", count: 250)).count == 200)
        // Postgres counts code points: a flag takes two of the 200, and a character is never cut in half.
        #expect(FoodLog.storedName(String(repeating: "🇳🇱", count: 150)) == String(repeating: "🇳🇱", count: 100))
        #expect(FoodLog.storedQuantity(123.45) == 123.5)
    }

    @Test func portionStartsAtOneServingOrHundred() {
        let serving = Portion(quantityUnit: "g", servingSize: 30)
        #expect(serving.units == [.serving, .gram])
        #expect(serving.defaultUnit == .serving)
        #expect(serving.defaultQuantity == 1)
        let drink = Portion(quantityUnit: "ml", servingSize: nil)
        #expect(drink.units == [.millilitre])
        #expect(drink.defaultUnit == .millilitre)
        #expect(drink.defaultQuantity == 100)
    }

    @Test func aPortionNeedsAPositiveAmountWithinTheLimit() {
        let per100 = NutrientsPer100(kcal: 250, proteinG: 10, carbsG: nil, fatG: 5)
        #expect(Portion.preview(per100: per100, quantity: 0, unit: .gram, servingSize: nil) == nil)
        #expect(Portion.preview(per100: per100, quantity: 10_001, unit: .gram, servingSize: nil) == nil)
        #expect(Portion.preview(per100: per100, quantity: nil, unit: .gram, servingSize: nil) == nil)
        #expect(Portion.preview(per100: per100, quantity: 40, unit: .gram, servingSize: nil) == Nutrients(kcal: 100, proteinG: 4, carbsG: nil, fatG: 2))
    }

    /// What the database refuses would stay unsent on the iPhone for good (S40): an amount that rounds to 0, and an
    /// entry beyond what `food_entries` accepts, such as a kilo of oil typed as ten.
    @Test func aPortionTheDatabaseWouldRefuseCannotBeLogged() {
        let oil = NutrientsPer100(kcal: 900, proteinG: 0, carbsG: 0, fatG: 100)
        #expect(Portion.preview(per100: oil, quantity: 0.04, unit: .gram, servingSize: nil) == nil)
        #expect(Portion.preview(per100: oil, quantity: 0.05, unit: .gram, servingSize: nil) != nil)
        // Chocolate: 3 700 g is 20 350 kcal, more than the 20 000 of one entry; 3 600 g is 19 800 kcal.
        let chocolate = NutrientsPer100(kcal: 550, proteinG: 7, carbsG: 60, fatG: 30)
        #expect(Portion.preview(per100: chocolate, quantity: 3700, unit: .gram, servingSize: nil) == nil)
        #expect(Portion.preview(per100: chocolate, quantity: 3600, unit: .gram, servingSize: nil) != nil)
        // Oil: 2 500 g is 2 500 g of fat, more than the 2 000 g of one entry.
        #expect(Portion.preview(per100: oil, quantity: 2500, unit: .gram, servingSize: nil) == nil)
        // 25 servings of 100 g of pure protein: 2 500 g, more than the 2 000 g of one entry.
        let powder = NutrientsPer100(kcal: 400, proteinG: 100, carbsG: 0, fatG: 0)
        #expect(Portion.preview(per100: powder, quantity: 25, unit: .serving, servingSize: 100) == nil)
        #expect(Portion.preview(per100: powder, quantity: 20, unit: .serving, servingSize: 100) != nil)
    }

    /// Save is off for a portion outside those limits; the line under the amount says why (review of Fable 5.2).
    @Test func aPortionSaysWhyItCannotBeLogged() {
        let chocolate = NutrientsPer100(kcal: 550, proteinG: 7, carbsG: 60, fatG: 30)
        func problem(_ quantity: Double?, _ unit: QuantityUnit = .gram) -> Portion.Problem? {
            Portion.problem(per100: chocolate, quantity: quantity, unit: unit, servingSize: 400)
        }
        #expect(problem(nil) == nil)
        #expect(problem(100) == nil)
        #expect(problem(0) == .tooLittle)
        #expect(problem(0.04) == .tooLittle)
        #expect(problem(-5) == .tooLittle)
        #expect(problem(.nan) == .tooLittle)
        #expect(problem(3700) == .tooMuch)
        #expect(problem(20_000) == .tooMuch)
        // Ten servings of 400 g: 22 000 kcal.
        #expect(problem(10, .serving) == .tooMuch)
        // Without kcal the field for the package explains it; no second line.
        let unknown = NutrientsPer100(kcal: nil, proteinG: 7, carbsG: 60, fatG: 30)
        #expect(Portion.problem(per100: unknown, quantity: 100, unit: .gram, servingSize: nil) == nil)
        // 9000 kcal typed from the package: the kcal field is wrong, not the 300 g (review of Fable 5.2).
        let mistyped = NutrientsPer100(kcal: 9000, proteinG: 7, carbsG: 60, fatG: 30)
        #expect(Portion.problem(per100: mistyped, quantity: 300, unit: .gram, servingSize: nil) == nil)
    }

    /// A logged entry at another amount scales from what it was logged with, so a product changed since does not change
    /// it (UNFORGET A6); a macro the product did not know stays unknown, and both are kept to one decimal.
    @Test func aLoggedEntryScalesFromWhatItWasLoggedWith() {
        let logged = Nutrients(kcal: 120.6, proteinG: 2.1, carbsG: nil, fatG: 3)
        #expect(Portion.rescaled(logged, from: 30, to: 60) == Nutrients(kcal: 241.2, proteinG: 4.2, carbsG: nil, fatG: 6))
        #expect(Portion.rescaled(logged, from: 30, to: 30) == logged)
        #expect(Portion.rescaled(logged, from: 30, to: 10.04) == Nutrients(kcal: 40.2, proteinG: 0.7, carbsG: nil, fatG: 1))
        #expect(Portion.rescaled(logged, from: 30, to: nil) == nil)
    }

    /// The same limits as a new portion: an amount the row cannot hold is said, not sent.
    @Test func aLoggedEntrySaysWhyItCannotTakeAnAmount() {
        let chocolate = Nutrients(kcal: 540, proteinG: 7, carbsG: 57, fatG: 31)
        #expect(Portion.rescaled(chocolate, from: 100, to: 0.04) == nil)
        #expect(Portion.rescaleProblem(chocolate, from: 100, to: 0.04) == .tooLittle)
        #expect(Portion.rescaled(chocolate, from: 100, to: 3700) != nil)
        #expect(Portion.rescaled(chocolate, from: 100, to: 3800) == nil)
        #expect(Portion.rescaleProblem(chocolate, from: 100, to: 3800) == .tooMuch)
        let water = Nutrients(kcal: 0, proteinG: 0, carbsG: 0, fatG: 0)
        #expect(Portion.rescaled(water, from: 250, to: 10_000) != nil)
        #expect(Portion.rescaleProblem(water, from: 250, to: 10_001) == .tooMuch)
        #expect(Portion.rescaleProblem(chocolate, from: 100, to: 250) == nil)
        #expect(Portion.rescaleProblem(chocolate, from: 100, to: nil) == nil)
    }

    /// The same meal again comes from the latest day before that had it, six days back at most, so never a day with the
    /// same weekday as the one shown (UNFORGET A7, review of Fable 5.2 on PR #77).
    @Test func theSameMealAgainComesFromTheLatestDayThatHadIt() throws {
        let today = try #require(Day(year: 2026, month: 11, day: 28))
        let logged: [(day: Day, meal: MealSlot)] = [
            (today.adding(-3), .breakfast), (today.adding(-1), .lunch), (today.adding(-2), .breakfast),
            (today.adding(-6), .snack), (today.adding(-7), .dinner),
        ]
        #expect(FoodLog.againDay(for: .breakfast, before: today, logged: logged) == today.adding(-2))
        #expect(FoodLog.againDay(for: .lunch, before: today, logged: logged) == today.adding(-1))
        #expect(FoodLog.againDay(for: .snack, before: today, logged: logged) == today.adding(-6))
        #expect(FoodLog.againDay(for: .dinner, before: today, logged: logged) == nil)
        #expect(FoodLog.againDay(for: .dinner, before: today.adding(-1), logged: logged) == today.adding(-7))
    }

    /// A meal the shown day already has is not offered again: one tap would log it twice (review of Fable 5.2 on PR #77).
    @Test func aMealTheDayAlreadyHasIsNotOfferedAgain() throws {
        let today = try #require(Day(year: 2026, month: 11, day: 28))
        let logged: [(day: Day, meal: MealSlot)] = [(today.adding(-1), .breakfast), (today, .breakfast), (today.adding(-1), .lunch)]
        #expect(FoodLog.againDay(for: .breakfast, before: today, logged: logged) == nil)
        #expect(FoodLog.againDay(for: .lunch, before: today, logged: logged) == today.adding(-1))
    }

    @Test func withoutKcalThePackageValueDecides() {
        let preview = Nutrients(kcal: 100, proteinG: nil, carbsG: nil, fatG: nil)
        #expect(!Portion.canSave(preview: nil, needsKcal: false, kcalOnPackage: nil))
        #expect(Portion.canSave(preview: preview, needsKcal: false, kcalOnPackage: nil))
        #expect(!Portion.canSave(preview: preview, needsKcal: true, kcalOnPackage: nil))
        #expect(!Portion.canSave(preview: preview, needsKcal: true, kcalOnPackage: 950))
        #expect(Portion.canSave(preview: preview, needsKcal: true, kcalOnPackage: 250))
    }

    /// AddProductTests in the app: " Oma's appeltaart " from Bakkerij Jansen.
    func draft(gtin: String = "8712100849084") -> OwnProductDraft {
        OwnProductDraft(name: " Oma's appeltaart ", brand: "Bakkerij Jansen", gtin: gtin, kcal: 280.44, protein: 3.2, carbs: 38, servingSize: 120)
    }

    @Test func ownProductRoundsAsTheDatabaseStores() throws {
        let fields = try #require(draft().validated())
        #expect(fields.name == "Oma's appeltaart")
        #expect(fields.brand == "Bakkerij Jansen")
        #expect(fields.gtin == "8712100849084")
        #expect(fields.quantityUnit == "g")
        #expect(fields.kcal100 == 280.4)
        #expect(fields.fat100 == nil)
        #expect(fields.servingSize == 120)
        #expect(fields.searchName == "oma's appeltaart bakkerij jansen")
    }

    /// `products.serving_size` keeps two decimals, above 0 and below 100 000: checked as it is stored.
    @Test func aServingSizeIsCheckedAsTheDatabaseStoresIt() {
        var tiny = draft()
        tiny.servingSize = 0.004
        #expect(tiny.validated() == nil)
        var large = draft()
        large.servingSize = 99_999.996
        #expect(large.validated() == nil)
        var largest = draft()
        largest.servingSize = 99_999.99
        #expect(largest.validated()?.servingSize == 99_999.99)
    }

    @Test func ownProductUsesTheDatabaseLimits() {
        #expect(draft(gtin: "").validated()?.gtin == .some(nil))
        #expect(draft(gtin: "8712100849085").validated() == nil)
        #expect(draft(gtin: "036000291452").validated()?.gtin == "0036000291452")
        var tooMuch = draft()
        tooMuch.kcal = 950
        #expect(tooMuch.validated() == nil)
        var tooMuchProtein = draft()
        tooMuchProtein.protein = 120
        #expect(tooMuchProtein.validated() == nil)
        var noName = draft()
        noName.name = "  "
        #expect(noName.validated() == nil)
    }

    @Test func aSearchKeyIsEachWordOnce() {
        #expect(FoodLog.searchWords("halfvolle  melk melk") == ["halfvolle", "melk"])
        #expect(FoodLog.searchWords("   ") == [])
        // The plain space only, as the server splits (review of Fable 5.2): a no-break space stays inside the word.
        #expect(FoodLog.searchWords("melk\u{00A0}halfvolle") == ["melk\u{00A0}halfvolle"])
    }

    /// NEVO turns names around ("Melk halfvolle"): every word counts, in any order.
    @Test func aSearchFindsEveryWordInAnyOrder() {
        let names = ["melk halfvolle milk semi-skimmed", "yoghurt halfvol", "melkchocolade puur"]
        #expect(FoodLog.bestMatches(names, key: "halfvolle melk", searchName: { $0 }, isVerified: { _ in true })
            == ["melk halfvolle milk semi-skimmed"])
        #expect(FoodLog.bestMatches(names, key: "  ", searchName: { $0 }, isVerified: { _ in true }).isEmpty)
    }

    /// The same order as public.search_products (supabase/search-products.sql): the word itself first, then a name that
    /// starts with it, then one where a word starts with it, then NEVO and other checked products, then the shortest.
    @Test func theBestMatchComesFirst() {
        struct Item { let name: String; let verified: Bool }
        let items = [
            Item(name: "aardappelen rauw potatoes raw", verified: true),
            Item(name: "taart appel- v zandtaartdeeg", verified: true),
            Item(name: "appelmoes blik/glas apple sauce", verified: true),
            Item(name: "appel elstar", verified: false),
            Item(name: "appel z schil gem apple without skin average", verified: true),
        ]
        #expect(FoodLog.bestMatches(items, key: "appel", searchName: \.name, isVerified: \.verified).map(\.name) == [
            "appel z schil gem apple without skin average",
            "appel elstar",
            "appelmoes blik/glas apple sauce",
            "taart appel- v zandtaartdeeg",
            "aardappelen rauw potatoes raw",
        ])
    }
}
