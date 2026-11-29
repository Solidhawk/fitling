import Foundation
import SwiftData
import Testing
import UIKit
import FitlingCore
@testable import Fitling

@MainActor
struct FoodFixture {
    let container: ModelContainer
    let userID = UUID()
    /// 2026-11-18, 11:06 UTC.
    let now = Date(timeIntervalSince1970: 1_795_000_000)
    let source = FakeProductSource()
    let search = FakeProductSearch()
    let openFoodFacts = FakeOpenFoodFactsSearch()
    let sharing = FakeProductSharing()
    var context: ModelContext { container.mainContext }
    var today: Day { Day(now, timeZone: .gmt) }

    init() throws {
        container = try makeModelContainer(inMemory: true)
    }

    var diary: FoodDiary {
        FoodDiary(context: context, userID: userID, now: { [now] in now })
    }

    func lookup() -> ProductLookup {
        ProductLookup(context: context, source: source, now: { [now] in now })
    }

    func logViewModel(meal: MealSlot = .lunch) -> LogFoodViewModel {
        LogFoodViewModel(meal: meal, day: today, diary: diary, lookup: lookup(), search: search, openFoodFacts: openFoodFacts)
    }

    func portion(_ product: Product, meal: MealSlot = .lunch) -> PortionViewModel {
        PortionViewModel(product: product, diary: diary, meal: meal, day: today, languages: ["nl"])
    }

    @discardableResult
    func product(_ name: String, kcal: Double? = 250, protein: Double? = 10, carbs: Double? = 40, fat: Double? = 5, serving: Double? = nil, gtin: String? = nil) -> Product {
        let product = Product(id: UUID(), ownerID: nil, source: "off", name: LocalizedText(["nl": name]), quantityUnit: "g", updatedAt: now)
        product.kcal100 = kcal
        product.protein100 = protein
        product.carbs100 = carbs
        product.fat100 = fat
        product.servingSize = serving
        product.gtin = gtin
        product.searchName = FoodDiary.searchKey(name)
        product.fetchedAt = now
        product.needsPush = false
        context.insert(product)
        try? context.save()
        return product
    }

    func profile(kcal: Int = 2760, countsWorkouts: Bool = false) -> UserProfile {
        let body = BodyProfile(birthDay: Day(year: 1996, month: 1, day: 10)!, sex: .male, heightCm: 180, weightKg: 80, activityLevel: .moderate, goal: .maintain)
        let profile = UserProfile(
            id: userID, healthConsentAt: now, healthConsentVersion: 1, body: body,
            targets: NutritionTargets(kcal: kcal, proteinG: 128, carbsG: 389, fatG: 77), targetsAreManual: false, updatedAt: now
        )
        profile.countsWorkoutEnergy = countsWorkouts
        context.insert(profile)
        try? context.save()
        return profile
    }

    func dayViewModel(_ profile: UserProfile) -> DayViewModel {
        DayViewModel(profile: profile, context: context, timeZone: .gmt, now: { [now] in now })
    }
}

// MARK: - 2.5 Scannen

@MainActor
@Suite struct ScanTests {
    let fixture: FoodFixture
    init() throws { fixture = try FoodFixture() }

    @Test func scanOfAKnownProductOpensTheLogSheet() async {
        let product = fixture.product("Pindakaas", gtin: "8712100849084")
        let viewModel = fixture.logViewModel()
        await viewModel.handleScan("8712100849084")
        #expect(viewModel.scanOutcome == .product(product.id))
    }

    @Test func scanOfAnUnknownProductOffersToAddIt() async {
        let viewModel = fixture.logViewModel()
        await viewModel.handleScan("4006381333931")
        #expect(viewModel.scanOutcome == .unknown(gtin: "4006381333931"))
    }

    @Test func misreadIsIgnored() async {
        let viewModel = fixture.logViewModel()
        await viewModel.handleScan("4006381333932")
        #expect(viewModel.scanOutcome == nil)
        #expect(fixture.source.calls.isEmpty)
    }

    @Test func scanWhileOfflineKeepsTheBarcode() async {
        fixture.source.isOffline = true
        let viewModel = fixture.logViewModel()
        await viewModel.handleScan("4006381333931")
        #expect(viewModel.scanOutcome == .unavailable(gtin: "4006381333931"))
    }
}

// MARK: - 2.6 Loggen

@MainActor
@Suite struct LoggingTests {
    let fixture: FoodFixture
    init() throws { fixture = try FoodFixture() }

