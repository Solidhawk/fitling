import Foundation
import Supabase
import FitlingCore

/// Why sharing a product did not work (TASKS 2.8, UNFORGET S14).
enum ShareFailure: Error, Equatable {
    case network
    /// More than twenty shares in an hour (docs/submit-product.md).
    case rateLimited
    case rejected
}

/// Shares a product the user typed in with everyone, for its barcode: the Edge Function `submit-product`. Whoever scans
/// that barcode then finds it, with the request to check its values.
protocol ProductSharing: Sendable {
    /// Throws `ShareFailure`.
    func share(_ fields: OwnProductFields, language: String) async throws
}

struct SupabaseProductSharing: ProductSharing {
    let client: SupabaseClient

    /// The fields submit-product reads; it keeps nothing else (supabase/functions/submit-product/handler.ts).
    private struct Body: Encodable {
        let gtin: String
        let name: String
        let brand: String?
        let language: String
        let quantityUnit: String
        let servingSize: Double?
        let kcal: Double
        let protein: Double?
        let carbs: Double?
        let fat: Double?
    }

    func share(_ fields: OwnProductFields, language: String) async throws {
        guard let gtin = fields.gtin else { throw ShareFailure.rejected }
        let body = Body(
            gtin: gtin, name: fields.name, brand: fields.brand, language: language, quantityUnit: fields.quantityUnit,
            servingSize: fields.servingSize, kcal: fields.kcal100, protein: fields.protein100, carbs: fields.carbs100,
            fat: fields.fat100
        )
        do {
            try await client.functions.invoke("submit-product", options: FunctionInvokeOptions(body: body))
        } catch FunctionsError.httpError(429, _) {
            throw ShareFailure.rateLimited
        } catch is URLError {
            throw ShareFailure.network
        } catch {
            throw ShareFailure.rejected
        }
    }
}
