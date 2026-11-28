import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import type { FitlingCore, OwnProductFields } from "../core/fitlingCore";
import { ownCopyRow, productFromRow, productsByID, searchProducts, shareProduct } from "./products";

// FoodDiary.ownCopy: every value of the package comes along, only the kcal are the user's.
test("anOwnCopyKeepsEveryNutrient", () => {
  const shared = productFromRow({
    id: "s1",
    owner_id: null,
    source: "off",
    name: { nl: "Thee" },
    search_name: "thee",
    quantity_unit: "ml",
    serving_size: 250,
    protein_100: 0.1,
    carbs_100: 0.2,
    sugars_100: 0.1,
    fat_100: 0,
    saturated_fat_100: 0,
    fiber_100: 0,
    salt_100: 0.01,
  });
  const row = ownCopyRow("u1", shared, 1, new Date("2026-11-24T12:00:00Z"));
  expect(row).toMatchObject({
    owner_id: "u1",
    source: "user",
    kcal_100: 1,
    sugars_100: 0.1,
    saturated_fat_100: 0,
    fiber_100: 0,
    salt_100: 0.01,
    serving_size: 250,
    quantity_unit: "ml",
  });
});

// Hundreds of ids in one query string would be more than the server takes; they go in batches.
test("manyProductsAreAskedForInBatches", async () => {
  const asked: number[] = [];
  const client = {
    from() {
      let ids: string[] = [];
      const query = {
        select: () => query,
        in(_column: string, values: string[]) {
          ids = values;
          asked.push(values.length);
          return query;
        },
        is: () => query,
        then(resolve: (answer: { data: unknown; error: null }) => void) {
          resolve({ data: ids.map((id) => ({ id, source: "off", name: { nl: id } })), error: null });
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;
  const ids = Array.from({ length: 120 }, (_, index) => `p${index}`);
  const products = await productsByID(client, ids);
  expect(products.map((product) => product.id)).toEqual(ids);
  expect(Math.max(...asked)).toBeLessThanOrEqual(50);
});

/**
 * The rules this file needs from FitlingCore: lower case for a key, and every word in the name in the order given. The
 * real ranking (FoodLog.bestMatches) is tested in FitlingCore and in fitlingCore.test.ts.
 */
function fakeCore(): FitlingCore {
  return {
    searchKey: ({ text }: { text: string }) => ({ key: text.toLowerCase(), pattern: text.toLowerCase() }),
    searchMatches: ({ key, products }: { key: string; products: { id: string; searchName: string }[] }) => ({
      ids: products.filter((product) => key.split(" ").every((word) => product.searchName.includes(word))).map((product) => product.id),
    }),
  } as unknown as FitlingCore;
}

// Flight mode: searching shows the products this browser knows (favourites and recent ones), as the iPhone searches
// its own copy; nothing online, and no wait on supabase-js (web phase 7).
test("withoutANetworkTheSearchShowsWhatThisBrowserKnows", async () => {
  const core = fakeCore();
  const known = [
    productFromRow({ id: "a", owner_id: null, source: "off", name: { nl: "Appel" }, search_name: "appel", quantity_unit: "g" }),
    productFromRow({ id: "b", owner_id: null, source: "off", name: { nl: "Brood" }, search_name: "brood", quantity_unit: "g" }),
  ];
  const client = {
    from() {
      throw new Error("the server was asked");
    },
  } as unknown as SupabaseClient;
  vi.stubGlobal("navigator", { onLine: false });
  try {
    const found = await searchProducts(client, core, "App", known);
    expect(found.own.map((product) => product.id)).toEqual(["a"]);
    expect(found.online).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

// A part of the search could not be read: what was found is still shown, and the failure is told next to it, instead
// of an empty list (UNFORGET S58; LogFoodViewModel keeps its local results too).
test("aFailedSearchKeepsWhatWasFound", async () => {
  const core = fakeCore();
  const own = { id: "own", owner_id: "u1", source: "user", name: { nl: "Appeltaart" }, search_name: "appeltaart", quantity_unit: "g" };
  const known = [productFromRow({ id: "known", owner_id: null, source: "off", name: { nl: "Appel" }, search_name: "appel", quantity_unit: "g" })];
  /** A server on which the shared products, or the user's own, cannot be read. */
  const failing = (part: "shared" | "own") =>
    ({
      // The shared products come from the function search_products (supabase/search-products.sql).
      rpc() {
        return {
          then(resolve: (answer: { data: unknown; error: unknown }) => void) {
            resolve(part === "shared" ? { data: null, error: { message: "unavailable" } } : { data: [], error: null });
          },
        };
      },
      from() {
        let shared = false;
        const query = {
          select: () => query,
          not: () => query,
          is(column: string, value: unknown) {
            if (column === "owner_id" && value === null) shared = true;
            return query;
          },
          filter: () => query,
          limit: () => query,
          then(resolve: (answer: { data: unknown; error: unknown }) => void) {
            const fails = shared === (part === "shared");
            resolve(fails ? { data: null, error: { message: "unavailable" } } : { data: shared ? [] : [own], error: null });
          },
        };
        return query;
      },
    }) as unknown as SupabaseClient;
  const withoutShared = await searchProducts(failing("shared"), core, "appel", known);
  expect(withoutShared.own.map((product) => product.id)).toEqual(["own", "known"]);
  expect(withoutShared.online).toEqual([]);
  expect(withoutShared.failed).toBe("error.server");
  const withoutOwn = await searchProducts(failing("own"), core, "appel", known);
  expect(withoutOwn.own.map((product) => product.id)).toEqual(["known"]);
  expect(withoutOwn.failed).toBe("error.server");
});

const appeltaart: OwnProductFields = {
  name: "Oma's appeltaart",
  brand: "Bakkerij Jansen",
  gtin: "8712100849084",
  quantityUnit: "g",
  servingSize: 120,
  kcal100: 280.4,
  protein100: 3.2,
  carbs100: 38,
  searchName: "oma's appeltaart bakkerij jansen",
};

// Shared with everyone for its barcode (UNFORGET S14): only the fields submit-product reads (its handler.ts).
test("sharingSendsTheFieldsSubmitProductReads", async () => {
  const sent: unknown[] = [];
  const client = {
    functions: {
      invoke: async (name: string, options: { body: unknown }) => {
        sent.push([name, options.body]);
        return { data: { productID: "p1", created: true }, error: null };
      },
    },
  } as unknown as SupabaseClient;
  await shareProduct(client, appeltaart, "nl");
  expect(sent).toEqual([
    [
      "submit-product",
      { gtin: "8712100849084", name: "Oma's appeltaart", brand: "Bakkerij Jansen", language: "nl", quantityUnit: "g", servingSize: 120, kcal: 280.4, protein: 3.2, carbs: 38 },
    ],
  ]);
});

// The form says why a share did not work, so the user can try again or switch sharing off.
test("aShareThatFailsSaysWhy", async () => {
  const failing = (error: unknown) => ({ functions: { invoke: async () => ({ data: null, error }) } }) as unknown as SupabaseClient;
  await expect(shareProduct(failing(new FunctionsHttpError(new Response(null, { status: 429 }))), appeltaart, "nl")).rejects.toThrow("product.share.rateLimited");
  await expect(shareProduct(failing(new FunctionsFetchError(new TypeError("offline"))), appeltaart, "nl")).rejects.toThrow("product.share.offline");
  await expect(shareProduct(failing(new FunctionsHttpError(new Response(null, { status: 500 }))), appeltaart, "nl")).rejects.toThrow("product.share.failed");
});