    /// A recipe is logged straight from the log sheet: its values per serving times the servings, under its title, as
    /// servings, with the recipe it came from; more servings than a row can hold are said and not logged (UNFORGET A7).
    @Test func aRecipeIsLoggedDirectly() throws {
        let recipe = Recipe(
            id: UUID(), ownerID: nil, title: LocalizedText(["nl": "Pasta pesto"]), servings: 2, cookMinutes: 20,
            kcalPerServing: 620, proteinGPerServing: 21, carbsGPerServing: 80, fatGPerServing: 24.5, mealSlots: [.dinner],
            updatedAt: fixture.now
        )
        fixture.context.insert(recipe)
        let portion = RecipePortionViewModel(recipe: recipe, diary: fixture.diary, meal: .dinner, day: fixture.today, languages: ["nl"])
        #expect(portion.title == "Pasta pesto")
        #expect(portion.servings == 1)
        portion.servings = 1.5
        #expect(portion.preview?.kcal == 930)

        let entry = try #require(portion.save())
        #expect(entry.recipeID == recipe.id)
        #expect(entry.productID == nil)
        #expect(entry.name == "Pasta pesto")
        #expect(entry.quantity == 1.5)
        #expect(entry.quantityUnit == "serving")
        #expect(entry.meal == "dinner")
        #expect(entry.fatG == 36.8)
        #expect(entry.needsPush)

        portion.servings = 40
        #expect(portion.problem == .tooMuch)
        #expect(portion.save() == nil)
    }

    @Test func loggingStoresASnapshotOfNameAndValues() throws {
        let product = fixture.product("Volkorenbrood", kcal: 250, protein: 10, carbs: 40, fat: 5)
        let portion = fixture.portion(product, meal: .breakfast)
        portion.unit = .gram
        portion.quantity = 150
        let entry = try #require(portion.save())
        #expect(entry.name == "Volkorenbrood")
        #expect(entry.kcal == 375)
        #expect(entry.proteinG == 15)
        #expect(entry.carbsG == 60)
        #expect(entry.fatG == 7.5)
        #expect(entry.quantity == 150)
        #expect(entry.quantityUnit == "g")
        #expect(entry.meal == "breakfast")
        #expect(entry.consumedOn == fixture.today.isoString)
        #expect(entry.productID == product.id)
        #expect(entry.needsPush)
    }

    /// The same meal as on an earlier day comes back with one tap: what was eaten then, as it was then, logged again
    /// today in the same order; another meal or a day more than a week back does not (UNFORGET A7).
    @Test func aMealIsLoggedAgainAsItWasThen() throws {
        let bread = fixture.product("Brood")
        let cheese = fixture.product("Kaas")
        let earlier = FoodDiary(context: fixture.context, userID: fixture.userID, now: { [now = fixture.now] in now.addingTimeInterval(-2 * 86_400) })
        let later = FoodDiary(context: fixture.context, userID: fixture.userID, now: { [now = fixture.now] in now.addingTimeInterval(-2 * 86_400 + 60) })
        try #require(earlier.log(bread, quantity: 70, unit: .gram, meal: .breakfast, on: fixture.today.adding(-2), languages: ["nl"]))
        try #require(later.log(cheese, quantity: 20, unit: .gram, meal: .breakfast, on: fixture.today.adding(-2), languages: ["nl"]))
        bread.kcal100 = 999

        let viewModel = fixture.logViewModel(meal: .breakfast)
        let again = try #require(viewModel.again)
        // Worked out before #expect: a closure inside it counts as one that can throw (Swift 6).
        let names = again.entries.map(\.name)
        #expect(again.day == fixture.today.adding(-2))
        #expect(names == ["Brood", "Kaas"])
        #expect(again.kcal == 225)
        viewModel.logAgain()

        let logged = fixture.diary.entries(on: fixture.today)
        let loggedNames = logged.map(\.name)
        let loggedKcal = logged.map(\.kcal)
        let asBreakfastToSend = logged.filter { $0.meal == "breakfast" && $0.needsPush }.count
        #expect(loggedNames == ["Brood", "Kaas"])
        #expect(loggedKcal == [175, 50])
        #expect(asBreakfastToSend == 2)
        let dinner = fixture.logViewModel(meal: .dinner).again
        #expect(dinner == nil)
        // Logged again, breakfast is not offered once more: a second tap would log it twice.
        let twice = fixture.logViewModel(meal: .breakfast).again
        #expect(twice == nil)
    }

    @Test func editingAProductLaterDoesNotChangeOldEntries() throws {
        let product = fixture.product("Yoghurt", kcal: 60)
        let portion = fixture.portion(product)
        portion.unit = .gram
        portion.quantity = 200
        let entry = try #require(portion.save())
        product.kcal100 = 90
        product.name = LocalizedText(["nl": "Griekse yoghurt"])
        #expect(entry.kcal == 120)
        #expect(entry.name == "Yoghurt")
    }

    @Test func servingsUseTheServingSize() throws {
        let product = fixture.product("Appeltaart", kcal: 280, serving: 120)
        let portion = fixture.portion(product)
        #expect(portion.unit == .serving)
        #expect(portion.units == [.serving, .gram])
        portion.quantity = 1.5
        let entry = try #require(portion.save())
        #expect(entry.kcal == 504)
        #expect(entry.quantityUnit == "serving")
    }

    /// Save is off for an amount one entry cannot hold; the line under the amount says why.
    @Test func aPortionOutsideTheLimitsSaysWhy() {
        let product = fixture.product("Chocolade", kcal: 550, serving: 400)
        let portion = fixture.portion(product)
        portion.quantity = 10
        #expect(portion.problem == .tooMuch)
        #expect(!portion.canSave)
        portion.quantity = 1
        #expect(portion.problem == nil)
        #expect(portion.canSave)
        portion.unit = .gram
        portion.quantity = 0.04
        #expect(portion.problem == .tooLittle)
        #expect(portion.save() == nil)
    }

