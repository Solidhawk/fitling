import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, test, vi } from "vitest";
import { searchOpenFoodFacts } from "./openFoodFacts";

// LogFoodViewModel's search in Open Food Facts on the iPhone, with the Edge Function faked.
type Answer = { data: unknown; error: unknown };

function server(answer: () => Answer) {
  const asked: { name: string; body: unknown }[] = [];
  const client = {
    functions: {
      async invoke(name: string, options: { body: unknown }) {
        asked.push({ name, body: options.body });
        return answer();
      },
    },
  } as unknown as SupabaseClient;
  return { client, asked };
}

const found = (): Answer => ({
  data: {
    products: [
      { gtin: "8718452837519", name: { nl: "Pindakaas" }, brand: "Jumbo", image_url: "https://images.openfoodfacts.org/p.jpg" },
      { gtin: "96385074", name: { en: "Peanut butter" }, brand: null, image_url: null },
    ],
  },
  error: null,
});

afterEach(() => vi.unstubAllGlobals());

test("asksTheFunctionWithTheTermTheLanguagesAndTheRegion", async () => {
  const { client, asked } = server(found);
  const result = await searchOpenFoodFacts(client, "  Pindakaas ", ["nl-NL", "en-US"]);
  expect(asked).toEqual([{ name: "search-open-food-facts", body: { query: "Pindakaas", languages: ["nl-NL", "en-US"], region: "NL" } }]);
  expect(result).toEqual({
    hits: [
      { gtin: "8718452837519", name: { nl: "Pindakaas" }, brand: "Jumbo", imageURL: "https://images.openfoodfacts.org/p.jpg" },
      { gtin: "96385074", name: { en: "Peanut butter" }, brand: undefined, imageURL: undefined },
    ],
  });
});

// "nl" alone says Dutch, not where: the likely region of that language, as Locale.current.region on the iPhone.
test("aLanguageWithoutRegionUsesItsLikelyRegion", async () => {
  const { client, asked } = server(found);
  await searchOpenFoodFacts(client, "pindakaas", ["nl"]);
  await searchOpenFoodFacts(client, "pindakaas", []);
  expect(asked.map(({ body }) => (body as { region?: string }).region)).toEqual(["NL", undefined]);
});

test("anAnswerThatFailsIsToldOnce", async () => {
  for (const error of [
    new FunctionsHttpError(new Response(null, { status: 502 })),
    new FunctionsHttpError(new Response(null, { status: 429 })),
    new FunctionsFetchError(new TypeError("Failed to fetch")),
  ]) {
    const { client } = server(() => ({ data: null, error }));
    expect(await searchOpenFoodFacts(client, "pindakaas", ["nl"])).toEqual({ hits: [], failed: true });
  }
});

test("withoutANetworkNothingIsAsked", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  const { client, asked } = server(found);
  expect(await searchOpenFoodFacts(client, "pindakaas", ["nl"])).toEqual({ hits: [] });
  expect(asked).toEqual([]);
});
