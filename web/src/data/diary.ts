import type { SupabaseClient } from "@supabase/supabase-js";
import type { FitlingCore, IsoDay, MenuRecipe, QuantityUnit } from "../core/fitlingCore";
import { failure } from "./failure";
import { keep, kept, keptAnswer, rowsBetween, send } from "./offline";
import { allRows, type Keyset } from "./pages";
import { type Product, productName, productsByID } from "./products";
import { addDays } from "../day";

export type Meal = "breakfast" | "lunch" | "dinner" | "snack";
export const meals: Meal[] = ["breakfast", "lunch", "dinner", "snack"];

/** One thing eaten, as it was when it was logged (FoodEntry on iOS): a later change to the product leaves it as it is. */
export interface FoodEntry {
  id: string;
  consumedOn: IsoDay;
  meal: Meal;
  productID?: string;
  recipeID?: string;
  name: string;
  quantity: number;
  quantityUnit: QuantityUnit;
  kcal: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  updatedAt: string;
}

type Row = Record<string, unknown>;
type KeptRow = Row & { id: string };

function maybe(value: unknown): number | undefined {
  return value === null || value === undefined ? undefined : Number(value);
}

function entryFromRow(row: Row): FoodEntry {
  return {
    id: row.id as string,
    consumedOn: row.consumed_on as string,
    meal: row.meal as Meal,
    productID: (row.product_id as string | null) ?? undefined,
    recipeID: (row.recipe_id as string | null) ?? undefined,
    name: row.name as string,
    quantity: Number(row.quantity),
    quantityUnit: row.quantity_unit as QuantityUnit,
    kcal: Number(row.kcal),
    proteinG: maybe(row.protein_g),
    carbsG: maybe(row.carbs_g),
    fatG: maybe(row.fat_g),
    updatedAt: row.updated_at as string,
  };
}

function inOrder(rows: Row[]): FoodEntry[] {
  return rows.map(entryFromRow).sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
}

/**
 * What was logged on a day, in the order it was logged (FoodDiary.entries); without a connection as this browser last
 * knew it, with what was logged here since.
 */
export async function entriesOn(client: SupabaseClient, day: IsoDay): Promise<FoodEntry[]> {
  const rows = await rowsBetween("food_entries", day, day, async () => {
    const { data, error } = await client.from("food_entries").select("*").eq("consumed_on", day).is("deleted_at", null).order("updated_at");
    if (error) throw failure(error);
    return data as KeptRow[];
  });
  return inOrder(rows);
}

/**
 * What was logged from `first` through `last`, for the partner's days; a partner that was not folded in for months
 * reads every entry since.
 */
export async function entriesBetween(client: SupabaseClient, first: IsoDay, last: IsoDay): Promise<FoodEntry[]> {
  const rows = await rowsBetween(
    "food_entries",
    first,
    last,
    async () =>
      (await allRows(
        () =>
          client
            .from("food_entries")
            .select("*")
            .gte("consumed_on", first)
            .lte("consumed_on", last)
            .is("deleted_at", null) as unknown as Keyset,
      )) as KeptRow[],
  );
  return inOrder(rows);
}

/**
 * The meal to log again (LogFoodViewModel.again, UNFORGET A7): the latest day within six days before `day` that had it,
 * with what was eaten then, in the order it was logged; nothing when `day` has that meal already.
 */
export async function mealAgain(client: SupabaseClient, core: FitlingCore, meal: Meal, day: IsoDay): Promise<{ day: IsoDay; entries: FoodEntry[] } | undefined> {
  // The days FoodLog.againDays looks back over, and the day itself: a meal it has already is not offered again.
  const entries = await entriesBetween(client, addDays(day, -6), day);
  const found = core.againDay({ meal, day, logged: entries.map((entry) => ({ day: entry.consumedOn, meal: entry.meal })) }).day;
  if (!found) return undefined;
  return { day: found, entries: entries.filter((entry) => entry.consumedOn === found && entry.meal === meal) };
}

/**
 * Logs what was eaten then once more, as it was then (FoodDiary.logAgain): the same names and values, also when a
 * product changed since, in the same order. Without a connection it waits, as a log does.
 */