    @Test func productWithoutKcalAsksForIt() throws {
        let shared = fixture.product("Onbekende reep", kcal: nil, protein: 5, carbs: nil, fat: 12)
        let portion = fixture.portion(shared)
        portion.unit = .gram
        portion.quantity = 50
        #expect(portion.needsKcal)
        #expect(!portion.canSave)
        portion.kcalOnPackage = 480

        let entry = try #require(portion.save())

        #expect(entry.kcal == 240)
        #expect(entry.productID != shared.id)
        let copyID = try #require(entry.productID)
        let copy = try #require(fixture.diary.product(copyID))
        #expect(copy.ownerID == fixture.userID)
        #expect(copy.source == "user")
        #expect(copy.kcal100 == 480)
        #expect(copy.needsPush)
        #expect(shared.kcal100 == nil)
    }

    @Test func unknownMacrosAreStoredAsUnknown() throws {
        let product = fixture.product("Chips", kcal: 530, protein: nil, carbs: 50, fat: 33)
        let portion = fixture.portion(product)
        #expect(portion.hasUnknownMacros)
        portion.unit = .gram
        portion.quantity = 30
        let entry = try #require(portion.save())
        #expect(entry.proteinG == nil)
    }

    @Test func recentShowsEachProductOnce() throws {
        let bread = fixture.product("Brood")
        let cheese = fixture.product("Kaas")
        for product in [bread, cheese, bread] {
            let portion = fixture.portion(product)
            portion.unit = .gram
            portion.quantity = 50
            try #require(portion.save())
        }
        #expect(Set(fixture.diary.recentProducts().map(\.id)) == [bread.id, cheese.id])
        #expect(fixture.diary.recentProducts().count == 2)
    }

    /// What someone usually eats at a meal comes first in its log sheet: logged there on three days (review of the app
    /// by Fable 5.2, 2026-11-28). It is not under Recent as well.
    @Test func theUsualProductsOfAMealComeFirst() throws {
        let oats = fixture.product("Havermout")
        let bread = fixture.product("Brood")
        for days in 0..<3 {
            let day = fixture.today.adding(-days)
            try #require(fixture.diary.log(oats, quantity: 60, unit: .gram, meal: .breakfast, on: day, languages: ["nl"]))
            try #require(fixture.diary.log(bread, quantity: 70, unit: .gram, meal: .lunch, on: day, languages: ["nl"]))
        }
        #expect(fixture.diary.usualProducts(at: .breakfast).map(\.id) == [oats.id])
        #expect(fixture.diary.usualProducts(at: .lunch).map(\.id) == [bread.id])
        #expect(fixture.diary.usualProducts(at: .dinner).isEmpty)
        let sheet = fixture.logViewModel(meal: .breakfast)
        #expect(sheet.usual.map(\.id) == [oats.id])
        #expect(sheet.recent.map(\.id) == [bread.id])
    }

    @Test func favoritesCanBeSetAndCleared() {
        let product = fixture.product("Havermout")
        let portion = fixture.portion(product)
        portion.toggleFavorite()
        #expect(fixture.diary.favoriteProducts().map(\.id) == [product.id])
        portion.toggleFavorite()
        #expect(fixture.diary.favoriteProducts().isEmpty)
    }

    @Test func searchFindsLocalProductsFirstAndAddsOnlineOnes() async {
        let local = fixture.product("Pindakaas naturel")
        var online = local.record
        online.id = UUID()
        online.name = LocalizedText(["nl": "Pindakaas crunchy"])
        online.searchName = "pindakaas crunchy"
        fixture.search.records = [online, local.record]
        let viewModel = fixture.logViewModel()
        viewModel.query = "Pindakáas"

        await viewModel.runSearch()

        #expect(viewModel.localResults.map(\.id) == [local.id])
        #expect(viewModel.onlineResults.map(\.id) == [online.id])
        #expect(fixture.search.terms == ["pindakaas"])
        #expect(fixture.diary.product(online.id) != nil)
    }

    @Test func aShortQueryStaysOnTheDevice() async {
        let viewModel = fixture.logViewModel()
        viewModel.query = "p"
        await viewModel.runSearch()
        #expect(fixture.search.terms.isEmpty)
        #expect(viewModel.asksToTypeMore)
    }

    /// "ei" and "ui" are foods: two letters search all products (UNFORGET A2).
    @Test func twoLettersSearchAllProducts() async {
        let viewModel = fixture.logViewModel()
        viewModel.query = "Ei"
        await viewModel.runSearch()
        #expect(fixture.search.terms == ["ei"])
        #expect(!viewModel.asksToTypeMore)
    }

