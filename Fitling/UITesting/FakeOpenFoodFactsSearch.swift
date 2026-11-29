#if DEBUG
import Foundation

/// A search in Open Food Facts that answers from a fixed list, for the unit tests and the UI test. Never compiled into
/// a release build.
@MainActor
final class FakeOpenFoodFactsSearch: OpenFoodFactsSearching {
    var hits: [OpenFoodFactsHit] = []
    var error: (any Error)?
    /// Answers only once the search is cancelled, as a request that typing interrupts: then it fails.
    var waitsUntilCancelled = false
    private(set) var queries: [String] = []

    func search(_ query: String, languages: [String], region: String?) async throws -> [OpenFoodFactsHit] {
        queries.append(query)
        if waitsUntilCancelled { try await Task.sleep(for: .seconds(60)) }
        if let error { throw error }
        return hits
    }
}
#endif
