/// What someone eats, as one choice for the tags a menu leaves out (`menu_preferences.excluded_tags`): vegetarian leaves
/// out meat and fish, vegan also dairy and egg. Tags outside the diet, such as gluten or nuts, stay as the user set them.
public enum MenuDiet: String, CaseIterable, Sendable, Codable {
    case everything
    case vegetarian
    case vegan

    /// The tags a menu can leave out, in the order the preferences show them.
    public static let tags = ["meat", "fish", "dairy", "egg", "gluten", "nuts", "soy", "sesame"]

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
    /// comes, and the rest stays. In the order of `tags`, with a tag this version does not know at the end.
    public func choose(from tags: [String]) -> [String] {
        let chosen = Set(tags).subtracting(MenuDiet(excluding: tags).excludedTags).union(excludedTags)
        let unknown = tags.filter { !Self.tags.contains($0) && chosen.contains($0) }
        return Self.tags.filter(chosen.contains) + unknown
    }
}
