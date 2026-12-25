import { expect, test } from "@playwright/test";

const LIMITS = { width: [1200, 4000], height: [1800, 2800], depth: [600, 700], door_width: [600, 1200], section_width: [250, 1200] };
const CONFIG = { limits_mm: { sliding: LIMITS, hinged: LIMITS }, items: [] };

let errors;
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

test("a wardrobe goes from a sentence to a sent request", async ({ page, request }) => {
  await page.goto("/");
  await page.locator("#startText").fill("ארון הזזה, רוחב שני מטר, גובה שתיים ארבעים, עומק שישים, עם ארבע מגירות");
  await page.getByRole("button", { name: "בנו לי את הארון" }).click();
  await expect(page.locator("#sum")).toHaveText("ארון הזזה 200 × 240 × 60 ס״מ");
  await expect(page.locator("#planGl canvas")).toBeVisible();

  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  await expect(page.locator("#dlg .total")).toHaveCount(0); // no price before the sizes are confirmed
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  const { database } = await (await request.get("/api/health")).json();
  if (process.env.CI) expect(database).toBe("ok"); // never take the short path there
  if (database !== "ok") { await expect(page.locator("#dlg .fail")).toContainText("עוד לא פעילה"); return; }

  await expect(page.locator("#dlg .total")).toHaveText("המחיר יגיע מהנגר"); // synthetic prices stay hidden
  await page.getByLabel("שם", { exact: true }).fill("לקוח בדיקה");
  await page.getByLabel("טלפון").fill("050-5550101");
  await page.getByLabel("עיר").fill("חיפה");
  await page.getByLabel("קומה").fill("3");
  await page.getByRole("button", { name: "שליחה לנגר" }).click();
  await expect(page.getByRole("heading", { name: "הבקשה נשלחה לנגר" })).toBeFocused();
});

test("a failed save keeps the wardrobe and can be tried again", async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort());
  await page.goto("/#plan");
  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  await expect(page.locator("#dlg .fail")).toContainText("אפשר לנסות שוב");
  await expect(page.getByRole("button", { name: "המידות נכונות" })).toBeFocused();
});

test("a late answer never lands on a newer wardrobe", async ({ page }) => {
  let release;
  const held = new Promise((r) => (release = r));
  await page.route("**/api/config", (route) => route.fulfill({ json: CONFIG }));
  await page.route("**/api/requests", (route) => route.fulfill({ json: { link_code: "x" } }));
  await page.route("**/api/requests/me/draft", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/requests/me/confirm", async (route) => { await held; await route.fulfill({ json: { price_range: null } }); });
  await page.goto("/#plan");
  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  await page.getByRole("button", { name: "חזרה לתיקון" }).click();
  await page.locator("#c-height").fill("230");
  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  const answered = page.waitForResponse("**/api/requests/me/confirm");
  release();
  await answered;
  await page.waitForTimeout(200);
  await expect(page.locator("#send")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "המידות נכונות" })).toBeEnabled();
});

test("contact details saved by an older version are removed", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("nagar-cards", JSON.stringify([{ id: "R1", name: "ישן", tel: "050-5550101", stage: 0, at: 0 }])));
  await page.goto("/#workshop");
  await expect(page.locator(".card", { hasText: "ישן" })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("nagar-cards"))).not.toContain("050");
});

test("an approved range is shown as an estimate", async ({ page }) => {
  const answer = (json) => (route) => route.fulfill({ json });
  await page.route("**/api/config", answer(CONFIG));
  await page.route("**/api/requests", answer({ link_code: "x" }));
  await page.route("**/api/requests/me/draft", answer({}));
  await page.route("**/api/requests/me/confirm", answer({ price_range: [9700, 13100] }));
  await page.goto("/#plan");
  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  await expect(page.locator("#dlg .total")).toHaveText("9,700 עד 13,100 ₪");
  await expect(page.locator("#dlg")).toContainText("הערכה בלבד");
});

test("a sent quote is locked in the workshop demo", async ({ page }) => {
  await page.goto("/#workshop");
  const card = page.locator(".card", { hasText: "לקוח לדוגמה 01" });
  await card.click();
  await expect(page.locator("#dlg .warn")).toBeVisible(); // demo prices must be marked as synthetic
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
