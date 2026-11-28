/// What someone eats, as one choice for the tags a menu leaves out (`menu_preferences.excluded_tags`): vegetarian leaves
/// out meat and fish, vegan also dairy and egg. Tags outside the diet, such as gluten or nuts, stay as the user set them.
public enum MenuDiet: String, CaseIterable, Sendable, Codable {
    case everything
    case vegetarian
    case vegan

    /// The tags a menu can leave out, in the order the preferences show them.
    public static let excludableTags = ["meat", "fish", "dairy", "egg", "gluten", "nuts", "soy", "sesame"]

    /// What this diet leaves out.
    public var excludedTags: Set<String> {
        switch self {
        case .everything: []
        case .vegetarian: ["meat", "fish"]
        case .vegan: ["meat", "fish", "dairy", "egg"]
        }
    }

    /// The diet that the tags left out amount to: the strictest one they cover.
    public init(excluding tags: [String]) {
        let excluded = Set(tags)
        self = [MenuDiet.vegan, .vegetarian].first { excluded.isSuperset(of: $0.excludedTags) } ?? .everything
    }

    /// The tags left out once this diet is chosen: what the diet before it left out goes, what this one leaves out
    /// comes, and the rest stays. Leaving vegan therefore also gives back dairy and egg, even when they were left out
    /// before vegan was chosen: the preferences do not keep what came before, and the toggles show the result.
    public func choose(from tags: [String]) -> [String] {
        Self.ordered(Set(tags).subtracting(MenuDiet(excluding: tags).excludedTags).union(excludedTags), from: tags)
    }

    /// The tags left out after one toggle in the preferences.
    public static func setting(_ tag: String, excluded: Bool, in tags: [String]) -> [String] {
        var chosen = Set(tags)
        if excluded { chosen.insert(tag) } else { chosen.remove(tag) }
        return ordered(chosen, from: tags + [tag])
    }

    /// In the order of `excludableTags`, then a tag this version does not know (set by a newer version), so it is not lost.
    private static func ordered(_ chosen: Set<String>, from tags: [String]) -> [String] {
        var unknown: [String] = []
        for tag in tags where !excludableTags.contains(tag) && chosen.contains(tag) && !unknown.contains(tag) {
            unknown.append(tag)
        }
        return excludableTags.filter(chosen.contains) + unknown
    }
}
