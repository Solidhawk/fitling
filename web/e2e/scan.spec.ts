import { expect, type Page, test } from "./fixtures";
import { createUser, ean13, nl, sharedProduct, signIn } from "./users";

const lookupProduct = "**/functions/v1/lookup-product";

/** On Vandaag, the scanner open from the log sheet for breakfast. */
async function startScanning(page: Page) {
  const user = await createUser({ profile: true, creature: true });
  await signIn(page, user.email);
  await page.getByTestId("day.add.breakfast").click({ timeout: 15_000 });
  await page.getByTestId("log.scan").click();
  await expect(page.locator('[data-screen="scan"]')).toBeVisible();
}

/** The same code with a wrong check digit, as a camera can misread it. */
function misread(gtin: string): string {
  return gtin.slice(0, -1) + ((Number(gtin.at(-1)) + 1) % 10);
}

async function type(page: Page, code: string) {
  await page.getByTestId("scan.manual").fill(code);
  await page.getByTestId("scan.manual.submit").click();
}

// ScanTests on iOS. The camera cannot be driven in CI; the typed code goes the same way.
test("withoutACameraTheCodeCanBeTyped", async ({ page }, info) => {
  await startScanning(page);
  await expect(page.getByText(nl("scan.unavailable"))).toBeVisible();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-scannen.png` });
});

// A typed code that is no barcode says so, without asking the server; a misread from the camera stays silent (UNFORGET A3).
test("aTypedCodeThatIsNoBarcodeSaysSo", async ({ page }) => {
  await startScanning(page);
  let asked = 0;
  await page.route(lookupProduct, (route) => {
    asked += 1;
    return route.continue();
  });
  await type(page, "12345");
  // Read out, and the field says it is wrong (review of Fable 5.2 on PR #71).
  await expect(page.getByRole("alert")).toHaveText(nl("scan.manual.invalid"));
  await expect(page.getByTestId("scan.manual")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator('[data-screen="scan"]')).toBeVisible();
  expect(asked).toBe(0);
});

// While a code is looked up the sheet says so, so the camera does not seem dead (A3).
// Every code here is made up (ean13 starts with 2, a shop's own range), and every lookup is answered by the test: a
// request left open when a test ended reached the real lookup-product, which stored what Open Food Facts knows of a
// real barcode, and the next test found that product (the merged run of PR #71).
test("lookingUpACodeShowsThatItIsBusy", async ({ page }) => {
  await startScanning(page);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(lookupProduct, async (route) => {
    await answered;
    await route.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not_found"}' });
  });
  await type(page, ean13());
  await expect(page.getByText(nl("scan.lookingUp"))).toBeVisible();
  answer();
  await expect(page.getByRole("alertdialog", { name: nl("scan.unknown.title") })).toBeVisible();
  await expect(page.getByText(nl("scan.lookingUp"))).toHaveCount(0);
});

test("scanOfAKnownProductOpensThePortion", async ({ page }) => {
  const gtin = ean13();
  const product = await sharedProduct("Hagelslag", { gtin });
  await startScanning(page);
  let asked = 0;
  await page.route(lookupProduct, (route) => {
    asked += 1;
    return route.continue();
  });
  await type(page, gtin);
  await expect(page.getByTestId("portion.quantity")).toBeVisible();
  await expect(page.locator('[data-page="portion"] .nav-title')).toHaveText(product.name);
  expect(asked).toBe(0);
});

test("scanOfAnUnknownProductOffersToAddIt", async ({ page }) => {
  const gtin = ean13();
  await startScanning(page);
  await page.route(lookupProduct, (route) => route.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not_found"}' }));
  await type(page, gtin);
  await expect(page.getByRole("alertdialog", { name: nl("scan.unknown.title") })).toBeVisible();
  await page.getByRole("button", { name: nl("scan.unknown.add") }).click();
  await expect(page.getByTestId("product.add.barcode")).toHaveValue(gtin);
});

// A misread (a wrong check digit) is not looked up and asks nothing, and the scanner keeps reading: the next code is
// looked up (review of web phase 2: before, the test passed before the app had done anything).
test("misreadIsIgnored", async ({ page }) => {
  const gtin = ean13();
  await startScanning(page);
  const looked: string[] = [];
  await page.route(lookupProduct, (route) => {
    looked.push(route.request().postData() ?? "");
    return route.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not_found"}' });
  });
  await type(page, misread(gtin));
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator('[data-screen="scan"]')).toBeVisible();
  await type(page, gtin);
  await expect(page.getByRole("alertdialog", { name: nl("scan.unknown.title") })).toBeVisible();
  expect(looked).toHaveLength(1);
  expect(looked[0]).toContain(gtin);
});

test("scanWhileOfflineKeepsTheBarcode", async ({ page }) => {
  await startScanning(page);
  await page.route(lookupProduct, (route) => route.abort("internetdisconnected"));
  await type(page, ean13());
  await expect(page.getByRole("alertdialog", { name: nl("common.connection.title") })).toBeVisible();
  await expect(page.getByText(nl("scan.offline.body"))).toBeVisible();
});
