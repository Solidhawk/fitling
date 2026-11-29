import { expect, type Page, test } from "./fixtures";
import { sharedRecipe } from "./menu";
import { admin, createUser, ean13, foodEntry, localDay, nl, sharedProduct, signIn } from "./users";

/** On Vandaag with a profile and a partner, the log sheet for breakfast open. */
async function start(page: Page) {
  const user = await createUser({ profile: true, creature: true });
  await signIn(page, user.email);
  await page.getByTestId("day.add.breakfast").click({ timeout: 15_000 });
  await expect(page.locator('[data-screen="logFood"]')).toBeVisible();
  return user;
}

async function search(page: Page, text: string) {
  const field = page.getByTestId("log.search");
  // WebKit under load sometimes drops the text Playwright types: the field stayed empty right after fill (UNFORGET S56,
  // run 46135566772). No path in the app clears it, so type again until the field has the text.
  await expect(async () => {
    await field.fill(text);
    await expect(field).toHaveValue(text, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

// The log sheet says "Nog niets gelogd" once it knows, not while recent and favourites are still being read; and a list
// that cannot be read does not hide the other (review of web phase 2, S58).
test("theEmptyLogSheetWaitsForItsLists", async ({ page }) => {
  const user = await createUser({ profile: true, creature: true });
  const product = await sharedProduct("Krentenbol");
  await admin.from("favorite_products").insert({ user_id: user.id, product_id: product.id, updated_at: new Date().toISOString() });
  // Recent (food_entries read for its products) comes slowly, and then not at all.
  await page.route("**/rest/v1/food_entries*", async (route) => {
    if (route.request().method() === "GET" && route.request().url().includes("product_id")) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      return;
    }
    await route.continue();
  });
  await signIn(page, user.email);
  await page.getByTestId("day.add.breakfast").click({ timeout: 15_000 });
  await expect(page.locator('[data-screen="logFood"]')).toBeVisible();
  await expect(page.getByText(nl("log.empty"))).toHaveCount(0);
  // The favourite shows without waiting for recent; recent's failure is told, and "Nog niets gelogd" would not be true.
  await expect(page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("alertdialog", { name: nl("error.server") })).toBeVisible();
  await expect(page.getByText(nl("log.empty"))).toHaveCount(0);
});

// What is usual at a meal is an extra: when it cannot be read the sheet opens as before, without an error (review of
// Fable 5.2 on PR #85: without a connection, a meal whose sheet was not opened before showed an error).
test("theUsualListIsNotNeededToLog", async ({ page }) => {
  const user = await createUser({ profile: true, creature: true });
  const product = await sharedProduct("Krentenbol");
  await admin.from("favorite_products").insert({ user_id: user.id, product_id: product.id, updated_at: new Date().toISOString() });
  const usual = (url: string) => url.includes("meal=eq.breakfast") && url.includes("consumed_on") && url.includes("product_id");
  await page.route("**/rest/v1/food_entries*", (route) =>
    route.request().method() === "GET" && usual(route.request().url()) ? route.abort("internetdisconnected") : route.continue(),
  );
  await signIn(page, user.email);
  const failed = page.waitForEvent("requestfailed", (request) => usual(request.url()));
  await page.getByTestId("day.add.breakfast").click({ timeout: 15_000 });
  await failed;
  await expect(page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) })).toBeVisible({ timeout: 10_000 });
  await settle(page);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

// FoodLogTests and testLogAScannedProduct on iOS.
// The same meal as on an earlier day comes back with one tap: what was eaten then, logged again today (UNFORGET A7).
test("aMealIsLoggedAgainWithOneTap", async ({ page }, info) => {
  const user = await createUser({ profile: true, creature: true });
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  for (const [name, kcal, minutes] of [["Havermout", 185, 1], ["Banaan", 105, 2]] as const) {
    await foodEntry(user.id, { consumed_on: localDay(yesterday), meal: "breakfast", name, kcal, updated_at: new Date(Date.now() - 86_400_000 + minutes * 60_000).toISOString() });
  }
  await signIn(page, user.email);
  await page.getByTestId("day.add.breakfast").click({ timeout: 15_000 });
  const again = page.getByRole("button", { name: new RegExp(nl("log.again.yesterday")) });
  await expect(again).toBeVisible();
  // Below scanning and the own product: it comes in a moment later, and must not move them away from a finger already on
  // its way (review of Fable 5.2 on PR #77).
  const rows = page.locator('[data-screen="logFood"] .list-row-button');
  await expect(rows.nth(0)).toContainText(nl("log.scan"));
  await expect(rows.nth(1)).toContainText(nl("log.ownProduct"));
  await expect(again).toContainText("Havermout, Banaan");
  await expect(again).toContainText(/290\s?kcal/);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-nog-een-keer.png` });
  await again.click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/290\s?kcal/);
  const { data } = await admin.from("food_entries").select("name").eq("user_id", user.id).eq("consumed_on", localDay()).order("updated_at");
  expect(data?.map((row) => row.name)).toEqual(["Havermout", "Banaan"]);
  // Breakfast is there now: opening it again offers nothing to log twice.
  await page.getByTestId("day.add.breakfast").click();
  await expect(page.getByTestId("log.scan")).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(nl("log.again.yesterday")) })).toHaveCount(0);
});

// A recipe is logged straight from the log sheet, not only from the week menu: picked, then its servings (UNFORGET A7).
test("aRecipeIsLoggedFromTheLogSheet", async ({ page }, info) => {
  const recipe = await sharedRecipe("dinner");
  const user = await createUser({ profile: true, creature: true });
  await signIn(page, user.email);
  await page.getByTestId("day.add.dinner").click({ timeout: 15_000 });
  await page.getByTestId("log.recipe").click();
  await page.getByTestId(`menu.picker.recipe.${recipe.id}`).click();
  const servings = page.getByTestId("recipe.servings");
  await expect(servings).toHaveValue("1");
  await servings.fill("2");
  await page.screenshot({ path: `test-results/screens/${info.project.name}-recept-loggen.png` });
  await page.getByTestId("recipe.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  const { data } = await admin.from("food_entries").select("recipe_id, name, quantity, quantity_unit, meal, kcal").eq("user_id", user.id).single();
  expect(data).toEqual({ recipe_id: recipe.id, name: recipe.title, quantity: 2, quantity_unit: "serving", meal: "dinner", kcal: Math.round(recipe.kcal * 2 * 10) / 10 });
});

test("logAProductFromSearch", async ({ page }, info) => {
  const user = await start(page);
  const product = await sharedProduct("Volkorenbrood");
  await page.screenshot({ path: `test-results/screens/${info.project.name}-loggen.png` });
  await search(page, product.name);
  await expect(page.getByRole("heading", { name: nl("log.results.online") })).toBeVisible();
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await expect(page.getByTestId("portion.quantity")).toHaveValue("100");
  await expect(page.getByTestId("portion.energy")).toHaveText(/250\s?kcal/);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-portie.png`, fullPage: true });
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/250\s?kcal/);
  const { data } = await admin.from("food_entries").select("name, kcal, product_id").eq("user_id", user.id).single();
  expect(data).toEqual({ name: product.name, kcal: 250, product_id: product.id });
});