export async function logAgain(client: SupabaseClient, userID: string, entries: FoodEntry[], meal: Meal, day: IsoDay, now: Date): Promise<void> {
  for (const [index, entry] of entries.entries()) {
    const row = {
      id: crypto.randomUUID(),
      user_id: userID,
      consumed_on: day,
      meal,
      product_id: entry.productID ?? null,
      recipe_id: entry.recipeID ?? null,
      name: entry.name,
      quantity: entry.quantity,
      quantity_unit: entry.quantityUnit,
      kcal: entry.kcal,
      protein_g: entry.proteinG ?? null,
      carbs_g: entry.carbsG ?? null,
      fat_g: entry.fatG ?? null,
      // A millisecond apart, so the day lists them in the order they were logged then.
      updated_at: new Date(now.getTime() + index).toISOString(),
    };
    await send(client, { table: "food_entries", kind: "insert", row });
  }
}

/** Days with a finished workout from `first` through `last`. */
export async function workoutDaysBetween(client: SupabaseClient, first: IsoDay, last: IsoDay): Promise<IsoDay[]> {
  const rows = await allRows(
    () =>
      client
        .from("workout_sessions")
        .select("id, performed_on")
        .gte("performed_on", first)
        .lte("performed_on", last)
        .not("ended_at", "is", null)
        .is("deleted_at", null) as unknown as Keyset,
  );
  return [...new Set(rows.map((row) => row.performed_on as string))];
}

/** Water is added in glasses of this size (DayViewModel.glassMl). */
export const glassMl = 250;

/** The glasses of a day, with what this browser logged or took back since and has not sent yet. */
function glassesOn(client: SupabaseClient, day: IsoDay): Promise<KeptRow[]> {
  return rowsBetween("water_entries", day, day, async () => {
    const { data, error } = await client
      .from("water_entries")
      .select("id, consumed_on, amount_ml, updated_at")
      .eq("consumed_on", day)
      .is("deleted_at", null);
    if (error) throw failure(error);
    return data as KeptRow[];
  });
}

export async function waterOn(client: SupabaseClient, day: IsoDay): Promise<number> {
  return (await glassesOn(client, day)).reduce((total, row) => total + Number(row.amount_ml), 0);
}

/**
 * Takes the newest glass of the day back, as a deletion marker (FoodDiary.removeLastWater); a day without water stays
 * as it is. Without a connection it waits, as a glass does.
 */
export async function removeLastWater(client: SupabaseClient, day: IsoDay, now: Date): Promise<void> {
  const glasses = await glassesOn(client, day);
  const last = glasses.reduce<KeptRow | undefined>(
    (newest, row) => (!newest || Date.parse(row.updated_at as string) > Date.parse(newest.updated_at as string) ? row : newest),
    undefined,
  );
  if (!last) return;
  const moment = now.toISOString();
  await send(client, { table: "water_entries", kind: "update", row: { id: last.id, deleted_at: moment, updated_at: moment } });
}

/**
 * One glass at a time, so two devices that log water add up instead of colliding (FoodDiary.addWater). Without a
 * connection the glass waits in this browser and is sent later.
 */
export async function addWater(client: SupabaseClient, userID: string, day: IsoDay, now: Date, amountMl = glassMl): Promise<void> {
  await send(client, {
    table: "water_entries",
    kind: "insert",
    row: { id: crypto.randomUUID(), user_id: userID, consumed_on: day, amount_ml: amountMl, updated_at: now.toISOString() },
  });
}

/** A deletion is a marker; the iPhone's sync removes the row there too. Without a connection it waits, as a log does. */
export async function deleteEntry(client: SupabaseClient, id: string, now: Date): Promise<void> {
  const moment = now.toISOString();
  await send(client, { table: "food_entries", kind: "update", row: { id, deleted_at: moment, updated_at: moment } });
}

/**
 * Gives a logged entry another amount and meal (FoodDiary.update, UNFORGET A6). What it holds scales from what it was
 * logged with, so a product changed since does not change it. Throws the text key of the reason when the row would be
 * refused; without a connection the change waits, as a log does.
 */
