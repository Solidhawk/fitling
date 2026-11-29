import type { SupabaseClient } from "@supabase/supabase-js";
import { noNetwork } from "./offline";

/**
 * A product found in Open Food Facts that Fitling may not have yet (OpenFoodFactsHit on the iPhone). Its values come
 * with the lookup of its barcode, as after a scan.
 */
export type OpenFoodFactsHit = { gtin: string; name: Record<string, string>; brand?: string; imageURL?: string };

type HitRow = { gtin: string; name: Record<string, string>; brand: string | null; image_url: string | null };

/** The region the browser's first language points to: "nl-NL" and "nl" are both the Netherlands. */
function region(languages: readonly string[]): string | undefined {
  if (languages.length === 0) return undefined;
  try {
    return new Intl.Locale(languages[0]).maximize().region;
  } catch {
    return undefined;
  }
}

/**
 * Searching Open Food Facts by name through the Edge Function search-open-food-facts, which knows the products in the
 * user's country first. Without a network nothing is asked; an answer that fails is told once, as `failed`.
 */
export async function searchOpenFoodFacts(
  client: SupabaseClient,
  query: string,
  languages: readonly string[] = navigator.languages,
): Promise<{ hits: OpenFoodFactsHit[]; failed?: true }> {
  if (noNetwork()) return { hits: [] };
  const { data, error } = await client.functions.invoke("search-open-food-facts", {
    body: { query: query.trim(), languages: [...languages], region: region(languages) },
  });
  if (error) return { hits: [], failed: true };
  const rows = ((data as { products?: HitRow[] } | null)?.products ?? []) as HitRow[];
  return {
    hits: rows.map((row) => ({ gtin: row.gtin, name: row.name, brand: row.brand ?? undefined, imageURL: row.image_url ?? undefined })),
  };
}
