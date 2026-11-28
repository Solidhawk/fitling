import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "./fixtures";
import { exercise, finishedWorkout, firstProgramme, openTraining } from "./training";
import { admin, nl } from "./users";

// WorkoutTests and ProgressionAdviceTests on iOS: composing and logging a workout (web phase 4).

async function startFirstDay(page: Page) {
  const programme = await firstProgramme();
  await page.getByTestId(`training.program.${programme.id}`).click();
  await page.getByTestId(`training.start.${programme.days[0].id}`).click();
  await expect(page.getByRole("dialog", { name: programme.days[0].name })).toBeVisible({ timeout: 15_000 });
  return programme;
}

async function logSet(page: Page, exerciseID: string, weight: string, reps: string) {
  await page.getByTestId(`workout.weight.${exerciseID}`).fill(weight);
  await page.getByTestId(`workout.reps.${exerciseID}`).fill(reps);
  await page.getByTestId(`workout.log.${exerciseID}`).click();
}

test("aComposedWorkoutStartsAndIsLogged", async ({ page }, info) => {
  const user = await openTraining(page);
  await page.getByTestId("training.compose").click();
  await page.getByTestId("training.compose.focus.push").click();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-samenstellen.png`, fullPage: true });
  const planned = page.locator('[data-testid^="training.compose.exercise."]');
  await expect(planned.first()).toBeVisible();
  const first = (await planned.first().getAttribute("data-testid"))!.replace("training.compose.exercise.", "");
  await page.getByTestId("training.compose.start").click();
  const workout = page.getByRole("dialog", { name: nl("training.focus.push") });
  await expect(workout).toBeVisible({ timeout: 15_000 });
  await logSet(page, first, "40", "10");
  await expect(workout.getByTestId("workout.set")).toHaveCount(1);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-training-loggen.png`, fullPage: true });
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map((violation) => violation.id)).toEqual([]);
  await page.getByTestId("workout.finish").click();
  const records = page.getByRole("alertdialog", { name: nl("training.records.title") });
  if (await records.isVisible().catch(() => false)) await records.getByRole("button", { name: nl("common.ok") }).click();
  await expect(workout).toBeHidden({ timeout: 15_000 });
  await expect(page.getByTestId("training.recent").first()).toContainText(nl("training.focus.push"));
  const { data } = await admin.from("workout_sessions").select("ended_at").eq("user_id", user.id);
  expect(data?.[0]?.ended_at).toBeTruthy();
});

test("aSetNeedsWeightAndReps", async ({ page }) => {
  await openTraining(page);
  await startFirstDay(page);
  const log = page.locator('[data-testid^="workout.log."]').first();
  const exerciseID = (await log.getAttribute("data-testid"))!.replace("workout.log.", "");
  await page.getByTestId(`workout.reps.${exerciseID}`).fill("");
  await expect(log).toBeDisabled();
  await page.getByTestId(`workout.reps.${exerciseID}`).fill("8");
  await page.getByTestId(`workout.weight.${exerciseID}`).fill("");
  await expect(log).toBeDisabled();
});

// Review: what the user types while a set is being saved stays; only the RPE is asked again.
test("whatIsTypedWhileSavingIsKept", async ({ page }) => {
  await openTraining(page);
  await startFirstDay(page);
  const exerciseID = (await page.locator('[data-testid^="workout.log."]').first().getAttribute("data-testid"))!.replace("workout.log.", "");
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/rest/v1/workout_sets*", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await logSet(page, exerciseID, "40", "8");
  await page.getByTestId(`workout.reps.${exerciseID}`).fill("6");
  release();
  await expect(page.getByTestId("workout.set")).toHaveCount(1);
  await expect(page.getByTestId(`workout.reps.${exerciseID}`)).toHaveValue("6");
});