export async function updateEntry(
  client: SupabaseClient,
  core: FitlingCore,
  entry: FoodEntry,
  change: { quantity: number; meal: Meal },
  now: Date,
): Promise<void> {
  const logged = { kcal: entry.kcal, proteinG: entry.proteinG, carbsG: entry.carbsG, fatG: entry.fatG };
  const { quantity, nutrients, problem } = core.entryEdit({ logged, quantity: entry.quantity, newQuantity: change.quantity });
  if (!nutrients || quantity === undefined) throw new Error(problem === "tooLittle" ? "portion.tooLittle" : "portion.tooMuch");
  const row = {
    id: entry.id,
    meal: change.meal,
    quantity,
    kcal: nutrients.kcal,
    protein_g: nutrients.proteinG ?? null,
    carbs_g: nutrients.carbsG ?? null,
    fat_g: nutrients.fatG ?? null,
    updated_at: now.toISOString(),
  };
  await send(client, { table: "food_entries", kind: "update", row });
}

/**
 * A recipe logged straight from the log sheet (FoodDiary.logRecipe, UNFORGET A7): as servings, under its title, with
 * the recipe it came from, holding its values per serving times the servings. Throws the text key of the reason when
 * the row would be refused; without a connection it waits, as a log does.
 */
export async function logRecipe(
  client: SupabaseClient,
  core: FitlingCore,
  entry: {
    userID: string;
    recipe: Pick<MenuRecipe, "id" | "kcalPerServing" | "proteinGPerServing" | "carbsGPerServing" | "fatGPerServing">;
    title: string;
    servings: number;
    meal: Meal;
    day: IsoDay;
    now: Date;
  },
): Promise<void> {
  const { recipe } = entry;
  const perServing = { kcal: recipe.kcalPerServing, proteinG: recipe.proteinGPerServing, carbsG: recipe.carbsGPerServing, fatG: recipe.fatGPerServing };
  const { quantity, nutrients, problem } = core.entryEdit({ logged: perServing, quantity: 1, newQuantity: entry.servings });
  if (!nutrients || quantity === undefined) throw new Error(problem === "tooLittle" ? "portion.tooLittle" : "portion.tooMuch");
  const row = {
    id: crypto.randomUUID(),
    user_id: entry.userID,
    consumed_on: entry.day,
    meal: entry.meal,
    product_id: null,
    recipe_id: recipe.id,
    // At most the 200 characters a name may have, as FoodLog.storedName on the iPhone: an own recipe's title has no limit.
    name: Array.from(entry.title).slice(0, 200).join(""),
    quantity,
    quantity_unit: "serving",
    kcal: nutrients.kcal,
    protein_g: nutrients.proteinG ?? null,
    carbs_g: nutrients.carbsG ?? null,
    fat_g: nutrients.fatG ?? null,
    updated_at: entry.now.toISOString(),
  };
  await send(client, { table: "food_entries", kind: "insert", row });
}

/**
 * Stores what `quantity` of the product adds to the day, as it is now (FoodDiary.log); without a connection it waits in
 * this browser and is sent later. Throws when the product has no kcal or the amount cannot be worked out.
 */
export async function logProduct(
  client: SupabaseClient,
  core: FitlingCore,
  entry: { userID: string; product: Product; quantity: number; unit: QuantityUnit; meal: Meal; day: IsoDay; now: Date },
): Promise<FoodEntry> {
  const { product } = entry;
  const stored = core.logEntry({
    name: productName(core, product),
    quantity: entry.quantity,
    unit: entry.unit,
    servingSize: product.servingSize,
    per100: { kcal: product.kcal100, proteinG: product.protein100, carbsG: product.carbs100, fatG: product.fat100 },
  });
  if (!stored) throw new Error("error.server");
  const row = {
    id: crypto.randomUUID(),
    user_id: entry.userID,
    consumed_on: entry.day,
    meal: entry.meal,
    product_id: product.id,
    name: stored.name,
    quantity: stored.quantity,
    quantity_unit: entry.unit,
    kcal: stored.nutrients.kcal,
    protein_g: stored.nutrients.proteinG ?? null,
    carbs_g: stored.nutrients.carbsG ?? null,
    fat_g: stored.nutrients.fatG ?? null,
    updated_at: entry.now.toISOString(),
  };
  await send(client, { table: "food_entries", kind: "insert", row });
  // First under Recent at once, also without a connection, as on the iPhone where Recent comes from the diary on the
  // device; the next read from the server replaces the list.
  const recents = keptAnswer<Product[]>("recents");
  if (recents) {
    const { limit } = core.recentProducts({ logged: [] });
    keep("recents", [product, ...recents.filter((known) => known.id !== product.id)].slice(0, limit));
  }
  return entryFromRow(row);
}

