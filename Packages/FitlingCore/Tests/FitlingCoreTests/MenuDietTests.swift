import Testing
@testable import FitlingCore

/// One tap for vegetarian or vegan in the menu preferences, instead of finding the right tags to leave out (review of
/// the week menu by Fable 5.2, 2026-11-28).
@Suite struct MenuDietTests {
    @Test func theDietFollowsFromWhatIsLeftOut() {
        #expect(MenuDiet(excluding: []) == .everything)
        #expect(MenuDiet(excluding: ["meat"]) == .everything)
        #expect(MenuDiet(excluding: ["dairy"]) == .everything)
        #expect(MenuDiet(excluding: ["fish", "meat"]) == .vegetarian)
        #expect(MenuDiet(excluding: ["meat", "fish", "dairy", "gluten"]) == .vegetarian)
        #expect(MenuDiet(excluding: ["meat", "fish", "dairy", "egg", "nuts"]) == .vegan)
    }

    @Test func choosingADietKeepsWhatElseIsLeftOut() {
        #expect(MenuDiet.vegetarian.choose(from: ["gluten"]) == ["meat", "fish", "gluten"])
        #expect(MenuDiet.vegan.choose(from: ["meat", "fish", "nuts"]) == ["meat", "fish", "dairy", "egg", "nuts"])
        // Lactose-free stays lactose-free.
        #expect(MenuDiet.vegetarian.choose(from: ["dairy"]) == ["meat", "fish", "dairy"])
        #expect(MenuDiet.everything.choose(from: ["dairy"]) == ["dairy"])
    }

    @Test func leavingADietTakesBackWhatItLeftOut() {
        #expect(MenuDiet.vegetarian.choose(from: ["meat", "fish", "dairy", "egg", "soy"]) == ["meat", "fish", "soy"])
        #expect(MenuDiet.everything.choose(from: ["meat", "fish", "sesame"]) == ["sesame"])
        #expect(MenuDiet.everything.choose(from: ["meat", "fish", "dairy", "egg"]) == [])
    }

    @Test func theTagsComeInTheOrderOfThePreferences() {
        #expect(MenuDiet.vegan.choose(from: ["sesame", "gluten"]) == ["meat", "fish", "dairy", "egg", "gluten", "sesame"])
        #expect(MenuDiet.tags == ["meat", "fish", "dairy", "egg", "gluten", "nuts", "soy", "sesame"])
    }

    /// A tag this version does not know (from a newer app on another device) is not lost.
    @Test func anUnknownTagStays() {
        #expect(MenuDiet.vegetarian.choose(from: ["alcohol"]) == ["meat", "fish", "alcohol"])
    }
}
