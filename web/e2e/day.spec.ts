import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "./fixtures";
import { admin, createUser, foodEntry, localDay, nl, nlCount, signIn } from "./users";

/** Signed in with a profile (2760 kcal) and a partner; the app opens on Vandaag. */
async function start(page: Page) {
  const user = await createUser({ profile: true, creature: true });
  await signIn(page, user.email);
  await expect(page.getByTestId("day.progress")).toBeVisible({ timeout: 15_000 });
  return user;
}

// vite preview sends the gzipped rules with Content-Encoding, so the browser unpacks them; a server that hands them over
// as they are (application/gzip) leaves that to the app, which unpacks them with DecompressionStream (useCore.ts).
// That way is checked here, in Safari too: otherwise WebAssembly would refuse the bytes and Vandaag would not show.
test("theAppUnpacksTheRulesItself", async ({ page }) => {
  const packed = readFileSync(new URL("../public/fitling-core.wasm.gz", import.meta.url));
  expect([...packed.subarray(0, 2)]).toEqual([0x1f, 0x8b]);
  let served = 0;
  await page.route("**/fitling-core.wasm.gz*", async (route) => {
    served += 1;
    await route.fulfill({ status: 200, contentType: "application/gzip", body: packed });
  });
  await start(page);
  expect(served).toBe(1);
});

function daysBefore(count: number): string {
  const date = new Date();
  date.setDate(date.getDate() - count);
  return localDay(date);
}

// DayOverviewTests on iOS.
test("usesTheTargetsThatAppliedOnThatDay", async ({ page }, info) => {
  const user = await start(page);
  await admin.from("target_history").insert({
    user_id: user.id,
    effective_on: daysBefore(3),
    kcal_target: 2000,
    protein_target_g: 120,
    carbs_target_g: 250,
    fat_target_g: 70,
    updated_at: new Date().toISOString(),
  });
  await expect(page.getByTestId("day.progress")).toContainText(/2\.760\s?kcal/);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-vandaag-leeg.png` });
  await page.getByRole("button", { name: nl("day.previous") }).click();
  await expect(page.getByTestId("day.progress")).toContainText(/2\.000\s?kcal/);
});

test("reportsUnknownMacros", async ({ page }) => {
  const user = await start(page);
  await foodEntry(user.id, { consumed_on: localDay(), protein_g: null });
  await page.reload();
  await expect(page.getByText(nlCount("day.unknown.protein %lld", 1))).toBeVisible({ timeout: 15_000 });
});

// MacroBlocks: the empty part is the colour with white at 65% over it (35% colour, as color-mix on iOS), without
// color-mix(), which Safari before 16.2 does not know: there the whole background fell away, and the ink lettering stood
// on the dark ground.
test("aMacroBlockFillsWithoutColorMix", async ({ page }) => {
  const user = await start(page);
  // 64 of the 128 g of protein: half.
  await foodEntry(user.id, { consumed_on: localDay(), protein_g: 64 });
  await page.reload();
  const block = page.locator('[data-macro="targets.protein"]');
  await expect(block).toBeVisible({ timeout: 15_000 });
  const look = await block.evaluate((element) => {
    const style = getComputedStyle(element);
    return { inline: element.getAttribute("style") ?? "", image: style.backgroundImage, colour: style.backgroundColor };
  });
  expect(look.inline).not.toContain("color-mix");
  expect(look.image).toContain("rgba(255, 255, 255, 0) 50%");
  expect(look.image).toContain("rgba(255, 255, 255, 0.65) 50%");
  // --protein.
  expect(look.colour).toBe("rgb(255, 123, 107)");
});

// The partner is the card's alone: when folding the days into it fails on the server, the day still shows, without the
// partner, and no message stands in the way (review of web phase 2).
test("aPartnerThatCannotBeFoldedDoesNotHoldUpTheDay", async ({ page }) => {
  const user = await createUser({ profile: true, creature: true });
  await foodEntry(user.id, { consumed_on: localDay(), name: "Roggebrood" });
  await page.route("**/rest/v1/workout_sessions*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await signIn(page, user.email);
  await expect(page.getByTestId("day.progress")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Roggebrood")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  // The card without the partner: plain white, as for someone without one.
  await expect(page.getByTestId("day.progress")).not.toHaveClass(/day-card-partner/);
});

// A day that cannot be read offers to try again, instead of a spinner that never ends (UNFORGET A4).
test("aDayThatCannotBeReadOffersToTryAgain", async ({ page }) => {
  const user = await createUser({ profile: true, creature: true });
  await page.route("**/rest/v1/food_entries*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await signIn(page, user.email);
  const retry = page.getByRole("button", { name: nl("common.connection.retry") });
  await expect(retry).toBeVisible({ timeout: 15_000 });
  // Read out when it replaces the spinner (review of Fable 5.2 on PR #71).
  await expect(page.getByRole("alert")).toHaveText(nl("error.server"));
  await page.unroute("**/rest/v1/food_entries*");
  await retry.click();
  await expect(page.getByTestId("day.progress")).toBeVisible();
});

test("waterAddsUp", async ({ page }) => {
  await start(page);
  await page.getByTestId("water.add").click();
  await expect(page.getByTestId("water.amount")).toHaveText(/250\s?ml/);
  await page.getByTestId("water.add").click();
  await expect(page.getByTestId("water.amount")).toHaveText(/500\s?ml/);
});

test("mealsAreKeptApartAndDeletedEntriesDisappear", async ({ page }, info) => {
  const user = await start(page);
  await foodEntry(user.id, { consumed_on: localDay(), meal: "breakfast", name: "Havermout", kcal: 300 });
  await foodEntry(user.id, { consumed_on: localDay(), meal: "lunch", name: "Soep", kcal: 150 });
  await page.reload();
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/300\s?kcal/, { timeout: 15_000 });
  await expect(page.getByTestId("day.kcal.lunch")).toHaveText(/150\s?kcal/);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-vandaag-gelogd.png`, fullPage: true });
  // With the keyboard: the delete button after the row slides into view when it has the focus.
  await page.getByRole("button", { name: nl("day.delete") }).first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Havermout")).toHaveCount(0);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/0\s?kcal/);
  const { data } = await admin.from("food_entries").select("deleted_at").eq("user_id", user.id).eq("name", "Havermout").single();
  expect(data?.deleted_at).not.toBeNull();
});

