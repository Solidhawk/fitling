import { readFile } from "node:fs/promises";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, test } from "vitest";
import { type FitlingCore, loadCore } from "../core/fitlingCore";
import {
  addWater,
  deleteEntry,
  entriesOn,
  favoriteProducts,
  isFavorite,
  logAgain,
  logProduct,
  logRecipe,
  mealAgain,
  recentProducts,
  usualProducts,
  removeLastWater,
  setFavorite,
  updateEntry,
  waterOn,
} from "./diary";
import { type Product, productFromRow, searchProducts } from "./products";

// Against the local Supabase that CI starts (never the real project); FoodLogTests on iOS.
const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_KEY;
const day = "2026-11-24";

describe.skipIf(!url || !key || !serviceKey)("the food diary on the server", () => {
  let core: FitlingCore;
  let admin: SupabaseClient;

  beforeAll(async () => {
    const file = await readFile(new URL("../../public/fitling-core.wasm", import.meta.url));
    core = await loadCore(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
  });

  async function user() {
    const email = `diary-${crypto.randomUUID()}@fitling.test`;
    const password = "lang-genoeg-wachtwoord-1";
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    const client = createClient(url!, key!, { auth: { persistSession: false } });
    const signIn = await client.auth.signInWithPassword({ email, password });
    if (signIn.error) throw signIn.error;
    return { id: created.data.user.id, client };
  }

  /** A shared product, as the Edge Function stores it; users cannot write those themselves. */
  async function shared(name: string, values: Partial<Record<string, unknown>> = {}): Promise<Product> {
    const row = {
      id: crypto.randomUUID(),
      source: "off",
      name: { nl: name },
      search_name: core.searchKey({ text: name }).key,
      quantity_unit: "g",
      kcal_100: 250,
      protein_100: 10,
      carbs_100: 30,
      fat_100: 8,
      updated_at: new Date().toISOString(),
      ...values,
    };
    const { error } = await admin.from("products").insert(row);
    if (error) throw error;
    return productFromRow(row);
  }

  test("loggingStoresASnapshotOfNameAndValues", async () => {
    const { id, client } = await user();
    const product = await shared(`Volkorenbrood ${crypto.randomUUID()}`);
    const entry = await logProduct(client, core, { userID: id, product, quantity: 35.04, unit: "g", meal: "breakfast", day, now: new Date() });
    expect(entry).toMatchObject({ name: product.name.nl, quantity: 35, kcal: 87.6, proteinG: 3.5, meal: "breakfast" });
    await admin.from("products").update({ kcal_100: 999 }).eq("id", product.id);
    expect((await entriesOn(client, day))[0].kcal).toBe(87.6);
  });

  test("servingsUseTheServingSize", async () => {
    const { id, client } = await user();
    const product = await shared(`Muesli ${crypto.randomUUID()}`, { serving_size: 45 });
    const entry = await logProduct(client, core, { userID: id, product, quantity: 2, unit: "serving", meal: "breakfast", day, now: new Date() });
    expect(entry.kcal).toBe(225);
  });

  test("unknownMacrosAreStoredAsUnknown", async () => {
    const { id, client } = await user();
    const product = await shared(`Thee ${crypto.randomUUID()}`, { protein_100: null, carbs_100: null, fat_100: null, kcal_100: 1 });
    await logProduct(client, core, { userID: id, product, quantity: 250, unit: "g", meal: "snack", day, now: new Date() });
    const [entry] = await entriesOn(client, day);
    expect(entry.proteinG).toBeUndefined();
    expect(entry.fatG).toBeUndefined();
  });

  test("recentShowsEachProductOnce", async () => {
    const { id, client } = await user();
    const bread = await shared(`Brood ${crypto.randomUUID()}`);
    const cheese = await shared(`Kaas ${crypto.randomUUID()}`);
    for (const [product, minutes] of [[bread, 1], [cheese, 2], [bread, 3]] as const) {
      await logProduct(client, core, { userID: id, product, quantity: 50, unit: "g", meal: "lunch", day, now: new Date(Date.UTC(2026, 10, 24, 12, minutes)) });
    }
    expect((await recentProducts(client, core)).map((product) => product.id)).toEqual([bread.id, cheese.id]);
  });

  // What someone usually eats at a meal comes first in its log sheet (FoodDiary.usualProducts, review of the app by
  // Fable 5.2): logged there on three different days.
  test("theUsualProductsOfAMealComeFirst", async () => {
    const { id, client } = await user();
    const oats = await shared(`Havermout ${crypto.randomUUID()}`);
    const bread = await shared(`Brood ${crypto.randomUUID()}`);
    for (const [index, date] of ["2026-11-22", "2026-11-23", "2026-11-24"].entries()) {
      const now = new Date(Date.UTC(2026, 10, 24, 8, index));
      await logProduct(client, core, { userID: id, product: oats, quantity: 60, unit: "g", meal: "breakfast", day: date, now });
      await logProduct(client, core, { userID: id, product: bread, quantity: 70, unit: "g", meal: "lunch", day: date, now });
    }
    expect((await usualProducts(client, core, "breakfast")).map((product) => product.id)).toEqual([oats.id]);
    expect((await usualProducts(client, core, "lunch")).map((product) => product.id)).toEqual([bread.id]);
    expect(await usualProducts(client, core, "dinner")).toEqual([]);
  });

  test("favoritesCanBeSetAndCleared", async () => {
    const { id, client } = await user();
    const product = await shared(`Yoghurt ${crypto.randomUUID()}`);
    await setFavorite(client, id, product, true, new Date());
    await setFavorite(client, id, product, true, new Date());
    expect((await favoriteProducts(client)).map((favorite) => favorite.id)).toEqual([product.id]);
    await setFavorite(client, id, product, false, new Date());
    expect(await isFavorite(client, product.id)).toBe(false);
  });

  test("searchFindsOwnProductsFirstAndAddsOnlineOnes", async () => {
    const { client } = await user();
    const word = `zoekwoord${crypto.randomUUID().slice(0, 8)}`;
    const online = await shared(`${word} gedeeld`);
    const known = productFromRow({ id: crypto.randomUUID(), owner_id: null, source: "off", name: { nl: `${word} eerder` }, search_name: `${word} eerder` });
    const found = await searchProducts(client, core, word, [known]);
    expect(found.own.map((product) => product.id)).toEqual([known.id]);
    expect(found.online.map((product) => product.id)).toEqual([online.id]);
  });

  // One imatch per word on the user's own products, as the server function does for shared ones (review of Fable 5.2).
  test("ownProductsAreFoundByEveryWordInAnyOrder", async () => {
    const { id, client } = await user();
    const word = `eigen${crypto.randomUUID().slice(0, 8)}`;
    const own = {
      id: crypto.randomUUID(),
      owner_id: id,
      source: "user",
      name: { nl: `Melk ${word} halfvolle` },
      search_name: `melk ${word} halfvolle`,
      quantity_unit: "g",
      kcal_100: 47,
      updated_at: new Date().toISOString(),
    };
    const { error } = await client.from("products").insert(own);
    expect(error).toBeNull();
    const found = await searchProducts(client, core, `halfvolle melk ${word}`, []);
    expect(found.own.map((product) => product.id)).toEqual([own.id]);
  });

  test("aShortQueryStaysLocal", async () => {
    const { client } = await user();
    await shared("a gedeeld kort");
    expect((await searchProducts(client, core, "a", [])).online).toEqual([]);
  });

  test("aSearchTermIsTakenLiterally", async () => {
    const { client } = await user();
    const word = crypto.randomUUID().slice(0, 8);
    const odd = await shared(`Mix ${word} (a+b) [50%] *x*. ^$|?{2} \\_`);
    // In a LIKE pattern PostgREST reads "*" as "%": three of them would find every product.
    for (const wildcard of ["%%%", "***", "...", ".*."]) {
      expect((await searchProducts(client, core, wildcard, [])).online).toEqual([]);
    }
    const found = await searchProducts(client, core, `${word} (a+b) [50%] *x*. ^$|?{2} \\_`, []);
    expect(found.online.map((product) => product.id)).toEqual([odd.id]);
  });

  test("waterFromTwoDevicesAddsUp", async () => {
    const { id, client } = await user();
    await Promise.all([addWater(client, id, day, new Date()), addWater(client, id, day, new Date())]);
    expect(await waterOn(client, day)).toBe(500);
  });

  // The last glass of the day comes off, the newest first; another day keeps its water (UNFORGET A6).
  test("theLastGlassOfTheDayCanBeTakenBack", async () => {
    const { id, client } = await user();
    await addWater(client, id, day, new Date(Date.UTC(2026, 10, 24, 9)));
    await addWater(client, id, day, new Date(Date.UTC(2026, 10, 24, 10)), 500);
    await addWater(client, id, "2026-11-25", new Date(Date.UTC(2026, 10, 25, 11)));
    await removeLastWater(client, day, new Date());
    expect(await waterOn(client, day)).toBe(250);
    await removeLastWater(client, day, new Date());
    await removeLastWater(client, day, new Date());
    expect(await waterOn(client, day)).toBe(0);
    expect(await waterOn(client, "2026-11-25")).toBe(250);
  });

  // A logged entry takes another amount and meal; what it holds scales from what it was logged with, not from the
  // product as it is now (UNFORGET A6).
  test("aLoggedEntryCanBeChanged", async () => {
    const { id, client } = await user();
    const product = await shared(`Brood ${crypto.randomUUID()}`);
    const entry = await logProduct(client, core, { userID: id, product, quantity: 35, unit: "g", meal: "breakfast", day, now: new Date() });
    await admin.from("products").update({ kcal_100: 999 }).eq("id", product.id);
    await updateEntry(client, core, entry, { quantity: 70, meal: "lunch" }, new Date());
    const [changed] = await entriesOn(client, day);
    expect(changed).toMatchObject({ id: entry.id, quantity: 70, meal: "lunch", kcal: 175, proteinG: 7, carbsG: 21, fatG: 5.6 });
  });

  test("anAmountTheDatabaseWouldRefuseIsNotSent", async () => {
    const { id, client } = await user();
    const product = await shared(`Kaas ${crypto.randomUUID()}`);
    const entry = await logProduct(client, core, { userID: id, product, quantity: 35, unit: "g", meal: "lunch", day, now: new Date() });
    await expect(updateEntry(client, core, entry, { quantity: 0.04, meal: "lunch" }, new Date())).rejects.toThrow("portion.tooLittle");
    expect((await entriesOn(client, day))[0].quantity).toBe(35);
  });

  // A recipe logged straight from the log sheet: its values per serving times the servings, under its title, as servings
  // (UNFORGET A7).
  test("aRecipeIsLoggedDirectly", async () => {
    const { id, client } = await user();
    const { data, error } = await admin
      .from("recipes")
      .select("id, title, kcal_per_serving, protein_g_per_serving, carbs_g_per_serving, fat_g_per_serving")
      .is("owner_id", null)
      .limit(1)
      .single();
    if (error) throw error;
    const recipe = {
      id: data.id as string,
      kcalPerServing: Number(data.kcal_per_serving),
      proteinGPerServing: Number(data.protein_g_per_serving),
      carbsGPerServing: Number(data.carbs_g_per_serving),
      fatGPerServing: Number(data.fat_g_per_serving),
    };
    const title = (data.title as { nl: string }).nl;
    await logRecipe(client, core, { userID: id, recipe, title, servings: 2, meal: "dinner", day, now: new Date() });
    const [entry] = await entriesOn(client, day);
    expect(entry).toMatchObject({ recipeID: recipe.id, name: title, quantity: 2, quantityUnit: "serving", meal: "dinner" });
    expect(entry.kcal).toBe(Math.round(recipe.kcalPerServing * 2 * 10) / 10);
    // An own recipe's title has no limit; the entry keeps the 200 characters a name may have (review of Fable 5.2 on #79).
    await logRecipe(client, core, { userID: id, recipe, title: "Ovenschotel ".repeat(30), servings: 1, meal: "lunch", day, now: new Date() });
    const lunch = (await entriesOn(client, day)).find((logged) => logged.meal === "lunch");
    expect(Array.from(lunch?.name ?? "")).toHaveLength(200);
    await expect(logRecipe(client, core, { userID: id, recipe, title, servings: 0.04, meal: "dinner", day, now: new Date() })).rejects.toThrow(
      "portion.tooLittle",
    );
  });

  // A meal from an earlier day is logged again as it was then: the same names and values, also when the product changed
  // since, in the order it was logged (UNFORGET A7).
  test("aMealIsLoggedAgainAsItWasThen", async () => {
    const { id, client } = await user();
    const bread = await shared(`Brood ${crypto.randomUUID()}`);
    const cheese = await shared(`Kaas ${crypto.randomUUID()}`);
    const before = "2026-11-22";
    await logProduct(client, core, { userID: id, product: bread, quantity: 70, unit: "g", meal: "breakfast", day: before, now: new Date(Date.UTC(2026, 10, 22, 8, 0)) });
    await logProduct(client, core, { userID: id, product: cheese, quantity: 20, unit: "g", meal: "breakfast", day: before, now: new Date(Date.UTC(2026, 10, 22, 8, 1)) });
    await logProduct(client, core, { userID: id, product: cheese, quantity: 30, unit: "g", meal: "lunch", day: before, now: new Date(Date.UTC(2026, 10, 22, 12, 0)) });
    await admin.from("products").update({ kcal_100: 999 }).eq("id", bread.id);

    const again = await mealAgain(client, core, "breakfast", day);
    expect(again?.day).toBe(before);
    expect(again?.entries.map((entry) => entry.name)).toEqual([bread.name.nl, cheese.name.nl]);
    await logAgain(client, id, again!.entries, "breakfast", day, new Date());
    const logged = await entriesOn(client, day);
    expect(logged.map((entry) => [entry.name, entry.meal, entry.quantity, entry.kcal, entry.productID])).toEqual([
      [bread.name.nl, "breakfast", 70, 175, bread.id],
      [cheese.name.nl, "breakfast", 20, 50, cheese.id],
    ]);
    expect(await mealAgain(client, core, "dinner", day)).toBeUndefined();
    // Logged again, breakfast is not offered once more: a second tap would log it twice (review of Fable 5.2 on #77).
    expect(await mealAgain(client, core, "breakfast", day)).toBeUndefined();
  });

  test("deletedEntriesDisappear", async () => {
    const { id, client } = await user();
    const product = await shared(`Appel ${crypto.randomUUID()}`);
    const entry = await logProduct(client, core, { userID: id, product, quantity: 100, unit: "g", meal: "snack", day, now: new Date() });
    await deleteEntry(client, entry.id, new Date());
    expect(await entriesOn(client, day)).toEqual([]);
  });
});