test("restTimerStartsAfterAWorkingSet", async ({ page }) => {
  await openTraining(page);
  await startFirstDay(page);
  const exerciseID = (await page.locator('[data-testid^="workout.log."]').first().getAttribute("data-testid"))!.replace("workout.log.", "");
  // A warm-up set does not start the rest.
  await page.getByRole("switch", { name: nl("training.set.warmup") }).first().check();
  await logSet(page, exerciseID, "20", "10");
  await expect(page.getByTestId("workout.set")).toHaveCount(1);
  await expect(page.getByTestId("workout.rest")).toHaveCount(0);
  await page.getByRole("switch", { name: nl("training.set.warmup") }).first().uncheck();
  await logSet(page, exerciseID, "40", "8");
  await expect(page.getByTestId("workout.rest")).toBeVisible();
  await expect(page.getByTestId("workout.rest")).toContainText(nl("training.rest.title"));
  await page.getByRole("button", { name: nl("training.rest.skip") }).click();
  await expect(page.getByTestId("workout.rest")).toHaveCount(0);
});

// In the gym the phone lies down between sets: the screen stays on during a workout, and the end of a rest vibrates
// where the browser can (UNFORGET A9). Both are stubbed: a test browser has neither.
test("aWorkoutKeepsTheScreenOnAndTheEndOfARestVibrates", async ({ page }) => {
  await page.addInitScript(() => {
    const calls = { locks: 0, vibrations: 0 };
    Object.assign(window, { fitlingCalls: calls });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          calls.locks += 1;
          return { released: false, release: async () => undefined, addEventListener: () => undefined };
        },
      },
    });
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: () => {
        calls.vibrations += 1;
        return true;
      },
    });
  });
  await page.clock.install();
  await openTraining(page);
  await startFirstDay(page);
  const calls = () => page.evaluate(() => (window as unknown as { fitlingCalls: { locks: number; vibrations: number } }).fitlingCalls);
  await expect.poll(async () => (await calls()).locks).toBeGreaterThan(0);
  const exerciseID = (await page.locator('[data-testid^="workout.log."]').first().getAttribute("data-testid"))!.replace("workout.log.", "");
  await logSet(page, exerciseID, "40", "8");
  await expect(page.getByTestId("workout.rest")).toContainText(nl("training.rest.title"));
  expect((await calls()).vibrations).toBe(0);
  await page.clock.fastForward("05:00");
  await expect(page.getByTestId("workout.rest")).toContainText(nl("training.rest.done"));
  await expect.poll(async () => (await calls()).vibrations).toBe(1);
});

