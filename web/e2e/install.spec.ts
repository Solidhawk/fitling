import { expect, test } from "./fixtures";
import { admin, createUser, nl } from "./users";

// The phone's browser instead of the home screen: Safari on an iPhone and Chrome on an Android phone
// (playwright.config.ts). The app only shows how to put it on the home screen, with the steps of that browser.
test.use({ homeScreen: false });

const instagram =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 389.0.0.29.87 (iPhone15,2; iOS 18_5; nl_NL; nl; scale=3.00; 1179x2556; 754227411)";

test("the phone's browser shows the steps to the home screen instead of the app", async ({ page }, info) => {
  await page.goto("./");
  const screen = page.locator('[data-screen="install"]');
  await expect(screen).toBeVisible();
  if (info.project.name.startsWith("webkit")) {
    await expect(screen.getByRole("heading", { name: nl("install.title.ios") })).toBeVisible();
    await expect(screen.getByText(nl("install.ios.safari.share"))).toBeVisible();
    await expect(screen.getByText(nl("install.ios.addToHomeScreen"))).toBeVisible();
  } else {
    await expect(screen.getByRole("heading", { name: nl("install.title.android") })).toBeVisible();
    await expect(screen.getByText(nl("install.android.chrome.menu"))).toBeVisible();
  }
  await expect(page.getByTestId("welcome.email")).toHaveCount(0);
});

test.describe("inside another app", () => {
  test.use({ userAgent: instagram });

  test("a browser inside Instagram sends to Safari, with the link to copy", async ({ page }) => {
    await page.goto("./");
    const screen = page.locator('[data-screen="install"]');
    await expect(screen.getByText(nl("install.ios.elsewhere.open"))).toBeVisible();
    await expect(screen.getByText("http://localhost:4173/fitling/", { exact: true })).toBeVisible();
    await expect(screen.getByRole("button", { name: nl("install.copy") })).toBeVisible();
  });
});

// The link in the reset email opens in the browser: the app on the home screen has its own storage and never gets
// it. So the new password is set there, and then the way to the home screen shows.
test("a reset link from the email still sets the new password in the browser", async ({ page }) => {
  const user = await createUser({ profile: true, creature: true });
  const { data, error } = await admin.auth.admin.generateLink({
    type: "recovery",
    email: user.email,
    options: { redirectTo: "http://localhost:4173/fitling/" },
  });
  if (error) throw error;
  await page.goto(data.properties.action_link);
  const sheet = page.getByRole("dialog", { name: nl("auth.reset.title") });
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  await sheet.getByLabel(nl("auth.reset.field")).fill("een-nieuw-lang-wachtwoord-2");
  await sheet.getByRole("button", { name: nl("auth.reset.submit") }).click();
  await expect(sheet).toHaveCount(0);
  // The browser is signed out again (the app does nothing behind this screen), and says what to do now.
  const screen = page.locator('[data-screen="install"]');
  await expect(screen.getByText(nl("install.passwordChanged"))).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("fitling-session"))).toBeNull();
});

// An old or used link comes back with an error instead of a session: said on this screen, not silently dropped.
test("an expired link from the email says so", async ({ page }) => {
  await page.goto("./#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
  await expect(page.locator('[data-screen="install"]').getByText(nl("install.linkFailed"))).toBeVisible();
  // Said once: the error leaves the address, so loading the page again shows the screen without it.
  await expect(page).toHaveURL("http://localhost:4173/fitling/");
  await page.reload();
  await expect(page.locator('[data-screen="install"]')).toBeVisible();
  await expect(page.getByText(nl("install.linkFailed"))).toHaveCount(0);
});
