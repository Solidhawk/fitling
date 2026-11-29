#if DEBUG
import Foundation

/// A search in Open Food Facts that answers from a fixed list, for the unit tests and the UI test. Never compiled into
/// a release build.
@MainActor
final class FakeOpenFoodFactsSearch: OpenFoodFactsSearching {
    var hits: [OpenFoodFactsHit] = []
    var error: (any Error)?
    private(set) var queries: [String] = []

    func search(_ query: String, languages: [String], region: String?) async throws -> [OpenFoodFactsHit] {
        queries.append(query)
        if let error { throw error }
        return hits
    }
}
#endif