test("finishingShowsTheRecords", async ({ page }, info) => {
  const programme = await firstProgramme();
  const items = await admin.from("program_exercises").select("exercise_id").eq("program_day_id", programme.days[0].id).order("position");
  const exerciseID = items.data![0].exercise_id as string;
  await openTraining(page, (userID) => finishedWorkout(userID, exerciseID, 3, [[50, 8]], programme.days[0].id).then(() => undefined));
  await startFirstDay(page);
  await logSet(page, exerciseID, "55", "8");
  await expect(page.getByTestId("workout.set")).toHaveCount(1);
  await page.getByTestId("workout.finish").click();
  const records = page.getByRole("alertdialog", { name: nl("training.records.title") });
  await expect(records).toBeVisible({ timeout: 15_000 });
  await expect(records).toContainText(/55\s?kg/);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-records.png` });
  await records.getByRole("button", { name: nl("common.ok") }).click();
  await expect(records).toBeHidden();
});

test("discardingRemovesTheWorkout", async ({ page }) => {
  const user = await openTraining(page);
  await startFirstDay(page);
  const exerciseID = (await page.locator('[data-testid^="workout.log."]').first().getAttribute("data-testid"))!.replace("workout.log.", "");
  await logSet(page, exerciseID, "40", "8");
  await expect(page.getByTestId("workout.set")).toHaveCount(1);
  await page.getByTestId("workout.options").click();
  await page.getByRole("menuitem", { name: nl("training.workout.discard") }).click();
  await page.getByRole("button", { name: nl("training.workout.discard") }).click();
  // Back on the programme it was started from, as on the iPhone.
  await expect(page.getByRole("button", { name: nl("training.program.start") }).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: nl("training.title"), exact: true }).click();
  await expect(page.getByTestId("training.compose")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("training.resume")).toHaveCount(0);
  const { data } = await admin.from("workout_sets").select("deleted_at").eq("user_id", user.id);
  expect(data?.every((set) => set.deleted_at !== null)).toBe(true);
});

// A discard the server turns down keeps the workout open with its error: closing anyway took the alert away with the
// sheet it lived in (UNFORGET S42). Trying again throws it away.
test("aFailedDiscardKeepsTheWorkoutWithItsError", async ({ page }) => {
  const user = await openTraining(page);
  const programme = await startFirstDay(page);
  let failures = 1;
  await page.route("**/rest/v1/workout_sessions*", (route) =>
    route.request().method() === "PATCH" && failures-- > 0
      ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "unavailable" }) })
      : route.continue(),
  );
  const discard = async () => {
    await page.getByTestId("workout.options").click();
    await page.getByRole("menuitem", { name: nl("training.workout.discard") }).click();
    await page.getByRole("button", { name: nl("training.workout.discard") }).click();
  };
  await discard();
  await expect(page.getByRole("alertdialog", { name: nl("error.server") })).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button").click();
  await expect(page.getByRole("dialog", { name: programme.days[0].name })).toBeVisible();
  await discard();
  await expect(page.getByRole("dialog", { name: programme.days[0].name })).toBeHidden({ timeout: 15_000 });
  const { data } = await admin.from("workout_sessions").select("deleted_at").eq("user_id", user.id);
  expect(data?.map((session) => session.deleted_at !== null)).toEqual([true]);
});

// Review Focus: a workout open on two devices shows the sets logged on the other one, with their exercise.
test("setsFromAnotherDeviceAreShown", async ({ page }) => {
  const curl = await exercise("Dumbbell curl");
  const user = await openTraining(page);
  await startFirstDay(page);
  await page.getByTestId("workout.options").click();
  await page.getByRole("menuitem", { name: nl("training.workout.later") }).click();
  await page.getByRole("button", { name: nl("training.title"), exact: true }).click();
  await expect(page.getByTestId("training.resume")).toBeVisible({ timeout: 15_000 });
  const session = await admin.from("workout_sessions").select("id").eq("user_id", user.id).is("ended_at", null).single();
  const stored = await admin.from("workout_sets").insert({
    id: crypto.randomUUID(),
    user_id: user.id,
    session_id: session.data!.id,
    exercise_id: curl.id,
    position: 0,
    weight_kg: 12,
    reps: 10,
    is_warmup: false,
    updated_at: new Date().toISOString(),
  });
  if (stored.error) throw stored.error;
  await page.reload();
  await page.getByRole("tab", { name: nl("training.title") }).click();
  await page.getByTestId("training.resume").click();
  await expect(page.getByTestId(`workout.exercise.${curl.id}`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("workout.set")).toHaveCount(1);
});

// Logged sets scroll under the bar of the workout: the bar stays on top, so its buttons take the tap, not a set.
test("theWorkoutBarStaysAboveTheSetsUnderIt", async ({ page }) => {
  const user = await openTraining(page);
  await startFirstDay(page);
  const exerciseID = (await page.locator('[data-testid^="workout.log."]').first().getAttribute("data-testid"))!.replace("workout.log.", "");
  const session = await admin.from("workout_sessions").select("id").eq("user_id", user.id).is("ended_at", null).single();
  const stored = await admin.from("workout_sets").insert(
    Array.from({ length: 14 }, (_, position) => ({
      id: crypto.randomUUID(),
      user_id: user.id,
      session_id: session.data!.id,
      exercise_id: exerciseID,
      position,
      weight_kg: 40,
      reps: 8,
      is_warmup: false,
      updated_at: new Date().toISOString(),
    })),
  );
  if (stored.error) throw stored.error;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId("workout.set")).toHaveCount(14, { timeout: 15_000 });
  const onTop = await page.getByTestId("workout.set").nth(8).evaluate((element) => {
    const sheet = element.closest(".sheet")!;
    const bar = sheet.querySelector(".nav-bar")!.getBoundingClientRect();
    sheet.scrollBy(0, element.getBoundingClientRect().top - bar.top - 5);
    const y = bar.top + Math.min(10, bar.height / 2);
    return document.elementFromPoint(bar.left + bar.width / 2, y)?.closest(".nav-bar") !== null;
  });
  expect(onTop).toBe(true);
});

// The same with the workout open and the app coming back to the front, as on a phone: no reload needed (UNFORGET S42).
test("setsFromAnotherDeviceShowWhenTheAppComesBack", async ({ page }) => {
  const curl = await exercise("Dumbbell curl");
  const user = await openTraining(page);
  await startFirstDay(page);
  const session = await admin.from("workout_sessions").select("id").eq("user_id", user.id).is("ended_at", null).single();
  const stored = await admin.from("workout_sets").insert({
    id: crypto.randomUUID(),
    user_id: user.id,
    session_id: session.data!.id,
    exercise_id: curl.id,
    position: 0,
    weight_kg: 12,
    reps: 10,
    is_warmup: false,
    updated_at: new Date().toISOString(),
  });
  if (stored.error) throw stored.error;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId(`workout.exercise.${curl.id}`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("workout.set")).toHaveCount(1);
});

// An exercise that is gone once read back, while its sheet is open in a workout: the sheet keeps only the way back,
// instead of the error screen of the whole app (bug-echo of UNFORGET S42).
test("anExerciseGoneWhileItsSheetIsOpenLeavesTheWayBack", async ({ page }) => {
  const id = crypto.randomUUID();
  const user = await openTraining(page, async (userID) => {
    const own = await admin.from("exercises").insert({
      id,
      owner_id: userID,
      name: { nl: "Eigen oefening" },
      kind: "isolation",
      load_type: "external",
      equipment: "dumbbell",
      primary_muscles: ["biceps"],
      default_step_kg: 1,
      updated_at: new Date().toISOString(),
    });
    if (own.error) throw own.error;
  });
  const programme = await startFirstDay(page);
  const session = await admin.from("workout_sessions").select("id").eq("user_id", user.id).is("ended_at", null).single();
  const stored = await admin.from("workout_sets").insert({
    id: crypto.randomUUID(),
    user_id: user.id,
    session_id: session.data!.id,
    exercise_id: id,
    position: 0,
    weight_kg: 12,
    reps: 10,
    is_warmup: false,
    updated_at: new Date().toISOString(),
  });
  if (stored.error) throw stored.error;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByTestId(`workout.exercise.${id}`).click();
  // The sheet over the workout, with the exercise's name as its title (small and large).
  const sheet = page.locator(".sheet .sheet");
  await expect(sheet.getByRole("heading", { name: "Eigen oefening" }).first()).toBeVisible();
  const stamp = new Date().toISOString();
  const removed = await admin.from("exercises").update({ deleted_at: stamp, updated_at: stamp }).eq("id", id);
  if (removed.error) throw removed.error;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(sheet.getByRole("heading", { name: "Eigen oefening" })).toHaveCount(0);
  await expect(page.locator('[data-screen="failed"]')).toHaveCount(0);
  await expect(sheet.locator('[data-page="exerciseProgress"] .nav-back')).toBeVisible();
  // The keyboard keeps working in it: Tab stays in the sheet, and Escape closes the sheet and only the sheet (review of
  // PR #61).
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.closest(".sheet .sheet") !== null)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: programme.days[0].name })).toBeVisible();
});