/** The last different products the user logged, newest first (FoodDiary.recentProducts). */
export async function recentProducts(client: SupabaseClient, core: FitlingCore): Promise<Product[]> {
  return kept("recents", () => recentFromServer(client, core));
}

async function recentFromServer(client: SupabaseClient, core: FitlingCore): Promise<Product[]> {
  const { data, error } = await client
    .from("food_entries")
    .select("product_id, updated_at")
    .not("product_id", "is", null)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw failure(error);
  const { ids, limit } = core.recentProducts({
    logged: (data as Row[]).map((row) => ({ productID: row.product_id as string, updatedAtMs: Date.parse(row.updated_at as string) })),
  });
  return (await productsByID(client, ids)).slice(0, limit);
}

/** What the user usually eats at this meal, from the newest 200 entries of that meal (FoodDiary.usualProducts). */
export async function usualProducts(client: SupabaseClient, core: FitlingCore, meal: Meal): Promise<Product[]> {
  return kept(`usual.${meal}`, async () => {
    const { data, error } = await client
      .from("food_entries")
      .select("product_id, consumed_on, updated_at")
      .eq("meal", meal)
      .not("product_id", "is", null)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) throw failure(error);
    const { ids, limit } = core.usualProducts({
      logged: (data as Row[]).map((row) => ({
        productID: row.product_id as string,
        day: row.consumed_on as string,
        updatedAtMs: Date.parse(row.updated_at as string),
      })),
    });
    return (await productsByID(client, ids)).slice(0, limit);
  });
}

async function favoriteRows(client: SupabaseClient, productID?: string): Promise<Row[]> {
  const query = client.from("favorite_products").select("id, product_id").is("deleted_at", null);
  const { data, error } = await (productID ? query.eq("product_id", productID) : query);
  if (error) throw failure(error);
  return data as Row[];
}

export async function favoriteProducts(client: SupabaseClient): Promise<Product[]> {
  return kept("favorites", async () => {
    const ids = [...new Set((await favoriteRows(client)).map((row) => row.product_id as string))];
    return productsByID(client, ids);
  });
}

export async function isFavorite(client: SupabaseClient, productID: string): Promise<boolean> {
  const ids = await kept("favoriteIDs", async () => (await favoriteRows(client)).map((row) => row.product_id as string));
  return ids.includes(productID);
}

/** Whether the product was a favourite when this browser last knew, without asking the server; undefined if it never knew. */
export function keptFavorite(productID: string): boolean | undefined {
  return keptAnswer<string[]>("favoriteIDs")?.includes(productID);
}

/** On: one row; off: every row for the product gets deleted_at (FoodDiary.setFavorite). */
export async function setFavorite(client: SupabaseClient, userID: string, product: Product, favorite: boolean, now: Date): Promise<void> {
  const existing = await favoriteRows(client, product.id);
  const moment = now.toISOString();
  const { error } = favorite
    ? existing.length > 0
      ? { error: null }
      : await client.from("favorite_products").insert({ id: crypto.randomUUID(), user_id: userID, product_id: product.id, updated_at: moment })
    : await client
        .from("favorite_products")
        .update({ deleted_at: moment, updated_at: moment })
        .in(
          "id",
          existing.map((row) => row.id as string),
        );
  if (error) throw failure(error);
  // In what this browser keeps too, so the star and the log sheet show it without a connection (review of PR #63); the
  // next read from the server replaces both.
  const ids = keptAnswer<string[]>("favoriteIDs");
  if (ids) keep("favoriteIDs", [...ids.filter((id) => id !== product.id), ...(favorite ? [product.id] : [])]);
  const favorites = keptAnswer<Product[]>("favorites");
  if (favorites) keep("favorites", [...(favorite ? [product] : []), ...favorites.filter((known) => known.id !== product.id)]);
}