// Phase 7: without a connection a deletion waits, as a log does; the entry is gone here, and later on the server too.
test("aDeletionWithoutAConnectionWaits", async ({ page }) => {
  const user = await start(page);
  await foodEntry(user.id, { consumed_on: localDay(), meal: "breakfast", name: "Havermout", kcal: 300 });
  await page.reload();
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/300\s?kcal/, { timeout: 15_000 });
  await page.route("**/rest/v1/food_entries*", (route) => route.abort("internetdisconnected"));
  await page.getByRole("button", { name: nl("day.delete") }).first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Havermout")).toHaveCount(0);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/0\s?kcal/);
  const waiting = await admin.from("food_entries").select("deleted_at").eq("user_id", user.id).single();
  expect(waiting.data?.deleted_at).toBeNull();
  await page.unroute("**/rest/v1/food_entries*");
  await page.reload();
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/0\s?kcal/, { timeout: 15_000 });
  await expect
    .poll(async () => (await admin.from("food_entries").select("deleted_at").eq("user_id", user.id).single()).data?.deleted_at ?? null)
    .not.toBeNull();
});

// Tapped, a logged entry opens with its amount and meal; what it holds scales from what it was logged with, not from
// the product as it is now (UNFORGET A6).
test("aLoggedEntryCanBeChanged", async ({ page }, info) => {
  const user = await start(page);
  await foodEntry(user.id, { consumed_on: localDay(), meal: "breakfast", name: "Havermout", quantity: 50, kcal: 185, protein_g: 6.5, carbs_g: 30, fat_g: 3.5 });
  await page.reload();
  await page.getByTestId("day.entry").filter({ hasText: "Havermout" }).click({ timeout: 15_000 });
  const sheet = page.getByRole("dialog", { name: "Havermout" });
  await expect(sheet.getByTestId("entry.edit.quantity")).toHaveValue("50");
  await expect(sheet.getByRole("radio", { name: nl("meal.breakfast") })).toHaveAttribute("aria-checked", "true");
  await sheet.getByTestId("entry.edit.quantity").fill("100");
  await expect(sheet.getByTestId("entry.edit.energy")).toHaveText(/370\s?kcal/);
  await sheet.getByRole("radio", { name: nl("meal.lunch") }).click();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-item-aanpassen.png` });
  await sheet.getByRole("button", { name: nl("common.save") }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("day.kcal.lunch")).toHaveText(/370\s?kcal/);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/0\s?kcal/);
  await expect
    .poll(async () => (await admin.from("food_entries").select("quantity, meal, kcal, protein_g, carbs_g, fat_g").eq("user_id", user.id).single()).data)
    .toEqual({ quantity: 100, meal: "lunch", kcal: 370, protein_g: 13, carbs_g: 60, fat_g: 7 });
});

// An amount the row cannot hold says why and cannot be saved; Cancel leaves the entry as it was.
test("aChangeTheDatabaseWouldRefuseSaysWhy", async ({ page }) => {
  const user = await start(page);
  await foodEntry(user.id, { consumed_on: localDay(), meal: "breakfast", name: "Rozijnen", quantity: 30, kcal: 90 });
  await page.reload();
  await page.getByTestId("day.entry").filter({ hasText: "Rozijnen" }).click({ timeout: 15_000 });
  const sheet = page.getByRole("dialog", { name: "Rozijnen" });
  await sheet.getByTestId("entry.edit.quantity").fill("0,04");
  await expect(sheet.getByTestId("entry.edit.problem")).toHaveText(nl("portion.tooLittle"));
  await expect(sheet.getByRole("button", { name: nl("common.save") })).toBeDisabled();
  await sheet.getByRole("button", { name: nl("common.cancel") }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("day.kcal.breakfast")).toHaveText(/90\s?kcal/);
});

test("swipingAnEntryLeftShowsDelete", async ({ page }) => {
  const user = await start(page);
  await foodEntry(user.id, { consumed_on: localDay(), meal: "snack", name: "Appel", kcal: 52 });
  await page.reload();
  const row = page.getByTestId("day.entry").filter({ hasText: "Appel" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  // The snack row lies below the fold on a phone, and the tab bar covers the bottom: in the middle of the screen.
  await row.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const box = (await row.boundingBox())!;
  await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 140, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  // A screen reader hears which entry the button deletes, not only "Verwijderen" for each of them.
  await expect(page.getByRole("button", { name: nl("day.delete") })).toHaveAccessibleDescription(/Appel/);
  await page.getByRole("button", { name: nl("day.delete") }).click();
  await expect(page.getByText("Appel")).toHaveCount(0);
});

// A glass tapped by mistake comes off again; on a day without water there is nothing to take back (UNFORGET A6).
test("aGlassCanBeTakenBack", async ({ page }, info) => {
  const user = await start(page);
  const remove = page.getByRole("button", { name: nl("water.remove") });
  await expect(remove).toBeDisabled();
  await page.getByTestId("water.add").click();
  await expect(page.getByTestId("water.amount")).toHaveText(/250\s?ml/);
  await page.getByTestId("water.add").click();
  await expect(page.getByTestId("water.amount")).toHaveText(/500\s?ml/);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-water.png` });
  await remove.click();
  await expect(page.getByTestId("water.amount")).toHaveText(/250\s?ml/);
  await expect
    .poll(async () => (await admin.from("water_entries").select("id").eq("user_id", user.id).is("deleted_at", null)).data?.length)
    .toBe(1);
});

