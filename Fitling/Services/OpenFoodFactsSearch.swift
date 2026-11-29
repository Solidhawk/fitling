import Foundation
import Supabase
import FitlingCore

/// A product found in Open Food Facts that Fitling may not have yet. Its values come with the lookup of its barcode,
/// as after a scan: the search index does not hold them for most products.
struct OpenFoodFactsHit: Decodable, Equatable, Identifiable, Sendable {
    let gtin: String
    let name: LocalizedText
    let brand: String?
    let imageURL: String?

    var id: String { gtin }

    enum CodingKeys: String, CodingKey {
        case gtin, name, brand
        case imageURL = "image_url"
    }
}

/// Searches Open Food Facts by name (the Edge Function `search-open-food-facts`).
protocol OpenFoodFactsSearching: Sendable {
    /// The products found for the term as typed, in the user's region first. Throws `RemoteStoreError`.
    func search(_ query: String, languages: [String], region: String?) async throws -> [OpenFoodFactsHit]
}

struct SupabaseOpenFoodFactsSearch: OpenFoodFactsSearching {
    let client: SupabaseClient

    private struct Body: Encodable {
        let query: String
        let languages: [String]
        let region: String?
    }

    private struct Answer: Decodable {
        let products: [OpenFoodFactsHit]
    }

    func search(_ query: String, languages: [String], region: String?) async throws -> [OpenFoodFactsHit] {
        do {
            return try await client.functions.invoke(
                "search-open-food-facts",
                options: FunctionInvokeOptions(body: Body(query: query, languages: languages, region: region))
            ) { data, _ in
                try JSONDecoder().decode(Answer.self, from: data).products
            }
        } catch is URLError {
            throw RemoteStoreError.network
        } catch {
            throw RemoteStoreError.rejected(String(describing: error))
        }
    }
}
