#if DEBUG
import Foundation
import FitlingCore

/// Sharing that only remembers what it was given, for the unit tests and the UI test. Never compiled into a release
/// build.
@MainActor
final class FakeProductSharing: ProductSharing {
    private(set) var shared: [(fields: OwnProductFields, language: String)] = []
    /// When set, every share fails with it.
    var failure: ShareFailure?

    func share(_ fields: OwnProductFields, language: String) async throws {
        if let failure { throw failure }
        shared.append((fields, language))
    }
}
#endif