test("theFutureCannotBeShown", async ({ page }) => {
  await start(page);
  await expect(page.getByRole("button", { name: nl("day.next") })).toBeDisabled();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(nl("day.today"));
});

test("theCardShowsThePartnersMood", async ({ page }) => {
  await start(page);
  await expect(page.locator(".day-card-mood")).toContainText("Uiltje");
  await expect(page.locator(".day-card .partner-canvas")).toBeVisible();
});

test.describe("around midnight in Tokyo", () => {
  // Without summer time, so 23.59 is the same offset all year.
  test.use({ timezoneId: "Asia/Tokyo" });

  /**
   * Yesterday in Tokyo. A fake clock set to that evening is never ahead of the real one, so the session from signing in
   * never looks expired to supabase-js, which would otherwise refresh it before every request.
   */
  function tokyoYesterday(): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date(Date.now() - 86_400_000));
  }

  function dayAfter(day: string, count: number): string {
    const [year, month, date] = day.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, date + count)).toISOString().slice(0, 10);
  }

  // A meal logged at 23.59 belongs to that day; at 00.01 the next day starts empty (Review Focus).
  test("dayFollowsTheBrowsersDate", async ({ page }) => {
    const user = await start(page);
    const day = tokyoYesterday();
    await foodEntry(user.id, { consumed_on: day, meal: "dinner", name: "Laat avondeten", kcal: 400 });
    await page.clock.setFixedTime(new Date(`${day}T23:59:00+09:00`));
    await page.reload();
    await expect(page.getByText("Laat avondeten")).toBeVisible({ timeout: 15_000 });
    await page.clock.setFixedTime(new Date(`${dayAfter(day, 1)}T00:01:00+09:00`));
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(nl("day.today"), { timeout: 15_000 });
    await expect(page.getByTestId("day.progress")).toBeVisible();
    await expect(page.getByText("Laat avondeten")).toHaveCount(0);
    await page.getByRole("button", { name: nl("day.previous") }).click();
    await expect(page.getByText("Laat avondeten")).toBeVisible();
  });

  /** Signed in on `day` at 23.57 in Tokyo, with a dinner logged that evening. */
  async function eveningOf(page: Page, day: string, setClock: (time: Date) => Promise<void>) {
    const user = await createUser({ profile: true, creature: true });
    await foodEntry(user.id, { consumed_on: day, meal: "dinner", name: "Laat avondeten", kcal: 400 });
    await setClock(new Date(`${day}T23:57:00+09:00`));
    await signIn(page, user.email);
    await expect(page.getByText("Laat avondeten")).toBeVisible({ timeout: 15_000 });
    return user;
  }

  // Open since the evening: past midnight Vandaag moves on to the new day by itself, so breakfast does not land on
  // yesterday (UNFORGET S40).
  test("vandaagMovesOnAtMidnight", async ({ page }) => {
    await eveningOf(page, tokyoYesterday(), (time) => page.clock.install({ time }));
    await page.clock.fastForward("05:00");
    await expect(page.getByText("Laat avondeten")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(nl("day.today"));
    await expect(page.getByRole("button", { name: nl("day.next") })).toBeDisabled();
  });

  // Coming back to the tab after midnight is enough. The fixed clock keeps the timers out of it.
  test("backInTheTabAfterMidnightShowsTheNewDay", async ({ page }) => {
    const day = tokyoYesterday();
    await eveningOf(page, day, (time) => page.clock.setFixedTime(time));
    await page.clock.setFixedTime(new Date(`${dayAfter(day, 1)}T00:01:00+09:00`));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText("Laat avondeten")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(nl("day.today"));
  });

  // A log sheet open at midnight closes when Vandaag moves on: what was being logged would otherwise land on a day the
  // screen no longer shows.
  test("aLogSheetOpenAtMidnightCloses", async ({ page }) => {
    await eveningOf(page, tokyoYesterday(), (time) => page.clock.install({ time }));
    await page.getByTestId("day.add.dinner").click();
    await expect(page.getByTestId("log.search")).toBeVisible();
    await page.clock.fastForward("05:00");
    await expect(page.getByTestId("log.search")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(nl("day.today"));
  });

  // Woken past midnight with the tab in front, before any timer or event: the first tap moves on, and nothing is
  // written on yesterday.
  test("aTapPastMidnightDoesNotLogOnYesterday", async ({ page }) => {
    const day = tokyoYesterday();
    const user = await eveningOf(page, day, (time) => page.clock.setFixedTime(time));
    await page.clock.setFixedTime(new Date(`${dayAfter(day, 1)}T00:01:00+09:00`));
    await page.getByTestId("water.add").click();
    await expect(page.getByText("Laat avondeten")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(nl("day.today"));
    const { data, error } = await admin.from("water_entries").select("id").eq("user_id", user.id).eq("consumed_on", day);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  // Looking back on purpose: that day stays when the date moves on.
  test("aDayLookedBackAtStaysPastMidnight", async ({ page }) => {
    const day = tokyoYesterday();
    const user = await eveningOf(page, day, (time) => page.clock.install({ time }));
    await foodEntry(user.id, { consumed_on: dayAfter(day, -1), meal: "lunch", name: "De dag ervoor gegeten", kcal: 300 });
    await page.getByRole("button", { name: nl("day.previous") }).click();
    await expect(page.getByText("De dag ervoor gegeten")).toBeVisible({ timeout: 15_000 });
    await page.clock.fastForward("05:00");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    // Room for a wrong move to land before looking.
    await page.waitForTimeout(1000);
    await expect(page.getByText("De dag ervoor gegeten")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(nl("day.today"));
    await expect(page.getByRole("button", { name: nl("day.next") })).toBeEnabled();
  });
});

// Review: tapping back twice quickly shows the second day, even when the first day's answer comes in last.
test("switchingDaysQuicklyShowsTheLastDay", async ({ page }) => {
  const user = await start(page);
  await foodEntry(user.id, { consumed_on: daysBefore(1), name: "Gisteren gegeten" });
  await foodEntry(user.id, { consumed_on: daysBefore(2), name: "De dag ervoor gegeten" });
  await page.route(`**/rest/v1/food_entries*consumed_on=eq.${daysBefore(1)}*`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.getByRole("button", { name: nl("day.previous") }).click();
  await page.getByRole("button", { name: nl("day.previous") }).click();
  await expect(page.getByText("De dag ervoor gegeten")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByText("De dag ervoor gegeten")).toBeVisible();
  await expect(page.getByText("Gisteren gegeten", { exact: true })).toHaveCount(0);
});
