import { isValidGtin, productNames } from '../lookup-product/normalize.ts';

/**
 * One product found in Open Food Facts, as the app lists it. The values per 100 g come from lookup-product once the
 * user picks it: the search index does not hold them for most products.
 */
export type Hit = {
  gtin: string;
  name: Record<string, string>;
  brand: string | null;
  image_url: string | null;
};

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** The barcode as the scanner reads it (Barcode.normalized): UPC-A gets its leading zero. */
function gtin(code: unknown): string | null {
  const digits = text(code);
  if (digits === null) return null;
  const padded = /^\d{12}$/.test(digits) ? `0${digits}` : digits;
  return isValidGtin(padded) ? padded : null;
}

/**
 * The first brand as people write it. A brand Open Food Facts does not know comes as typed behind "xx:"; one it knows
 * comes as its tag, in small letters with hyphens ("albert-heijn"), and gets its spaces and capitals back. Short tags
 * are abbreviations: "ah" is AH.
 */
export function displayBrand(brands: unknown): string | null {
  const first = Array.isArray(brands) ? brands[0] : typeof brands === 'string' ? brands.split(',')[0] : null;
  const value = text(first);
  if (value === null) return null;
  if (value.startsWith('xx:')) {
    const typed = text(value.slice(3));
    if (typed === null) return null;
    return typed === typed.toLowerCase() ? typed.charAt(0).toUpperCase() + typed.slice(1) : typed;
  }
  if (value !== value.toLowerCase()) return value;
  return value.split(/[-\s]+/).filter(Boolean)
    .map((word) => (word.length <= 2 ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

/** The hits of Search-a-licious as the app lists them: each barcode once, only with a valid barcode and a name. */
export function hitsFromOff(raw: unknown[]): Hit[] {
  const seen = new Set<string>();
  const hits: Hit[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const code = gtin(p.code);
    if (code === null || seen.has(code)) continue;
    const name = productNames(p);
    if (Object.keys(name).length === 0) continue;
    seen.add(code);
    hits.push({ gtin: code, name, brand: displayBrand(p.brands), image_url: text(p.image_front_small_url) });
  }
  return hits;
}
