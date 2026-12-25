import { expect, test } from "@playwright/test";

let errors;
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

test("a wardrobe goes from a sentence to a locked quote", async ({ page }) => {
  await page.goto("/");
  await page.locator("#startText").fill("ארון הזזה, רוחב שני מטר, גובה שתיים ארבעים, עומק שישים, עם ארבע מגירות");
  await page.getByRole("button", { name: "בנו לי את הארון" }).click();
  await expect(page.locator("#sum")).toHaveText("ארון הזזה 200 × 240 × 60 ס״מ");
  await expect(page.locator("#planGl canvas")).toBeVisible();

  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  await expect(page.locator("#dlg .total")).toHaveCount(0); // no price before the sizes are confirmed
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  await expect(page.locator("#dlg .total")).toContainText("₪");
  await expect(page.locator("#dlg .warn")).toBeVisible(); // prices must be marked as synthetic

  await page.getByLabel("שם").fill("לקוח בדיקה");
  await page.getByLabel("טלפון").fill("000");
  await page.locator("#send button").first().click();

  const card = page.locator(".card", { hasText: "לקוח בדיקה" });
  await card.click();
  await expect(page.locator("#l0")).toBeEnabled();
  await page.locator("#fwd").click();
  await card.click();
  await expect(page.locator("#l0")).toBeDisabled();
});

test("a click before the code has loaded does not lose the customer's text", async ({ page }) => {
  let release;
  const held = new Promise((r) => (release = r));
  await page.route("**/catalog.json", async (route) => { await held; await route.continue(); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#startText").fill("ארון הזזה, רוחב שני מטר");
  await page.locator("#startText").press("Enter");
  release();
  await expect(page.locator("#startForm .go")).toBeEnabled();
  await expect(page.locator("#startText")).toHaveValue("ארון הזזה, רוחב שני מטר");
});

test("an impossible height is refused and explained", async ({ page }) => {
  await page.goto("/#plan");
  await page.locator("#c-height").fill("500");
  await page.locator("#c-height").press("Tab");
  await expect(page.locator("#log")).toContainText("280");
  await expect(page.locator("#c-height")).toHaveValue("240");
});

test("the site reaches its own backend", async ({ request }) => {
  const reply = await request.get("/api/health");
  expect(reply.status()).toBe(200);
  const { status, environment } = await reply.json();
  expect(status).toBe("ok");
  expect(environment).toBe(process.env.EXPECT_ENVIRONMENT ?? "local");
});
