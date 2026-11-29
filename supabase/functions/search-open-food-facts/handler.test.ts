import { assertEquals } from '@std/assert';
import { SourceUnavailable } from '../lookup-product/openfoodfacts.ts';
import { type Deps, handle } from './handler.ts';
import type { Hit } from './hits.ts';
import type { SearchRequest } from './search.ts';

const hit: Hit = { gtin: '96385074', name: { nl: 'Pindakaas' }, brand: 'Jumbo', image_url: null };

type Recorder = Deps & { asked: SearchRequest[]; allowed: number; logged: string[] };

function deps(overrides: Partial<Deps> = {}): Recorder {
  const recorder: Recorder = {
    asked: [],
    allowed: 120,
    logged: [],
    getUser: (token) => Promise.resolve(token === 'valid-token' ? { id: 'user-1' } : null),
    consumeRateLimit: () => {
      recorder.allowed -= 1;
      return Promise.resolve(recorder.allowed >= 0);
    },
    search: (request) => {
      recorder.asked.push(request);
      return Promise.resolve([hit]);
    },
    log: (message) => recorder.logged.push(message),
  };
  return Object.assign(recorder, overrides);
}

function request(body: unknown, token: string | null = 'valid-token'): Request {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token !== null) headers.set('Authorization', `Bearer ${token}`);
  return new Request('http://localhost/search-open-food-facts', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

Deno.test('the browser may ask first, from any origin', async () => {
  const response = await handle(new Request('http://localhost/', { method: 'OPTIONS' }), deps());
  assertEquals(response.status, 204);
  assertEquals(response.headers.get('Access-Control-Allow-Origin'), '*');
});

Deno.test('only for a signed-in user', async () => {
  for (const token of [null, 'other-token']) {
    const recorder = deps();
    const response = await handle(request({ query: 'pindakaas' }, token), recorder);
    assertEquals(response.status, 401);
    assertEquals(recorder.asked, []);
  }
});

Deno.test('a search term of one to a hundred characters, nothing else', async () => {
  for (const body of [{}, { query: 12 }, { query: '   ' }, { query: 'a'.repeat(101) }, 'pindakaas']) {
    const recorder = deps();
    const response = await handle(request(body), recorder);
    assertEquals(response.status, 400);
    assertEquals(await response.json(), { error: 'invalid_query' });
    assertEquals(recorder.asked, []);
  }
});

Deno.test('finds the products, with the app languages of the user and the region as two capitals', async () => {
  const recorder = deps();
  const response = await handle(
    request({ query: ' pindakaas ', languages: ['nl-NL', 'fr', 'en-GB', 'nl', 7], region: 'nl' }),
    recorder,
  );
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { products: [hit] });
  assertEquals(recorder.asked, [{ query: 'pindakaas', languages: ['nl', 'en'], region: 'NL' }]);
});

Deno.test('without app languages it searches the English names; a region that is no region is left out', async () => {
  const recorder = deps();
  await handle(request({ query: 'peanut butter', languages: ['fr'], region: 'Nederland' }), recorder);
  await handle(request({ query: 'peanut butter' }), recorder);
  assertEquals(recorder.asked, [
    { query: 'peanut butter', languages: ['en'], region: null },
    { query: 'peanut butter', languages: ['en'], region: null },
  ]);
});

Deno.test('over the limit for this hour: Open Food Facts is not asked', async () => {
  const recorder = deps();
  recorder.allowed = 0;
  const response = await handle(request({ query: 'pindakaas' }), recorder);
  assertEquals(response.status, 429);
  assertEquals(await response.json(), { error: 'rate_limited' });
  assertEquals(recorder.asked, []);
});

Deno.test('Open Food Facts unavailable: told as such, and logged', async () => {
  const recorder = deps({ search: () => Promise.reject(new SourceUnavailable('search answered 503')) });
  const response = await handle(request({ query: 'pindakaas' }), recorder);
  assertEquals(response.status, 502);
  assertEquals(await response.json(), { error: 'source_unavailable' });
  assertEquals(recorder.logged, ['source_unavailable: search answered 503']);
});
