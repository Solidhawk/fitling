import { corsHeaders } from '../lookup-product/handler.ts';
import { SourceUnavailable } from '../lookup-product/openfoodfacts.ts';
import type { Hit } from './hits.ts';
import type { SearchRequest } from './search.ts';

export type Deps = {
  getUser(token: string): Promise<{ id: string } | null>;
  /** Counts this call; false when the user is over the limit for this hour. */
  consumeRateLimit(userID: string): Promise<boolean>;
  /** Throws `SourceUnavailable` when Open Food Facts cannot be reached. */
  search(request: SearchRequest): Promise<Hit[]>;
  log(message: string): void;
};

/** A search term longer than this is no product name. */
const maxQueryLength = 100;
/** The languages the app is written in; the names in these are searched. */
const appLanguages = ['nl', 'en', 'de'];

function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: corsHeaders });
}

/** The term, the user's app languages in their order (English without any) and the region, or null when unusable. */
function searchRequest(body: unknown): SearchRequest | null {
  if (body === null || typeof body !== 'object') return null;
  const { query, languages, region } = body as Record<string, unknown>;
  if (typeof query !== 'string') return null;
  const term = query.trim();
  if (term === '' || term.length > maxQueryLength) return null;
  const wanted = (Array.isArray(languages) ? languages : [])
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.toLowerCase().split('-')[0])
    .filter((language, index, all) => appLanguages.includes(language) && all.indexOf(language) === index);
  return {
    query: term,
    languages: wanted.length > 0 ? wanted : ['en'],
    region: typeof region === 'string' && /^[a-z]{2}$/i.test(region) ? region.toUpperCase() : null,
  };
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (token === '') return json(401, { error: 'unauthorized' });
  const user = await deps.getUser(token);
  if (user === null) return json(401, { error: 'unauthorized' });

  let request: SearchRequest | null;
  try {
    request = searchRequest(await req.json());
  } catch {
    request = null;
  }
  if (request === null) return json(400, { error: 'invalid_query' });

  if (!(await deps.consumeRateLimit(user.id))) return json(429, { error: 'rate_limited' });

  try {
    return json(200, { products: await deps.search(request) });
  } catch (error) {
    if (!(error instanceof SourceUnavailable)) throw error;
    deps.log(`source_unavailable: ${error.message}`);
    return json(502, { error: 'source_unavailable' });
  }
}
