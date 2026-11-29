import { assertEquals } from '@std/assert';
import { displayBrand, hitsFromOff } from './hits.ts';

const fixture = JSON.parse(await Deno.readTextFile(new URL('./fixtures/search-pindakaas.json', import.meta.url)));

Deno.test('a real answer: barcode, names in the app languages, brand and picture of each product', () => {
  const hits = hitsFromOff(fixture.hits);
  assertEquals(hits.map((hit) => hit.gtin), [
    '8718026421106',
    '8717163800324',
    '4056489340591',
    '8718452837519',
    '8710624219109',
  ]);
  assertEquals(hits[0], {
    gtin: '8718026421106',
    name: { nl: 'Pindakaas met stukjes pinda', en: 'Pindakaas' },
    brand: 'Bio',
    image_url: 'https://images.openfoodfacts.org/images/products/871/802/642/1106/front_nl.14.200.jpg',
  });
  // A name in another language (Portuguese here) is left out when there is one in the app languages.
  assertEquals(hits[2].name, { nl: '100% Pindakaas Naturel', en: 'Pindakaas' });
  assertEquals(hits[3].image_url, null);
});

Deno.test('a barcode as the scanner reads it: UPC-A gets its zero, a wrong or other code is left out', () => {
  const hits = hitsFromOff([
    { code: '036000291452', product_name: 'Twelve digits', lc: 'en' },
    { code: '8712100849085', product_name: 'Wrong check digit', lc: 'nl' },
    { code: '10012345678902', product_name: 'Fourteen digits', lc: 'nl' },
    { code: 'abc', product_name: 'Letters', lc: 'nl' },
    { code: '96385074', product_name: 'Eight digits', lc: 'nl' },
  ]);
  assertEquals(hits.map((hit) => hit.gtin), ['0036000291452', '96385074']);
});

Deno.test('a product without any name, and a second hit for the same barcode, are left out', () => {
  const hits = hitsFromOff([
    { code: '8712100849084', lc: 'nl', product_name: '  ' },
    { code: '96385074', lc: 'fr', product_name: 'Beurre de cacahuète' },
    { code: '96385074', lc: 'nl', product_name_nl: 'Pindakaas' },
    'not a product',
    null,
  ]);
  assertEquals(hits, [{ gtin: '96385074', name: { fr: 'Beurre de cacahuète' }, brand: null, image_url: null }]);
});

Deno.test('the brand as people write it: the first one, without the marker of a brand Open Food Facts does not know', () => {
  assertEquals(displayBrand(['xx:Calvé', 'xx:Unilever']), 'Calvé');
  assertEquals(displayBrand(['xx:bio']), 'Bio');
  // A brand Open Food Facts knows comes as its tag: words with hyphens, without capitals.
  assertEquals(displayBrand(['albert-heijn']), 'Albert Heijn');
  assertEquals(displayBrand(['jumbo']), 'Jumbo');
  assertEquals(displayBrand(['ah']), 'AH');
  // Behind "xx:" come tags too, the most common brand among Dutch products first (review of Fable 5.2 on PR #91).
  assertEquals(displayBrand(['xx:albert-heijn']), 'Albert Heijn');
  assertEquals(displayBrand(['xx:de-ruijter']), 'De Ruijter');
  assertEquals(displayBrand(['de-ruijter']), 'De Ruijter');
  assertEquals(displayBrand(['xx:ah']), 'AH');
  assertEquals(displayBrand('Optimel, Campina'), 'Optimel');
  assertEquals(displayBrand([]), null);
  assertEquals(displayBrand(['xx:  ']), null);
  assertEquals(displayBrand(undefined), null);
});
