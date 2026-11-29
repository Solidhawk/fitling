import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, nutrition, catalog, seedSQL } from './recipe-seed.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const source = read('supabase/seed/recipes.json');
const usda = read('supabase/seed/usda-sr-legacy.json').perHundredGrams;
const photos = read('supabase/seed/recipe-photos.json');
const copy = () => structuredClone(source.recipes);

test('de recepten kloppen', () => {
  assert.deepEqual(validate(source.recipes, usda, photos), []);
});

test('de energie per portie komt uit de ingrediënten', () => {
  const recipe = {
    servings: 2,
    ingredients: [{ fdcId: 171413, grams: 10 }, { fdcId: 173944, grams: 100 }],
  };
  const oil = usda['171413'];
  const banana = usda['173944'];
  assert.equal(nutrition(recipe, usda).kcal, Math.round(((oil.kcal * 10) / 100 + banana.kcal) / 2 * 10) / 10);
});

test('een foto zonder vrije licentie valt op', () => {
  const unfree = structuredClone(photos);
  unfree[source.recipes[0].photo].licence = 'All rights reserved';
  assert.match(validate(source.recipes, usda, unfree).join('\n'), /niet vrij/);
});

test('een ingrediënt zonder voedingswaarden valt op', () => {
  const broken = copy();
  broken[0].ingredients[0].fdcId = 1;
  assert.match(validate(broken, usda, photos).join('\n'), /ontbreekt in de tabel/);
});

test('grammen en milliliters moeten overeenkomen met het gewicht', () => {
  const broken = copy();
  const ingredient = broken.flatMap((r) => r.ingredients).find((i) => i.unit === 'g');
  ingredient.grams += 1;
  assert.match(validate(broken, usda, photos).join('\n'), /is niet/);
});

// Grammen en stuks tellen op de boodschappenlijst niet op, dus dan staat het er twee keer (UNFORGET S24).
test('een ingrediënt in grammen in het ene recept en in stuks in het andere valt op', () => {
  const broken = copy();
  const grams = broken[0].ingredients.find((i) => i.unit === 'g');
  broken[1].ingredients.push({ ...structuredClone(grams), id: '00000000-0000-0000-0000-000000000001', unit: 'piece', quantity: 1 });
  assert.match(validate(broken, usda, photos).join('\n'), /verschillende eenheden/);
});

// Met te weinig recepten voor een voorkeur geeft het weekmenu steeds hetzelfde: met lactosevrij kon zeven dagen
// hetzelfde ontbijt komen en veganistisch had geen ontbijt (review van het weekmenu door Fable 5.2, 2026-11-28).
test('elke voorkeur heeft genoeg recepten per maaltijd', () => {
  const without = (...tags) => (recipe) => !recipe.tags.some((tag) => tags.includes(tag));
  const count = (fits, slot) => source.recipes.filter((recipe) => fits(recipe) && recipe.mealSlots.includes(slot)).length;
  const profiles = {
    vegetarisch: without('meat', 'fish'),
    lactosevrij: without('dairy'),
    'hooguit 30 minuten': (recipe) => recipe.cookMinutes <= 30,
  };
  const minimum = { breakfast: 7, lunch: 8, dinner: 12, snack: 5 };
  const short = [];
  for (const [profile, fits] of Object.entries(profiles)) {
    for (const [slot, least] of Object.entries(minimum)) {
      if (count(fits, slot) < least) short.push(`${profile}, ${slot}: ${count(fits, slot)} van ${least}`);
    }
  }
  for (const [profile, fits] of Object.entries({ veganistisch: without('meat', 'fish', 'dairy', 'egg'), glutenvrij: without('gluten') })) {
    if (count(fits, 'breakfast') < 4) short.push(`${profile}, breakfast: ${count(fits, 'breakfast')} van 4`);
  }
  assert.deepEqual(short, []);
});

// Een hoog eiwitdoel met weinig kcal vraagt ongeveer 9 g eiwit per 100 kcal van een avondeten (de eigenaar, 2026-11-29:
// 2080 kcal en 190 g eiwit, alleen het avondeten, zonder vis en noten). Met één recept dat dat haalde, gaf het weekmenu
// A B A B C en voor elk seed hetzelfde menu.
test('er zijn genoeg eiwitrijke avondmaaltijden, ook zonder vis en noten', () => {
  const dense = source.recipes.filter((recipe) => {
    if (!recipe.mealSlots.includes('dinner') || recipe.tags.some((tag) => ['fish', 'nuts'].includes(tag))) return false;
    const { kcal, protein } = nutrition(recipe, usda);
    return (protein / kcal) * 100 >= 9.5;
  });
  assert.ok(dense.length >= 7, `${dense.length} van 7: ${dense.map((recipe) => recipe.slug).join(', ')}`);
});

// Veganistisch laat vlees, vis, zuivel en ei weg; honing heeft geen eigen tag, dus een recept zonder die tags mag geen
// honing hebben (review van Fable 5.2 op PR #82: de roerbak met tofu telde als veganistisch).
test('een recept dat veganistisch telt heeft geen honing', () => {
  const vegan = source.recipes.filter((recipe) => !recipe.tags.some((tag) => ['meat', 'fish', 'dairy', 'egg'].includes(tag)));
  const withHoney = vegan.filter((recipe) => recipe.ingredients.some((ingredient) => /honing/i.test(ingredient.name.nl)));
  assert.deepEqual(withHoney.map((recipe) => recipe.slug), []);
});

test('elke regel van de seed heeft een even aantal aanhalingstekens', () => {
  const sql = seedSQL(catalog(source, usda, photos));
  for (const line of sql.split('\n').filter((l) => !l.startsWith('--'))) {
    assert.equal((line.match(/'/g) ?? []).length % 2, 0, line.slice(0, 80));
  }
});
