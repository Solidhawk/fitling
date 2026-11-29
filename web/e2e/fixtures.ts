import { test as base } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

/**
 * Every test, with what went wrong inside the page printed next to a failure: an exception in a screen leaves an
 * empty page, and the assertion alone does not say why. Swift says why the rules stopped (a fatal error) on stderr,
 * which the app passes to console.warn (fitlingCore.ts). A page that no longer answers, stuck in a loop, leaves no
 * error and no snapshot, so that is said too, and so is every request that failed.
 */
export const test = base.extend<{ homeScreen: boolean; fromHomeScreen: void; openFoodFacts: void; pageErrors: void }>({
  /**
   * Opened from the home screen, as everyone uses the app on a phone: in the phone's browser it only shows how to put
   * it there (install.ts). A test of that screen sets this to false.
   */
  homeScreen: [true, { option: true }],
  fromHomeScreen: [
    async ({ context, homeScreen }, use) => {
      if (homeScreen) {
        await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { configurable: true, get: () => true }));
      }
      await use();
    },
    { auto: true },
  ],
  /**
   * The local Supabase runs the Edge Functions, and search-open-food-facts asks the real Open Food Facts: every search
   * finds nothing there, unless a test answers for itself (a route added later goes first).
   */
  openFoodFacts: [
    async ({ page }, use) => {
      await page.route("**/functions/v1/search-open-food-facts", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: '{"products":[]}' }),
      );
      await use();
    },
    { auto: true },
  ],
  pageErrors: [
    async ({ page }, use, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
      page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") errors.push(`${message.type()}: ${message.text()}`);
      });
      page.on("crash", () => errors.push("the page crashed"));
      // Which file a "Failed to load resource" was: the console does not say.
      page.on("requestfailed", (request) => errors.push(`request failed: ${request.url()} (${request.failure()?.errorText ?? "?"})`));
      await use();
      if (info.status === info.expectedStatus) return;
      // A page the test itself closed is not a page that hangs.
      const answers =
        page.isClosed() ||
        (await Promise.race([
          page.evaluate(() => true).catch(() => false),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2_000)),
        ]));
      if (!answers) errors.push("the page does not answer");
      if (errors.length > 0) console.log(`${info.project.name} › ${info.title}: errors in the page\n${errors.join("\n")}`);
    },
    { auto: true },
  ],
});