    /// What Fitling does not have yet comes from Open Food Facts, asked with the term as typed; a product the list
    /// already shows (the same barcode) is not shown twice.
    @Test func searchAddsOpenFoodFactsWithoutWhatIsShown() async {
        let local = fixture.product("Pindakaas naturel", gtin: "8718452837519")
        fixture.openFoodFacts.hits = [
            OpenFoodFactsHit(gtin: "8718452837519", name: LocalizedText(["nl": "Pindakaas naturel"]), brand: "Jumbo", imageURL: nil),
            OpenFoodFactsHit(gtin: "96385074", name: LocalizedText(["nl": "Pindakaas crunchy"]), brand: "Calvé", imageURL: nil),
        ]
        let viewModel = fixture.logViewModel()
        viewModel.query = " Pindakáas "

        await viewModel.runSearch()

        #expect(viewModel.localResults.map(\.id) == [local.id])
        #expect(viewModel.openFoodFactsResults.map(\.gtin) == ["96385074"])
        #expect(fixture.openFoodFacts.queries == ["Pindakáas"])
        #expect(!viewModel.openFoodFactsFailed)
    }

    /// One letter stays on the device, for Open Food Facts too.
    @Test func oneLetterDoesNotAskOpenFoodFacts() async {
        let viewModel = fixture.logViewModel()
        viewModel.query = "p"
        await viewModel.runSearch()
        #expect(fixture.openFoodFacts.queries.isEmpty)
        #expect(viewModel.openFoodFactsResults.isEmpty)
    }

    /// Open Food Facts unavailable: the other results stay, and the list says why there are no more.
    @Test func openFoodFactsUnavailableIsSaid() async {
        let product = fixture.product("Rijstwafel")
        fixture.search.records = [product.record]
        fixture.openFoodFacts.error = RemoteStoreError.network
        let viewModel = fixture.logViewModel()
        viewModel.query = "rijstwafel"

        await viewModel.runSearch()

        #expect(viewModel.localResults.map(\.id) == [product.id])
        #expect(viewModel.openFoodFactsResults.isEmpty)
        #expect(viewModel.openFoodFactsFailed)
    }

    /// Typing on cancels the search and its request to Open Food Facts: that is no failure to tell (review of Fable
    /// 5.2 on PR #91).
    @Test func anInterruptedSearchIsNoFailure() async {
        fixture.openFoodFacts.waitsUntilCancelled = true
        let viewModel = fixture.logViewModel()
        viewModel.query = "pindakaas"
        let search = Task { await viewModel.runSearch() }
        search.cancel()
        await search.value
        #expect(fixture.openFoodFacts.queries == ["pindakaas"])
        #expect(!viewModel.openFoodFactsFailed)
    }

    /// A hit is looked up as a scanned barcode: the product sheet opens once the server has it.
    @Test func aHitFromOpenFoodFactsIsLookedUpAsAScan() async {
        var record = fixture.product("Pindakaas crunchy").record
        record.id = UUID()
        record.gtin = "96385074"
        fixture.source.products["96385074"] = record
        let hit = OpenFoodFactsHit(gtin: "96385074", name: LocalizedText(["nl": "Pindakaas crunchy"]), brand: nil, imageURL: nil)
        let viewModel = fixture.logViewModel()

        await viewModel.choose(hit)

        #expect(fixture.source.calls == ["96385074"])
        #expect(viewModel.scanOutcome == .product(record.id))
        #expect(viewModel.lookingUpGtin == nil)
    }

    /// A typed code that is no barcode says so and asks nothing; a misread from the camera stays silent (A3).
    @Test func aTypedCodeThatIsNoBarcodeSaysSo() async {
        let viewModel = fixture.logViewModel()
        await viewModel.handleTyped("12345")
        #expect(viewModel.typedCodeIsInvalid)
        #expect(fixture.source.calls.isEmpty)
        await viewModel.handleTyped("4006381333931")
        #expect(!viewModel.typedCodeIsInvalid)
        #expect(fixture.source.calls == ["4006381333931"])
    }

    /// The message about a wrong code goes once the code changes, the camera reads one, or the sheet opens again
    /// (review of Fable 5.2 on PR #71).
    @Test func theMessageAboutAWrongCodeDoesNotStay() async {
        let viewModel = fixture.logViewModel()
        await viewModel.handleTyped("12345")
        viewModel.typedCodeChanged()
        #expect(!viewModel.typedCodeIsInvalid)
        await viewModel.handleTyped("12345")
        await viewModel.handleScan("4006381333931")
        #expect(!viewModel.typedCodeIsInvalid)
    }

    /// NEVO turns names around ("Melk halfvolle"): every word counts, in any order, and the best match comes first,
    /// in the order of FoodLog.bestMatches and the server.
    @Test func theDeviceFindsEveryWordInAnyOrderBestFirst() {
        let potatoes = fixture.product("Aardappelen rauw")
        let apple = fixture.product("Appel z schil gem")
        let sauce = fixture.product("Appelmoes blik/glas")
        let milk = fixture.product("Melk halfvolle")
        #expect(fixture.diary.searchLocally("appel").map(\.id) == [apple.id, sauce.id, potatoes.id])
        #expect(fixture.diary.searchLocally("halfvolle melk").map(\.id) == [milk.id])
    }
}

// MARK: - 2.8 Zelf een product toevoegen

@MainActor
@Suite struct AddProductTests {
    let fixture: FoodFixture
    init() throws { fixture = try FoodFixture() }

