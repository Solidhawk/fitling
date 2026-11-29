import { SourceUnavailable } from '../lookup-product/openfoodfacts.ts';

/** A search as the handler checked it: the term, the app languages to search in, the user's region if known. */
export type SearchRequest = { query: string; languages: string[]; region: string | null };

export type SearchDeps = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** Open Food Facts asks every app to name itself and a contact address. */
  userAgent: string;
};

/**
 * Search-a-licious, the full-text search of Open Food Facts. Its documentation sends search-as-you-type here, not to
 * the old search (/cgi/search.pl), which allows ten searches a minute.
 */
const endpoint = 'https://search.openfoodfacts.org/search';
const pageSize = 20;
const timeoutMs = 4000;
const fields = [
  'code',
  'lc',
  'product_name',
  'product_name_nl',
  'product_name_en',
  'product_name_de',
  'brands',
  'image_front_small_url',
].join(',');

// The characters with a meaning in the query language (Lucene and the parser of Search-a-licious): a typed `kip:` must
// not become a field, and `'t` or `<kip` would make the query invalid (review of Fable 5.2 on PR #91).
const special = /[+\-&|!(){}[\]^"~*?:\\/'<>]/g;

/** Only products whose nutrition facts are filled in: without kcal a product cannot be logged. */
const withNutritionFacts = 'states_tags:"en:nutrition-facts-completed"';

/**
 * The query for Search-a-licious: every typed word, in small letters so AND and OR stay words, and the filters. The
 * words keep their accents: the index does not fold them, so "crème" and "creme" find different products.
 */
export function searchQuery(query: string, country: string | null): string {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).map((word) => word.replace(special, '\\$&'));
  return [...words, withNutritionFacts, ...(country ? [`countries:"${country}"`] : [])].join(' ');
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

/** The country of a region code as Open Food Facts tags it: NL is en:netherlands, GB en:united-kingdom. */
export function countryTag(region: string): string | null {
  if (!/^[a-z]{2}$/i.test(region)) return null;
  const name = regionNames.of(region.toUpperCase());
  return name ? `en:${name.toLowerCase().replace(/[^a-z]+/g, '-')}` : null;
}

async function ask(q: string, languages: string[], deps: SearchDeps): Promise<unknown[]> {
  const url = new URL(endpoint);
  url.searchParams.set('q', q);
  for (const language of languages) url.searchParams.append('langs', language);
  url.searchParams.set('page_size', String(pageSize));
  url.searchParams.set('fields', fields);
  let response: Response;
  try {
    response = await deps.fetch(url.toString(), {
      headers: { 'User-Agent': deps.userAgent, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new SourceUnavailable(`search failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  // No retries: the next pause in typing asks again.
  if (!response.ok) {
    await response.body?.cancel();
    throw new SourceUnavailable(`search answered ${response.status}`);
  }
  let body: { hits?: unknown };
  try {
    body = await response.json();
  } catch (error) {
    throw new SourceUnavailable(`search answered no JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return Array.isArray(body?.hits) ? body.hits : [];
}

/**
 * The products Open Food Facts finds for the term, in the user's country first: sold elsewhere only when nothing is
 * found there. Throws `SourceUnavailable` when Search-a-licious does not answer as it should.
 */
export async function searchOff(request: SearchRequest, deps: SearchDeps): Promise<unknown[]> {
  const country = request.region ? countryTag(request.region) : null;
  const hits = await ask(searchQuery(request.query, country), request.languages, deps);
  if (hits.length > 0 || country === null) return hits;
  return ask(searchQuery(request.query, null), request.languages, deps);
}
