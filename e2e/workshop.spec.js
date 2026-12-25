// The whole way through the real backend: customer, carpenter and customer again.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const accessible = async (page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
};
const name = `לקוח לדוגמה ${Date.now()}`;
let settings;
const editable = () => Object.fromEntries(Object.entries(settings).filter(([k]) => !["id", "created_at", "prices_approved_at"].includes(k)));

test.beforeAll(async ({ request }) => {
  const { database } = await (await request.get("/api/health")).json();
  if (process.env.CI) expect(database).toBe("ok");
  test.skip(database !== "ok", "needs the local database");
  settings = await (await request.get("/api/workshop/settings")).json();
});
test.afterAll(async ({ request }) => { // leave the settings as they were
  if (!settings) return;
  expect((await request.put("/api/workshop/settings", { data: editable() })).ok()).toBe(true);
});

test("from planning to an installed wardrobe", async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.goto("/#workshop");
  await page.getByRole("button", { name: "מחירון והגדרות" }).click();
  await page.getByLabel("המחירים, השעות והמגבלות אמיתיים").check();
  await accessible(page);
  await page.getByRole("button", { name: "שמירה", exact: true }).click();
  await expect(page.getByText("נשמר. הצעות קיימות לא השתנו.")).toBeVisible();

  await page.goto("/#plan");
  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  await expect(page.locator("#dlg")).toContainText("הערכה בלבד");
  await page.locator("#who").fill(name);
  await page.locator("#tel").fill("050-5550101");
  await page.locator("#city").fill("רמת גן");
  await page.locator("#floor").fill("2");
  await page.locator("#wall").setInputFiles("frontend/work1.webp");
  await page.getByRole("button", { name: "שליחה לנגר" }).click();
  const link = await page.locator("#mine").getAttribute("href");
  const customer = await context.newPage();
  await customer.goto(link);
  await expect(customer.getByRole("heading", { name: "הנגר בודק את הארון" })).toBeVisible();

  await page.getByRole("button", { name: "סגירה", exact: true }).click();
  await page.getByRole("link", { name: "מסך הנגר" }).click();
  const card = page.locator(".card", { hasText: name }), dlg = page.locator("#dlg");
  await card.click();
  await dlg.getByText("תמונה של הקיר").click();
  await expect.poll(() => dlg.locator(".wall").evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(100);
  await dlg.getByText("תיקון הארון").click();
  await dlg.locator("#f-width").fill("240");
  await dlg.locator("#f-width").press("Tab");
  await expect(dlg.locator("#f-height")).toBeFocused();
  await expect(dlg.locator("#rDraw svg")).toHaveAttribute("aria-label", /רוחב 240/);
  await accessible(page);
  await dlg.locator("#f-depth").fill("900"); // Enter does not save the rest behind a refused value
  await dlg.locator("#f-depth").press("Enter");
  await expect(dlg.locator("#rFix [role=status]")).toContainText("ס״מ");
  await expect(dlg.locator("#rFix")).toBeVisible();
  await dlg.locator("#f-height").fill("235"); // and straight to the button, without leaving the field
  await dlg.getByRole("button", { name: "שמירת התיקון" }).click();
  await expect(dlg.locator("#rFix")).toBeHidden();
  await expect(dlg.locator("#rFacts")).toBeVisible();
  await expect(dlg.locator("#rDraw svg")).toHaveAttribute("aria-label", /גובה 235/);
  await dlg.getByRole("button", { name: "הוספת שורה" }).click();
  await expect(dlg.getByRole("button", { name: "שליחת ההצעה" })).toBeDisabled(); // not before it is recomputed
  await dlg.getByLabel("תיאור").fill("פירוק ארון ישן");
  await dlg.getByLabel("סכום, ₪").fill("300");
  await dlg.locator("#discount").fill("5");
  await dlg.getByRole("button", { name: "חישוב ושמירה" }).click();
  await expect(dlg.getByLabel("תיאור")).toHaveValue("פירוק ארון ישן");
  await expect(dlg.locator(".total")).toContainText("₪");
  const total = await dlg.locator(".total").textContent();
  await dlg.getByRole("button", { name: "שליחת ההצעה" }).click();
  await expect(dlg).toContainText("המחיר נעול");
  await expect(dlg.locator("[data-position]").first()).toBeDisabled();

  await customer.reload();
  await expect(customer.locator("#quote .total")).toHaveText(total);
  await expect(customer.locator("#quote")).toContainText("240 ס״מ");
  await expect(customer.locator("#quote")).not.toContainText("רווח");
  await accessible(customer);
  await customer.getByRole("button", { name: "אישור ההצעה" }).click();
  await customer.getByRole("button", { name: "כן, מאשרים" }).click();
  await expect(customer.getByRole("heading", { name: "ההצעה אושרה" })).toBeFocused();

  await dlg.getByRole("button", { name: "סגירה", exact: true }).click();
  await expect(card).toContainText("אושר, מחכה למדידה");
  await expect(card).toBeFocused();
  await card.click();
  for (const [id, cm] of [["width", 240], ["height", 235], ["depth", 60]]) await dlg.locator(`#m-${id}`).fill(String(cm));
  await dlg.getByRole("button", { name: "שמירת המדידה" }).click();
  for (const step of ["מוכן לייצור", "הייצור התחיל", "מוכן להתקנה", "הארון הותקן"]) await dlg.getByRole("button", { name: step, exact: true }).click();
  await expect(dlg.locator("h2 small")).toHaveText("הותקן");
  await dlg.getByText("פעולות נוספות").click(); // clean up after the test, as a carpenter would
  await dlg.getByLabel("למחוק לצמיתות").check();
  await dlg.getByRole("button", { name: "מחיקת פרטים אישיים" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator("#wBody")).not.toContainText(name);
});

test("a customer can ask for a change, and a bad link says so", async ({ page }) => {
  await page.request.put("/api/workshop/settings", { data: { ...editable(), prices_approved: true } });
  const w = (await (await page.request.post("/api/requests")).json());
  const headers = { Authorization: `Bearer ${w.link_code}` };
  await page.goto(`/#quote/${w.link_code}`);
  await page.getByRole("button", { name: "להמשך התכנון" }).click();
  await expect(page.locator("#sum")).toContainText("ס״מ");
  expect((await page.request.post("/api/requests/me/submit", { headers, data: { contact_name: name, phone: "050-5550101", city: "x", floor: 1, has_elevator: true } })).ok()).toBe(true);
  const id = w.link_code.split(".")[0];
  await page.request.post("/api/requests/me/call", { headers, data: { reason: "date", phone: "050-5550101" } });
  await page.goto("/#workshop");
  const mark = page.locator(".card", { hasText: name }).first().locator(".mark");
  await expect(mark).toHaveText("דורש שיחה: שאל על תאריך");
  await expect(mark).toHaveCSS("opacity", "1");
  const { quotes: [quote] } = await (await page.request.get(`/api/workshop/requests/${id}`)).json();
  expect((await page.request.post(`/api/workshop/quotes/${quote.id}/send`, { data: { total: quote.total } })).ok()).toBe(true);
  await page.goto(`/#quote/${w.link_code}`);
  await page.getByRole("button", { name: "בקשת שינוי" }).click();
  await page.getByLabel("מה לשנות?").fill("<b>מדף נוסף</b>");
  await page.getByRole("button", { name: "שליחה לנגר" }).click();
  await expect(page.getByRole("heading", { name: "הנגר בודק את הארון" })).toBeVisible();
  await page.goto("/#workshop");
  await page.locator(".card", { hasText: name }).first().click();
  await expect(page.locator("#dlg .flag").last()).toContainText("<b>מדף נוסף</b>");
  await page.request.post(`/api/workshop/requests/${id}/status`, { data: { seen_status: "waiting_carpenter", to: "closed_lost", lost_reason: "other" } });
  await page.request.delete(`/api/workshop/requests/${id}/personal-data`);
  await page.goto("/#quote/wrong");
  await expect(page.getByRole("alert")).toContainText("הקישור לא תקין");
});

test("sending again after a lost answer still gives the personal link", async ({ page }) => {
  await page.goto("/#plan");
  await page.locator("#finish").click();
  await page.locator("#yes").click();
  await page.locator("#who").fill(name);
  await page.locator("#tel").fill("050-5550101");
  await page.locator("#city").fill("x");
  await page.locator("#floor").fill("1");
  await page.locator("#wall").setInputFiles({ name: "bad.heic", mimeType: "image/heic", buffer: Buffer.from("not a photo") });
  await page.locator("#send .go").click();
  await expect(page.locator("#dlg")).toContainText("לא הצלחנו לפתוח את התמונה");
  await page.locator("#noWall").click();
  await expect(page.locator("#wall")).toBeFocused();
  await page.locator("#wall").setInputFiles("frontend/work1.webp");
  await page.route("**/api/requests/me/submit", async (r) => { await r.fetch(); await r.abort(); }, { times: 1 }); // saved, but the answer is lost
  await page.locator("#send .go").click();
  await expect(page.locator("#dlg")).toContainText("לא הצלחנו לשמור");
  await page.locator("#send .go").click();
  const link = await page.locator("#mine").getAttribute("href");
  const id = link.split("/").at(-1).split(".")[0];
  await page.request.post(`/api/workshop/requests/${id}/status`, { data: { seen_status: "waiting_carpenter", to: "closed_lost", lost_reason: "other" } });
  expect((await page.request.delete(`/api/workshop/requests/${id}/personal-data`)).ok()).toBe(true);
});