const searchOpenFoodFacts = "**/functions/v1/search-open-food-facts";

/**
 * What Fitling does not have yet comes from Open Food Facts: tapped, the product is looked up as after a scan. The
 * shared product stands in for what lookup-product stores; its own name does not match the search, so only the hit
 * of Open Food Facts leads to it. A hit for a product already in the list is not shown twice.
 */
test("aProductFromOpenFoodFactsIsLookedUpAndLogged", async ({ page }, info) => {
  const user = await start(page);
  const gtin = ean13();
  const product = await sharedProduct("Opgehaald", { gtin, kcal_100: 600 });
  const shownGtin = ean13();
  const shown = await sharedProduct("Proefpinda", { gtin: shownGtin });
  const word = shown.name.split(" ")[1];
  let asked: unknown;
  await page.route(searchOpenFoodFacts, (route) => {
    asked = route.request().postDataJSON();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        products: [
          { gtin, name: { nl: `Pindakaas ${word}` }, brand: "Jumbo", image_url: null },
          { gtin: shownGtin, name: { nl: "Al in de lijst" }, brand: null, image_url: null },
        ],
      }),
    });
  });
  await search(page, `Proefpinda ${word}`);
  await expect(page.getByRole("heading", { name: nl("log.results.openFoodFacts") })).toBeVisible();
  expect(asked).toMatchObject({ query: `Proefpinda ${word}` });
  const sheet = page.locator('[data-screen="logFood"]');
  await expect(sheet.getByRole("button", { name: /Al in de lijst/ })).toHaveCount(0);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-open-food-facts.png`, fullPage: true });
  await sheet.getByRole("button", { name: new RegExp(`Pindakaas ${word}`) }).click();
  await expect(page.locator('[data-page="portion"] .nav-title')).toHaveText(product.name);
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  const { data } = await admin.from("food_entries").select("product_id, kcal").eq("user_id", user.id).single();
  expect(data).toEqual({ product_id: product.id, kcal: 600 });
});

// Back to one letter while Open Food Facts is still asked: the spinner goes and the list says to type on; the answer
// that never comes no longer counts (review of Fable 5.2 on PR #91).
test("backToOneLetterWhileOpenFoodFactsSearchesSaysToTypeOn", async ({ page }) => {
  await start(page);
  let asked = () => {};
  const wasAsked = new Promise<void>((resolve) => (asked = resolve));
  await page.route(searchOpenFoodFacts, () => asked());
  await search(page, "pi");
  await wasAsked;
  await search(page, "p");
  await expect(page.getByText(nl("log.results.typeMore"))).toBeVisible();
  await expect(page.locator('[data-screen="logFood"] [role="progressbar"]')).toHaveCount(0);
});

// Open Food Facts unavailable: the user's and Fitling's own results stay, with a line why there are no more.
test("openFoodFactsUnavailableIsSaidUnderTheResults", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Rijstwafel");
  await page.route(searchOpenFoodFacts, (route) =>
    route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"source_unavailable"}' }),
  );
  await search(page, product.name);
  await expect(page.getByRole("heading", { name: nl("log.results.online") })).toBeVisible();
  await expect(page.getByText(nl("log.results.openFoodFacts.failed"))).toBeVisible();
});

/** A shared product from NEVO with exactly this name; `word` keeps it apart from other tests' products. */
async function nevoProduct(name: string, word: string) {
  await sharedProduct(name, {
    name: { nl: name },
    search_name: name.toLowerCase(),
    source: "nevo",
    source_id: `${word}-${crypto.randomUUID().slice(0, 8)}`,
    is_verified: true,
  });
}

// NEVO turns names around ("Melk halfvolle"): every word is found, in any order (supabase/search-products.sql).
test("aSearchFindsEveryWordInAnyOrder", async ({ page }) => {
  const word = `kwibus${crypto.randomUUID().slice(0, 6)}`;
  await nevoProduct(`Melk ${word} halfvolle`, word);
  await start(page);
  await search(page, `halfvolle melk ${word}`);
  await expect(page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(`Melk ${word} halfvolle`) })).toBeVisible({ timeout: 10_000 });
});

// The word itself first, then a name that starts with it, then a word inside another: "appel" before "aardappelen".
test("theBestMatchComesFirst", async ({ page }) => {
  const word = `zorbel${crypto.randomUUID().slice(0, 6)}`;
  for (const name of [`Ka${word}en rauw`, `${word}moes blik`, `${word} z schil gem`]) await nevoProduct(name, word);
  await start(page);
  await search(page, word);
  const results = page.locator('[data-screen="logFood"] button').filter({ hasText: word });
  await expect(results).toHaveText([/z schil gem/, /moes blik/, /en rauw/], { timeout: 10_000 });
});

test("servingsUseTheServingSize", async ({ page }) => {
  const user = await start(page);
  const product = await sharedProduct("Muesli", { serving_size: 45 });
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await expect(page.getByRole("radio", { name: nl("portion.unit.serving") })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("portion.quantity")).toHaveValue("1");
  await page.getByTestId("portion.save").click();
  await expect(page.getByText(nl("portion.servings %@").replace("%@", "1"))).toBeVisible();
  const { data } = await admin.from("food_entries").select("kcal, quantity_unit").eq("user_id", user.id).single();
  expect(data).toEqual({ kcal: 112.5, quantity_unit: "serving" });
});

// S40: a segment looks as on iOS (36 px), but can be tapped over 44 px, as Apple asks of every control.
test("segmentsAreBigEnoughToTap", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Cruesli", { serving_size: 45 });
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  const segments = await page.getByRole("radio").all();
  expect(segments.length).toBeGreaterThan(1);
  for (const segment of segments) {
    const box = await segment.boundingBox();
    if (!box) throw new Error("segment not shown");
    const middle = box.x + box.width / 2;
    // Tapping 4 px above or below the drawn segment still hits it: 36 + 2 × 4 = 44.
    for (const y of [box.y - 3.5, box.y + box.height + 3.5]) {
      const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="radio"]')?.textContent, { x: middle, y });
      expect(hit).toBe(await segment.textContent());
    }
  }
});

// Screen readers in the log sheet (review of web phase 2): the next step takes the focus on its title, as a pushed
// screen on the iPhone, instead of leaving it on the page behind the sheet; and a portion that cannot be saved says
// so as an alert, not as a line that appears unannounced.
test("theLogSheetLeadsAScreenReader", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Lindethee", { kcal_100: null });
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await expect(page.locator('[data-screen="logFood"] .nav-title')).toBeFocused();
  await page.route("**/rest/v1/products*", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue(),
  );
  await page.getByTestId("portion.kcal").fill("2");
  await page.getByTestId("portion.save").click();
  await expect(page.getByRole("alert")).toHaveText(nl("error.server"));
});

test("productWithoutKcalAsksForIt", async ({ page }) => {
  const user = await start(page);
  const product = await sharedProduct("Kruidenthee", { kcal_100: null });
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await expect(page.getByTestId("portion.save")).toBeDisabled();
  await page.getByTestId("portion.kcal").fill("3");
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  const { data: entry } = await admin.from("food_entries").select("product_id").eq("user_id", user.id).single();
  expect(entry?.product_id).not.toBe(product.id);
  const { data: own } = await admin.from("products").select("owner_id, kcal_100").eq("id", entry?.product_id).single();
  expect(own).toEqual({ owner_id: user.id, kcal_100: 3 });
  const { data: shared } = await admin.from("products").select("kcal_100").eq("id", product.id).single();
  expect(shared).toEqual({ kcal_100: null });
});

test("favoriteShowsUpAtTheTop", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Yoghurt");
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.getByRole("button", { name: nl("portion.favorite.add") }).click();
  await expect(page.getByRole("button", { name: nl("portion.favorite.remove") })).toBeVisible();
  await page.getByTestId("portion.save").click();
  // Each step waits for the screen it leads to, so a failure says which one did not come (UNFORGET S56).
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  await page.getByTestId("day.add.lunch").click();
  await expect(page.locator('[data-screen="logFood"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: nl("log.favorites") })).toBeVisible();
  await expect(page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).first()).toBeVisible();
});

// The star waits for what the server knows: a first read that comes back after a tap does not turn the star off again
// (UNFORGET S56; on the iPhone the favourite is read on the device, at once).
test("aSlowFavoriteReadDoesNotUndoTheStar", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Kwark");
  await search(page, product.name);
  const row = page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) });
  await expect(row).toBeVisible();
  const { answered } = await holdFavoriteReads(page);
  await row.click();
  // Not known yet in this browser: the star waits.
  await expect(page.getByRole("button", { name: nl("portion.favorite.add") })).toBeDisabled();
  await page.getByRole("button", { name: nl("portion.favorite.add") }).click();
  await expect(page.getByRole("button", { name: nl("portion.favorite.remove") })).toBeVisible();
  await answered;
  await settle(page);
  await expect(page.getByRole("button", { name: nl("portion.favorite.remove") })).toBeVisible();
});

// What this browser knows already shows at once, as on the iPhone where the favourite is on the device; an answer from
// before a tap does not undo it (review of PR #63).
test("theStarShowsWhatThisBrowserKnowsAtOnce", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Skyr");
  await search(page, product.name);
  const row = page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) });
  const add = page.getByRole("button", { name: nl("portion.favorite.add") });
  await row.click();
  await expect(add).toBeEnabled();
  await page.goBack();
  await expect(row).toBeVisible();
  const { answered } = await holdFavoriteReads(page);
  await row.click();
  await expect(add).toBeEnabled({ timeout: 1_000 });
  await add.click();
  await expect(page.getByRole("button", { name: nl("portion.favorite.remove") })).toBeVisible();
  await answered;
  await settle(page);
  await expect(page.getByRole("button", { name: nl("portion.favorite.remove") })).toBeVisible();
});

// A read of the favourites that fails leaves the star off and to be set, not dimmed for good.
test("aFailedFavoriteReadLeavesTheStarToSet", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Kefir");
  await search(page, product.name);
  await page.route(allFavorites, (route) =>
    route.request().method() === "GET" ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue(),
  );
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.getByRole("button", { name: nl("portion.favorite.add") }).click();
  await expect(page.getByRole("button", { name: nl("portion.favorite.remove") })).toBeVisible();
});

// All favourites, as the portion reads them; not the one product, as the star reads it before writing.
const allFavorites = /\/rest\/v1\/favorite_products\?(?!.*product_id=eq)/;

/** Reads of all favourites get the server's answer from before what follows, 2 s late; `answered` once one came. */
async function holdFavoriteReads(page: Page): Promise<{ answered: Promise<unknown> }> {
  await page.route(allFavorites, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.fulfill({ response });
  });
  return { answered: page.waitForResponse((response) => response.request().method() === "GET" && allFavorites.test(response.url())) };
}

/** Time for the page to handle an answer that just came back. */
async function settle(page: Page) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
}

test("recentShowsEachProductOnce", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Kaas");
  for (const meal of ["breakfast", "lunch"]) {
    if (meal === "lunch") await page.getByTestId("day.add.lunch").click();
    await search(page, product.name);
    await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).first().click();
    await page.getByTestId("portion.save").click();
    await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  }
  await page.getByTestId("day.add.dinner").click();
  await expect(page.getByRole("heading", { name: nl("log.recent") })).toBeVisible();
  await expect(page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) })).toHaveCount(1);
});

// One letter searches the user's own products, not the shared ones, and asks to type on instead of "Niets gevonden"
// (UNFORGET A2). Checked once the search is done (review of web phase 2: before, the test passed in the pause before the
// app searched at all). Shared products come from the function search_products since PR #67.
test("aShortQueryStaysLocal", async ({ page }) => {
  await start(page);
  const shared: string[] = [];
  page.on("request", (request) => {
    if (/\/rest\/v1\/rpc\/search_products/.test(request.url())) shared.push(request.url());
  });
  const own = page.waitForResponse((response) => /\/rest\/v1\/products\?.*owner_id=not\.is\.null/.test(response.url()));
  await search(page, "a");
  await own;
  await expect(page.getByText(nl("log.results.typeMore"))).toBeVisible();
  await expect(page.getByText(nl("log.results.none"))).toHaveCount(0);
  await expect(page.getByRole("heading", { name: nl("log.results.online") })).toHaveCount(0);
  expect(shared).toEqual([]);
});

// Filled in, the four numbers still say which is which: the label stays next to the value, as in the recipe form
// (UNFORGET A12).
test("theOwnProductFormKeepsItsLabels", async ({ page }) => {
  await start(page);
  await page.getByTestId("log.ownProduct").click();
  for (const [field, key, value] of [
    ["product.add.kcal", "product.add.kcal", "280"],
    ["product.add.protein", "product.add.protein", "3"],
    ["product.add.carbs", "product.add.carbs", "38"],
    ["product.add.fat", "product.add.fat", "12"],
  ]) {
    await page.getByTestId(field).fill(value);
    await expect(page.locator('[data-page="addProduct"]').getByText(nl(key), { exact: true })).toBeVisible();
  }
});

// "ei" and "ui" are foods: two letters search all products (A2).
test("twoLettersSearchAllProducts", async ({ page }) => {
  const product = await sharedProduct("Ei");
  await start(page);
  await search(page, "ei");
  await expect(page.getByRole("button", { name: new RegExp(product.name) })).toBeVisible({ timeout: 10_000 });
});

test("addAnOwnProductAndLogIt", async ({ page }, info) => {
  const user = await start(page);
  await page.getByTestId("log.ownProduct").click();
  await page.getByTestId("product.add.name").fill("Oma's appeltaart");
  await expect(page.getByTestId("product.add.save")).toBeDisabled();
  await page.getByTestId("product.add.kcal").fill("280,44");
  await page.getByTestId("product.add.serving").fill("120");
  await page.screenshot({ path: `test-results/screens/${info.project.name}-eigen-product.png`, fullPage: true });
  await page.getByTestId("product.add.save").click();
  await expect(page.getByTestId("portion.quantity")).toHaveValue("1");
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  await expect(page.getByTestId("day.entry").filter({ hasText: "Oma's appeltaart" })).toBeVisible();
  const { data } = await admin.from("products").select("kcal_100, search_name, owner_id").eq("owner_id", user.id).single();
  expect(data).toEqual({ kcal_100: 280.4, search_name: "oma's appeltaart", owner_id: user.id });
});

const submitProduct = "**/functions/v1/submit-product";

/** The own-product form filled in with a barcode, the share switch on. */
async function ownProductToShare(page: Page) {
  await page.getByTestId("log.ownProduct").click();
  await page.getByTestId("product.add.name").fill("Oma's appeltaart");
  await page.getByTestId("product.add.kcal").fill("280,44");
  // Without a barcode there is nothing to share it under.
  await expect(page.getByTestId("product.add.share")).toHaveCount(0);
  await page.getByTestId("product.add.barcode").fill("8712100849084");
  await page.getByTestId("product.add.share").check();
}

// Shared with everyone for its barcode (UNFORGET S14): the fields go to submit-product, then the own copy is saved.
test("anOwnProductCanBeSharedForItsBarcode", async ({ page }) => {
  const user = await start(page);
  const sent: unknown[] = [];
  await page.route(submitProduct, async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ productID: crypto.randomUUID(), created: true }) });
  });
  await ownProductToShare(page);
  await page.getByTestId("product.add.save").click();
  await expect(page.getByTestId("portion.quantity")).toBeVisible();
  expect(sent).toEqual([expect.objectContaining({ gtin: "8712100849084", name: "Oma's appeltaart", kcal: 280.4, quantityUnit: "g" })]);
  const { data } = await admin.from("products").select("owner_id").eq("owner_id", user.id);
  expect(data).toEqual([{ owner_id: user.id }]);
});

// A share that fails saves nothing half: the form stays, says why, and the user can try again or switch sharing off.
test("aShareThatFailsKeepsTheFormAndSaysSo", async ({ page }) => {
  const user = await start(page);
  await page.route(submitProduct, (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"server_error"}' }));
  await ownProductToShare(page);
  await page.getByTestId("product.add.save").click();
  // Read out, not only shown (review of Fable 5.2 on PR #69).
  await expect(page.getByRole("alert")).toHaveText(nl("product.share.failed"));
  await expect(page.locator('[data-page="addProduct"]')).toBeVisible();
  const { data } = await admin.from("products").select("id").eq("owner_id", user.id);
  expect(data).toEqual([]);
  // Switching sharing off takes the reason away: saving now keeps the product for the user alone.
  await page.getByTestId("product.add.share").uncheck();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// Without a connection the reason says that switching sharing off still saves the product (review of PR #69).
test("aShareWithoutAConnectionSaysSharingCanBeSwitchedOff", async ({ page }) => {
  await start(page);
  await page.route(submitProduct, (route) => route.abort("internetdisconnected"));
  await ownProductToShare(page);
  await page.getByTestId("product.add.save").click();
  await expect(page.getByRole("alert")).toHaveText(nl("product.share.offline"));
});

// The switch goes off with the barcode, so another barcode does not come back already shared (review of PR #69).
test("theShareSwitchGoesOffWithTheBarcode", async ({ page }) => {
  await start(page);
  await ownProductToShare(page);
  await page.getByTestId("product.add.barcode").fill("");
  await expect(page.getByTestId("product.add.share")).toHaveCount(0);
  await page.getByTestId("product.add.barcode").fill("8712100849084");
  await expect(page.getByTestId("product.add.share")).not.toBeChecked();
});

// A shared row from a user was never checked by us: the portion asks to compare it with the package (ARCHITECTURE §5).
test("aProductSharedByAnotherUserAsksToCheckItsValues", async ({ page }) => {
  const product = await sharedProduct("Appeltaart", { source: "user" });
  await start(page);
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await expect(page.getByText(nl("portion.shared.check"))).toBeVisible();
});

// Phase 7: without a connection the portion is logged all the same and waits in this browser, as on the iPhone; it
// arrives once the app can send it.
test("loggingWithoutAConnectionWaitsForIt", async ({ page }) => {
  const user = await start(page);
  const product = await sharedProduct("Banaan");
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.getByTestId("portion.quantity").fill("120");
  await page.route("**/rest/v1/food_entries*", (route) => route.abort("internetdisconnected"));
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/300\s?kcal/);
  const { data } = await admin.from("food_entries").select("id").eq("user_id", user.id);
  expect(data).toEqual([]);
  await page.unroute("**/rest/v1/food_entries*");
  await page.reload();
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/300\s?kcal/, { timeout: 15_000 });
  await expect.poll(async () => (await admin.from("food_entries").select("kcal").eq("user_id", user.id)).data).toEqual([{ kcal: 300 }]);
});

/** Logs a fresh product with the server's answers to writing food entries replaced by `answer`. */
async function logWith(page: Page, name: string, answer: Parameters<Page["route"]>[1]) {
  const product = await sharedProduct(name);
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.route("**/rest/v1/food_entries*", answer);
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
}

const waitingWrites = (page: Page, userID: string) =>
  page.evaluate(
    (key) => (JSON.parse(localStorage.getItem(key) ?? "[]") as { sentAt?: number }[]).filter((write) => write.sentAt === undefined).length,
    `fitling.offline.${userID}.writes`,
  );

// Signing out erases what still waits, so it asks first, as AccountView does on the iPhone.
test("signingOutWithAWaitingLogAsksFirst", async ({ page }) => {
  await start(page);
  await logWith(page, "Peer", (route) => route.abort("internetdisconnected"));
  await page.getByRole("tab", { name: nl("profile.title") }).click();
  await page.getByRole("button", { name: nl("account.title") }).click();
  await page.getByRole("button", { name: nl("account.signOut") }).click();
  await expect(page.getByRole("alertdialog", { name: nl("account.unsynced.title") })).toBeVisible();
  await expect(page.getByText(nl("account.unsynced.body.web"))).toBeVisible();
  await page.getByRole("button", { name: nl("common.cancel") }).click();
  await expect(page.locator('[data-page="account"]')).toBeVisible();
  await page.getByRole("button", { name: nl("account.signOut") }).click();
  await page.getByRole("button", { name: nl("account.unsynced.force") }).click();
  await expect(page.locator('[data-screen="welcome"]')).toBeAttached();
});

// Fable's review of phase 7: a log the server keeps turning down although it answers (a token, a policy) waits, and
// Vandaag says that not everything is saved, until it goes through.
test("aLogTheServerKeepsTurningDownSaysSo", async ({ page }) => {
  const user = await start(page);
  await logWith(page, "Kiwi", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ code: "PGRST301", message: "JWT expired", details: null, hint: null }),
        })
      : route.continue(),
  );
  await expect(page.getByTestId("day.unsaved")).toHaveText(nl("account.unsynced.title"));
  await page.unroute("**/rest/v1/food_entries*");
  await page.reload();
  await expect.poll(async () => (await admin.from("food_entries").select("id").eq("user_id", user.id)).data?.length, { timeout: 15_000 }).toBe(1);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/250\s?kcal/, { timeout: 15_000 });
  await expect(page.getByTestId("day.unsaved")).toHaveCount(0);
});

// A log that waited and is refused for good when it is sent later is told once, not dropped in silence.
test("aWaitingLogRefusedLaterIsTold", async ({ page }) => {
  const user = await start(page);
  await logWith(page, "Mango", (route) => route.abort("internetdisconnected"));
  await page.unroute("**/rest/v1/food_entries*");
  await page.route("**/rest/v1/food_entries*", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ code: "23514", message: "new row violates check constraint", details: null, hint: null }),
        })
      : route.continue(),
  );
  await page.reload();
  // Sent at sign-in and refused: Vandaag says so at once, without another visit.
  await expect(page.getByRole("alertdialog", { name: nl("offline.refused") })).toBeVisible({ timeout: 15_000 });
  expect(await waitingWrites(page, user.id)).toBe(0);
  await page.getByRole("button", { name: nl("common.ok") }).click();
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/0\s?kcal/);
});

// Review: a failed first try must not leave an own copy behind for every retry (FoodDiary keeps its copy).
test("aRetryUsesTheOwnCopyMadeTheFirstTime", async ({ page }) => {
  const user = await start(page);
  const product = await sharedProduct("Rooibos", { kcal_100: null });
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.getByTestId("portion.kcal").fill("2");
  // The server turns the entry down once, for a rule it breaks: that never passes later, so the portion stays to try
  // again and the entry is not kept to be sent.
  await page.route("**/rest/v1/food_entries*", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ code: "23514", message: "new row violates check constraint", details: null, hint: null }),
        })
      : route.continue(),
  );
  await page.getByTestId("portion.save").click();
  await expect(page.getByText(nl("error.server"))).toBeVisible();
  await page.unroute("**/rest/v1/food_entries*");
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  const { data } = await admin.from("products").select("id").eq("owner_id", user.id);
  expect(data).toHaveLength(1);
  const { data: entries } = await admin.from("food_entries").select("id").eq("user_id", user.id);
  expect(entries).toHaveLength(1);
});

// PortionView: without an amount there is nothing to add and nothing to save.
test("anEmptyAmountCannotBeSaved", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Rijst");
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.getByTestId("portion.quantity").fill("");
  await expect(page.getByTestId("portion.save")).toBeDisabled();
  await expect(page.getByTestId("portion.energy")).toHaveCount(0);
});

// Back on the list of the log sheet closes the sheet, as swiping a sheet down on the iPhone; the app stays (UNFORGET S40).
test("backOnTheListClosesTheSheet", async ({ page }) => {
  await start(page);
  await page.goBack();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  await expect(page.getByTestId("day.progress")).toBeVisible();
});

// Saving closes the sheet and takes its screens out of the history too: the next Back is not spent on a sheet that is
// gone (UNFORGET S40).
test("savingLeavesNothingOfTheSheetInTheHistory", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Appelmoes");
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
});

// Saving a log leaves Vandaag where it was: walking back through the history of the sheet does not move the page.
test("savingKeepsThePlaceOnVandaag", async ({ page }) => {
  const user = await createUser({ profile: true, creature: true });
  await signIn(page, user.email);
  const lunch = page.getByTestId("day.add.lunch");
  await expect(lunch).toBeVisible({ timeout: 15_000 });
  await lunch.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const place = await page.evaluate(() => window.scrollY);
  await lunch.click();
  const product = await sharedProduct("Mandarijn");
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await page.getByTestId("portion.save").click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
  // Room for the walk back to land.
  await page.waitForTimeout(500);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - place)).toBeLessThanOrEqual(2);
});

// Back and then the browser's Forward inside the sheet: the portion it pointed to is gone, so the sheet stays on the
// list, and Cancel still closes it (review of PR #62).
test("forwardInTheSheetLeavesCancelWorking", async ({ page }) => {
  await start(page);
  const product = await sharedProduct("Peer");
  await search(page, product.name);
  await page.locator('[data-screen="logFood"]').getByRole("button", { name: new RegExp(product.name) }).click();
  await expect(page.getByTestId("portion.quantity")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("log.search")).toBeVisible();
  await page.goForward();
  await expect(page.getByTestId("log.search")).toBeVisible();
  await page.getByRole("button", { name: nl("common.cancel") }).click();
  await expect(page.locator('[data-screen="logFood"]')).toHaveCount(0);
});
