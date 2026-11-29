import { assertEquals, assertRejects } from '@std/assert';
import { SourceUnavailable } from '../lookup-product/openfoodfacts.ts';
import { countryTag, searchOff, searchQuery } from './search.ts';

const fixture = JSON.parse(await Deno.readTextFile(new URL('./fixtures/search-pindakaas.json', import.meta.url)));
const empty = { hits: [], count: 0, page: 1, page_size: 20, page_count: 0 };

type Asked = { url: URL; headers: Headers };

function source(answers: (() => Response)[]) {
  const asked: Asked[] = [];
  const fetch = (input: string, init?: RequestInit) => {
    asked.push({ url: new URL(input), headers: new Headers(init?.headers) });
    const answer = answers[asked.length - 1] ?? answers[answers.length - 1];
    return Promise.resolve(answer());
  };
  return { asked, deps: { fetch, userAgent: 'Fitling/1.0 (test)' } };
}

const json = (body: unknown, status = 200) => () => Response.json(body, { status });

Deno.test('a typed word is only a word: capitals and the signs of the query language do nothing', () => {
  assertEquals(
    searchQuery('Kip: (AND) "pinda*"', null),
    'kip\\: \\(and\\) \\"pinda\\*\\" states_tags:"en:nutrition-facts-completed"',
  );
});

Deno.test("an apostrophe and the signs for a range are words too: 't and <kip made the query invalid", () => {
  assertEquals(
    searchQuery("'t <kip>", null),
    '\\\'t \\<kip\\> states_tags:"en:nutrition-facts-completed"',
  );
});

Deno.test('only products with their nutrition facts, sold in the country of the user', () => {
  assertEquals(
    searchQuery('  halfvolle   melk ', 'en:netherlands'),
    'halfvolle melk states_tags:"en:nutrition-facts-completed" countries:"en:netherlands"',
  );
});

Deno.test('the country of a region code is the English name Open Food Facts uses', () => {
  assertEquals(countryTag('NL'), 'en:netherlands');
  assertEquals(countryTag('be'), 'en:belgium');
  assertEquals(countryTag('DE'), 'en:germany');
  assertEquals(countryTag('GB'), 'en:united-kingdom');
  assertEquals(countryTag('US'), 'en:united-states');
  assertEquals(countryTag('N1'), null);
  assertEquals(countryTag(''), null);
});

Deno.test('asks Search-a-licious once, with the languages, the fields it needs and the app as user agent', async () => {
  const { asked, deps } = source([json(fixture)]);
  const hits = await searchOff({ query: 'Pindakaas', languages: ['nl', 'en'], region: 'NL' }, deps);
  assertEquals(hits.length, 5);
  assertEquals(asked.length, 1);
  const { url, headers } = asked[0];
  assertEquals(url.origin + url.pathname, 'https://search.openfoodfacts.org/search');
  assertEquals(
    url.searchParams.get('q'),
    'pindakaas states_tags:"en:nutrition-facts-completed" countries:"en:netherlands"',
  );
  assertEquals(url.searchParams.getAll('langs'), ['nl', 'en']);
  assertEquals(url.searchParams.get('page_size'), '20');
  assertEquals(
    url.searchParams.get('fields'),
    'code,lc,product_name,product_name_nl,product_name_en,product_name_de,brands,image_front_small_url',
  );
  assertEquals(headers.get('User-Agent'), 'Fitling/1.0 (test)');
});

Deno.test('nothing in the country of the user: the same search again, in every country', async () => {
  const { asked, deps } = source([json(empty), json(fixture)]);
  const hits = await searchOff({ query: 'pindakaas', languages: ['nl'], region: 'NL' }, deps);
  assertEquals(hits.length, 5);
  assertEquals(asked.map(({ url }) => url.searchParams.get('q')), [
    'pindakaas states_tags:"en:nutrition-facts-completed" countries:"en:netherlands"',
    'pindakaas states_tags:"en:nutrition-facts-completed"',
  ]);
});

Deno.test('without a region it searches every country at once', async () => {
  const { asked, deps } = source([json(empty)]);
  assertEquals(await searchOff({ query: 'pindakaas', languages: ['de'], region: null }, deps), []);
  assertEquals(asked.length, 1);
  assertEquals(asked[0].url.searchParams.get('q'), 'pindakaas states_tags:"en:nutrition-facts-completed"');
});

Deno.test('an error or no answer at all is told as the source being unavailable', async () => {
  for (const answer of [json({ detail: 'bad' }, 400), json({}, 503)]) {
    const { deps } = source([answer]);
    await assertRejects(
      () => searchOff({ query: 'pindakaas', languages: ['nl'], region: null }, deps),
      SourceUnavailable,
    );
  }
  const notJson = { fetch: () => Promise.resolve(new Response('<html>')), userAgent: 'Fitling/1.0 (test)' };
  await assertRejects(
    () => searchOff({ query: 'pindakaas', languages: ['nl'], region: null }, notJson),
    SourceUnavailable,
  );
  const offline = {
    fetch: () => Promise.reject(new TypeError('network')),
    userAgent: 'Fitling/1.0 (test)',
  };
  await assertRejects(
    () => searchOff({ query: 'pindakaas', languages: ['nl'], region: null }, offline),
    SourceUnavailable,
  );
});