    func filledIn(gtin: String? = "8712100849084") -> AddProductViewModel {
        let viewModel = AddProductViewModel(diary: fixture.diary, gtin: gtin, sharing: fixture.sharing)
        viewModel.name = " Oma's appeltaart "
        viewModel.brand = "Bakkerij Jansen"
        viewModel.kcal = 280.44
        viewModel.protein = 3.2
        viewModel.carbs = 38
        viewModel.servingSize = 120
        return viewModel
    }

    /// A photo of the nutrition table fills what the user did not type yet, and says what to do next (TASKS 2.8).
    @Test func aLabelFillsTheEmptyFieldsAndAsksToCheck() {
        let viewModel = AddProductViewModel(diary: fixture.diary, gtin: nil, sharing: fixture.sharing)
        viewModel.protein = 10
        viewModel.useLabel(NutritionLabel.read(["Voedingswaarde per 100 g", "Energie 1569 kJ / 373 kcal", "Vetten 7,0 g", "Koolhydraten 62 g", "Eiwitten 9,2 g"]))
        #expect(viewModel.kcal == 373)
        #expect(viewModel.fat == 7)
        #expect(viewModel.carbs == 62)
        #expect(viewModel.protein == 10)
        #expect(viewModel.labelNote == .read)

        viewModel.useLabel(NutritionLabel.read(["Energie 373 kcal", "Vet 700 g"]))
        #expect(viewModel.labelNote == .check)
        viewModel.useLabel(NutritionLabel.read(["Ingrediënten: havermout, suiker"]))
        #expect(viewModel.labelNote == .nothing)
    }

    /// A blurry first photo, a sharp second one: the second replaces what the first put there, not what the user typed.
    @Test func aSecondPhotoReplacesWhatTheFirstPutThere() {
        let viewModel = AddProductViewModel(diary: fixture.diary, gtin: nil, sharing: fixture.sharing)
        viewModel.useLabel(NutritionLabel.read(["Voedingswaarde per 100 ml", "Energie 300 kcal", "Vetten 7 g", "Koolhydraten 6 g"]))
        #expect(viewModel.isMillilitre)
        viewModel.fat = 8
        viewModel.useLabel(NutritionLabel.read(["Voedingswaarde per 100 g", "Energie 1569 kJ / 373 kcal", "Vetten 7,5 g", "Koolhydraten 62 g"]))
        #expect(viewModel.kcal == 373)
        #expect(viewModel.carbs == 62)
        #expect(viewModel.fat == 8)
        #expect(viewModel.isMillilitre == false)
        #expect(viewModel.labelNote == .read)
    }

    @Test func aPhotoThatCannotBeOpenedSaysSo() async {
        let viewModel = AddProductViewModel(diary: fixture.diary, gtin: nil, sharing: fixture.sharing)
        await viewModel.readLabel { nil }
        #expect(viewModel.labelNote == .unreadable)
        await viewModel.readLabel { Data("no photo".utf8) }
        #expect(viewModel.labelNote == .unreadable)
        #expect(viewModel.isReadingLabel == false)
    }

    /// A line photographed at an angle: its height along its own side, not the much taller box around it.
    @Test func aTiltedPieceKeepsItsOwnHeightAndSlope() {
        // Vision's corners, from the bottom left: a line 0.4 wide and 0.03 high, rising 0.02 to the right.
        let piece = LabelReader.piece(
            "Vetten 7,0 g", topLeft: CGPoint(x: 0.1, y: 0.73), topRight: CGPoint(x: 0.5, y: 0.75),
            bottomLeft: CGPoint(x: 0.1, y: 0.70), bottomRight: CGPoint(x: 0.5, y: 0.72)
        )
        #expect(abs(piece.height - 0.03) < 0.0001)
        #expect(abs(piece.x - 0.3) < 0.0001)
        #expect(abs(piece.y - 0.275) < 0.0001)
        // Rising to the right is up per width: negative, measured down from the top.
        #expect(abs(piece.slope - -0.05) < 0.0001)
    }

    /// A table as a package prints it, in two columns, drawn at one pixel per point.
    func table(turn degrees: CGFloat = 0) -> UIImage {
        let rows = [
            ("Voedingswaarde", "per 100 g"), ("Energie", "1569 kJ / 373 kcal"), ("Vetten", "7,0 g"),
            ("Koolhydraten", "62 g"), ("Eiwitten", "9,2 g"), ("Zout", "0,48 g"),
        ]
        let size = CGSize(width: 1400, height: 240 + 110 * rows.count)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            context.cgContext.translateBy(x: size.width / 2, y: size.height / 2)
            context.cgContext.rotate(by: degrees * .pi / 180)
            context.cgContext.translateBy(x: -size.width / 2, y: -size.height / 2)
            let font = UIFont.systemFont(ofSize: 56, weight: .medium)
            for (index, row) in rows.enumerated() {
                let y = 120 + CGFloat(index) * 110
                (row.0 as NSString).draw(at: CGPoint(x: 100, y: y), withAttributes: [.font: font, .foregroundColor: UIColor.black])
                (row.1 as NSString).draw(at: CGPoint(x: 680, y: y), withAttributes: [.font: font, .foregroundColor: UIColor.black])
            }
        }
    }

    func expectTheTable(_ photo: Data) throws {
        let label = try #require(LabelReader.read(photo))
        #expect(label.kcal == 373)
        #expect(label.fat == 7)
        #expect(label.carbs == 62)
        #expect(label.protein == 9.2)
    }

    /// Read by Vision on the simulator as on an iPhone.
    @Test func visionReadsATableFromAPhoto() throws {
        try expectTheTable(try #require(table().jpegData(compressionQuality: 0.9)))
    }

    /// An iPhone stores a portrait photo turned on its side, with the turn written in the file.
    @Test func visionReadsAPhotoStoredOnItsSide() throws {
        let upright = try #require(table().cgImage)
        let width = CGFloat(upright.width)
        let height = CGFloat(upright.height)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        // The pixels a quarter turn to the left; the file says to turn them right to show them.
        let stored = UIGraphicsImageRenderer(size: CGSize(width: height, height: width), format: format).image { context in
            context.cgContext.translateBy(x: 0, y: width)
            context.cgContext.rotate(by: -.pi / 2)
            UIImage(cgImage: upright).draw(in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        let turned = try #require(stored.cgImage)
        let photo = try #require(UIImage(cgImage: turned, scale: 1, orientation: .right).jpegData(compressionQuality: 0.9))
        try expectTheTable(photo)
    }

    /// Held at a slight angle, as in a shop.
    @Test func visionReadsATiltedPhoto() throws {
        try expectTheTable(try #require(table(turn: 5).jpegData(compressionQuality: 0.9)))
    }

    @Test func savesAPrivateProductThatSyncs() async throws {
        let product = try #require(await filledIn().save())
        #expect(product.ownerID == fixture.userID)
        #expect(product.source == "user")
        #expect(product.gtin == "8712100849084")
        #expect(product.kcal100 == 280.4)
        #expect(product.fat100 == nil)
        #expect(product.servingSize == 120)
        #expect(product.searchName == "oma's appeltaart bakkerij jansen")
        #expect(product.needsPush)
        #expect(product.name.values.values.first == "Oma's appeltaart")
    }

    @Test func aBarcodeIsOptionalButMustBeValid() async {
        let viewModel = filledIn(gtin: nil)
        #expect(viewModel.canSave)
        viewModel.gtin = "8712100849085"
        #expect(!viewModel.canSave)
        viewModel.gtin = "036000291452"
        #expect(await viewModel.save()?.gtin == "0036000291452")
    }

    @Test func valuesOutsideTheDatabaseLimitsBlock() {
        let viewModel = filledIn()
        viewModel.kcal = 950
        #expect(!viewModel.canSave)
        viewModel.kcal = 300
        viewModel.protein = 120
        #expect(!viewModel.canSave)
        viewModel.protein = 3
        viewModel.name = "  "
        #expect(!viewModel.canSave)
    }

    /// Shared with everyone for its barcode (TASKS 2.8, UNFORGET S14): the fields go to submit-product first, and only
    /// then is the private copy saved, so a share that fails leaves nothing half done.
    @Test func sharingSendsTheProductAndKeepsAPrivateCopy() async throws {
        let viewModel = filledIn()
        #expect(viewModel.canShare)
        viewModel.shares = true
        let product = try #require(await viewModel.save())
        #expect(product.ownerID == fixture.userID)
        let sent = try #require(fixture.sharing.shared.first)
        #expect(fixture.sharing.shared.count == 1)
        #expect(sent.fields.gtin == "8712100849084")
        #expect(sent.fields.name == "Oma's appeltaart")
        #expect(sent.fields.kcal100 == 280.4)
        #expect(["nl", "en", "de"].contains(sent.language))
    }

    @Test func aShareThatFailsSavesNothingAndSaysWhy() async {
        fixture.sharing.failure = .network
        let viewModel = filledIn()
        viewModel.shares = true
        #expect(await viewModel.save() == nil)
        #expect(viewModel.shareFailure == .network)
        #expect(fixture.diary.searchLocally("appeltaart").isEmpty)
    }

    /// Without a connection the reason says that switching sharing off still saves; switching it off takes the reason
    /// away (review of Fable 5.2 on PR #69).
    @Test func switchingSharingOffTakesTheReasonAway() async {
        fixture.sharing.failure = .network
        let viewModel = filledIn()
        viewModel.shares = true
        #expect(await viewModel.save() == nil)
        #expect(viewModel.shareFailure == .network)
        #expect(viewModel.shareFailureKey == "product.share.offline")
        viewModel.shares = false
        #expect(viewModel.shareFailure == nil)
        #expect(await viewModel.save() != nil)
    }

    /// The switch goes off with the barcode, so another barcode does not come back already shared.
    @Test func theShareSwitchGoesOffWithTheBarcode() {
        let viewModel = filledIn()
        viewModel.shares = true
        viewModel.gtin = ""
        #expect(!viewModel.shares)
    }

    @Test func withoutABarcodeThereIsNothingToShare() async {
        let viewModel = filledIn(gtin: nil)
        #expect(!viewModel.canShare)
        viewModel.shares = true
        #expect(await viewModel.save() != nil)
        #expect(fixture.sharing.shared.isEmpty)
    }

    /// A shared row from a user was never checked by us: the portion asks to compare it with the package
    /// (ARCHITECTURE §5, step 3).
    @Test func aProductSharedByAnotherUserAsksToCheckItsValues() {
        let shared = fixture.product("Oma's appeltaart")
        shared.source = "user"
        #expect(fixture.portion(shared).asksToCheckValues)
        #expect(!fixture.portion(fixture.product("Volkorenbrood")).asksToCheckValues)
        let own = fixture.product("Eigen kwark")
        own.source = "user"
        own.ownerID = fixture.userID
        #expect(!fixture.portion(own).asksToCheckValues)
    }
}

// MARK: - 2.7 Dagoverzicht

@MainActor
@Suite struct DayOverviewTests {
    let fixture: FoodFixture
    init() throws { fixture = try FoodFixture() }

    /// Open since the evening: past midnight the screen moves on, so breakfast does not land on yesterday (UNFORGET S40).
    @Test func todayMovesOnWithTheDate() {
        let clock = TestClock(fixture.now)
        let viewModel = DayViewModel(profile: fixture.profile(), context: fixture.context, timeZone: .gmt, now: { clock.now })
        clock.now = clock.now.addingTimeInterval(86_400)
        #expect(viewModel.dateChanged())
        #expect(viewModel.day == fixture.today.adding(1))
        #expect(viewModel.isToday)
    }

    @Test func backToTodayFollowsTheDateAgain() {
        let clock = TestClock(fixture.now)
        let viewModel = DayViewModel(profile: fixture.profile(), context: fixture.context, timeZone: .gmt, now: { clock.now })
        viewModel.show(fixture.today.adding(-1))
        viewModel.show(fixture.today)
        clock.now = clock.now.addingTimeInterval(86_400)
        #expect(viewModel.dateChanged())
        #expect(viewModel.isToday)
    }

    @Test func aDayLookedBackAtStaysWhenTheDateMovesOn() {
        let clock = TestClock(fixture.now)
        let viewModel = DayViewModel(profile: fixture.profile(), context: fixture.context, timeZone: .gmt, now: { clock.now })
        viewModel.show(fixture.today.adding(-1))
        clock.now = clock.now.addingTimeInterval(86_400)
        #expect(viewModel.dateChanged() == false)
        #expect(viewModel.day == fixture.today.adding(-1))
    }

    @Test func usesTheTargetsThatAppliedOnThatDay() {
        let profile = fixture.profile(kcal: 2500)
        let targets = { (kcal: Int) in NutritionTargets(kcal: kcal, proteinG: 128, carbsG: 300, fatG: 70) }
        fixture.context.insert(TargetPeriod(id: UUID(), userID: fixture.userID, effectiveOn: fixture.today.adding(-10), targets: targets(2000), updatedAt: fixture.now))
        fixture.context.insert(TargetPeriod(id: UUID(), userID: fixture.userID, effectiveOn: fixture.today.adding(-2), targets: targets(2500), updatedAt: fixture.now))
        let viewModel = fixture.dayViewModel(profile)

        #expect(viewModel.targets.kcal == 2500)
        viewModel.show(fixture.today.adding(-5))
        #expect(viewModel.targets.kcal == 2000)
        viewModel.show(fixture.today.adding(-20))
        #expect(viewModel.targets.kcal == 2500)
    }

    @Test func reportsUnknownMacros() throws {
        let profile = fixture.profile()
        for (name, protein) in [("Chips", nil), ("Kwark", 10.0)] as [(String, Double?)] {
            let portion = fixture.portion(fixture.product(name, protein: protein))
            portion.unit = .gram
            portion.quantity = 100
            try #require(portion.save())
        }
        let viewModel = fixture.dayViewModel(profile)
        #expect(viewModel.totals.entryCount == 2)
        #expect(viewModel.totals.unknownProtein == 1)
        #expect(viewModel.totals.proteinG == 10)
        #expect(viewModel.totals.kcal == 500)
    }

    @Test func waterAddsUp() {
        let viewModel = fixture.dayViewModel(fixture.profile())
        viewModel.addGlass()
        viewModel.addGlass()
        #expect(viewModel.waterMl == 500)
    }

    @Test func mealsAreKeptApartAndDeletedEntriesDisappear() throws {
        let profile = fixture.profile()
        let breakfast = fixture.portion(fixture.product("Brood"), meal: .breakfast)
        breakfast.unit = .gram
        breakfast.quantity = 100
        let entry = try #require(breakfast.save())
        let dinner = fixture.portion(fixture.product("Pasta"), meal: .dinner)
        dinner.unit = .gram
        dinner.quantity = 200
        try #require(dinner.save())
        let viewModel = fixture.dayViewModel(profile)
        #expect(viewModel.kcal(of: .breakfast) == 250)
        #expect(viewModel.kcal(of: .dinner) == 500)

        viewModel.delete(entry)

        #expect(viewModel.kcal(of: .breakfast) == 0)
        #expect(entry.deletedAt != nil)
        #expect(entry.needsPush)
    }

    /// A logged entry takes another amount and meal. What it holds scales from what it was logged with, not from the
    /// product as it is now, and the change goes to the server (UNFORGET A6).
    @Test func aLoggedEntryCanBeChanged() throws {
        let profile = fixture.profile()
        let product = fixture.product("Brood")
        let portion = fixture.portion(product, meal: .breakfast)
        portion.unit = .gram
        portion.quantity = 100
        let entry = try #require(portion.save())
        entry.needsPush = false
        product.kcal100 = 999

        let edit = EntryEditViewModel(entry: entry, diary: fixture.diary)
        #expect(edit.quantity == 100)
        #expect(edit.meal == .breakfast)
        edit.quantity = 150
        edit.meal = .lunch
        #expect(edit.preview?.kcal == 375)
        #expect(edit.problem == nil)
        #expect(edit.save())

        let viewModel = fixture.dayViewModel(profile)
        #expect(viewModel.kcal(of: .breakfast) == 0)
        #expect(viewModel.kcal(of: .lunch) == 375)
        #expect(entry.quantity == 150)
        #expect(entry.proteinG == 15)
        #expect(entry.fatG == 7.5)
        #expect(entry.needsPush)
    }

    /// An entry deleted while its form is open (a sync brought the deletion from another device) is not written to: the
    /// form keeps what it showed, and Save writes nothing (review of Fable 5.2 on PR #76).
    @Test func anEntryGoneWhileItIsEditedIsNotWritten() throws {
        let portion = fixture.portion(fixture.product("Brood"))
        portion.unit = .gram
        portion.quantity = 100
        let entry = try #require(portion.save())
        let edit = EntryEditViewModel(entry: entry, diary: fixture.diary)
        fixture.context.delete(entry)
        try fixture.context.save()

        edit.quantity = 150
        #expect(edit.name == "Brood")
        #expect(edit.preview?.kcal == 375)
        #expect(!edit.save())
        let left = try fixture.context.fetchCount(FetchDescriptor<FoodEntry>())
        #expect(left == 0)
    }

    /// An amount the row cannot hold is said and not saved, as for a new portion.
    @Test func aChangedEntryTheDatabaseWouldRefuseIsNotSaved() throws {
        let portion = fixture.portion(fixture.product("Brood"))
        portion.unit = .gram
        portion.quantity = 100
        let entry = try #require(portion.save())
        let edit = EntryEditViewModel(entry: entry, diary: fixture.diary)
        edit.quantity = 0.04
        #expect(edit.problem == .tooLittle)
        #expect(!edit.canSave)
        #expect(!edit.save())
        #expect(entry.quantity == 100)
        edit.quantity = nil
        #expect(edit.problem == nil)
        #expect(!edit.canSave)
    }

    /// The last glass of the day comes off; another day keeps its water, and nothing is taken from an empty day.
    @Test func theLastGlassCanBeTakenBack() throws {
        let viewModel = fixture.dayViewModel(fixture.profile())
        #expect(!viewModel.canRemoveGlass)
        viewModel.show(fixture.today.adding(-1))
        viewModel.addGlass()
        viewModel.show(fixture.today)
        viewModel.addGlass()
        viewModel.addGlass()
        #expect(viewModel.canRemoveGlass)

        viewModel.removeGlass()
        #expect(viewModel.waterMl == 250)
        viewModel.removeGlass()
        viewModel.removeGlass()
        #expect(viewModel.waterMl == 0)
        #expect(!viewModel.canRemoveGlass)
        viewModel.show(fixture.today.adding(-1))
        #expect(viewModel.waterMl == 250)

        let glasses = try fixture.context.fetch(FetchDescriptor<WaterEntry>())
        let removed = glasses.filter { $0.deletedAt != nil }.count
        let unsent = glasses.filter(\.needsPush).count
        #expect(removed == 2)
        #expect(unsent == 3)
    }

    @Test func workoutEnergyRaisesTheTargetWhenChosen() {
        let profile = fixture.profile(kcal: 2500, countsWorkouts: true)
        fixture.context.insert(DayActivity(day: fixture.today, workoutKcal: 400, updatedAt: fixture.now))
        #expect(fixture.dayViewModel(profile).targets.kcal == 2700)
        profile.countsWorkoutEnergy = false
        #expect(fixture.dayViewModel(profile).targets.kcal == 2500)
    }

    @Test func theFutureCannotBeShown() {
        let viewModel = fixture.dayViewModel(fixture.profile())
        viewModel.show(fixture.today.adding(3))
        #expect(viewModel.day == fixture.today)
        #expect(viewModel.isToday)
    }
}

// MARK: - 2.10 Afbeeldingen

@Suite struct ProductThumbnailTests {
    @Test func thePlaceholderShowsTheFirstLetterOrDigit() {
        #expect(ProductThumbnail.initial(of: "volkorenbrood") == "V")
        #expect(ProductThumbnail.initial(of: "  'Oma's taart") == "O")
        #expect(ProductThumbnail.initial(of: "7up") == "7")
        #expect(ProductThumbnail.initial(of: "") == "–")
    }
}
