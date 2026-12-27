// The picture of the wardrobe. The backend's answers are fixed here, so no database is needed.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const LIMITS = { width: [1200, 4000], height: [1800, 2800], depth: [600, 700], door_width: [600, 1200], section_width: [250, 1200] };
const picture = (page) => page.locator("#shotImg"), open = (page) => page.getByRole("button", { name: "הצגת תמונה" });

async function backend(page, range = null) {
  const answer = (json) => (route) => route.fulfill({ json });
  await page.route("**/api/config", answer({ limits_mm: { sliding: LIMITS, hinged: LIMITS }, items: [] }));
  await page.route("**/api/requests", answer({ link_code: "x" }));
  await page.route("**/api/requests/me/draft", answer({}));
  await page.route("**/api/requests/me/confirm", answer({ price_range: range }));
}
async function confirm(page) {
  await page.getByRole("button", { name: "סיכום והערכת מחיר" }).click();
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  await expect(page.locator("#send")).toBeVisible();
}
async function hold(page, url) { // keeps a file waiting until the returned function is called
  let release; const held = new Promise((r) => { release = r; });
  await page.route(url, async (route) => { await held; await route.continue(); });
  return release;
}
// The colour of the background, the wooden door and the mirror door.
const colours = (page) => picture(page).evaluate(async (img) => {
  await img.decode();
  const g = Object.assign(document.createElement("canvas"), { width: 1600, height: 1960 }).getContext("2d"); g.drawImage(img, 0, 0);
  return [[20, 20], [506, 600], [1000, 600]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]);
});
function expectWardrobe([back, wood]) {
  [235, 231, 225].forEach((v, i) => expect(Math.abs(back[i] - v)).toBeLessThan(6));
  expect(wood[0]).toBeGreaterThan(80); // not black
  expect(wood[0] - wood[2]).toBeGreaterThan(40); // brown
}

for (const [range, words] of [[[9700, 13100], "9,700 עד 13,100 ₪, הערכה בלבד"], [null, "המחיר יגיע מהנגר"]]) {
  test(`shown first and downloaded only on request: ${range ? "with" : "without"} a price`, async ({ page }) => {
    await backend(page, range);
    let downloads = 0;
    page.on("download", () => { downloads += 1; });
    await page.goto("/#plan");
    await confirm(page);
    await open(page).click();
    await expect(picture(page)).toHaveAttribute("alt", new RegExp(`${words}$`));
    expect(await picture(page).evaluate((i) => [i.naturalWidth, i.naturalHeight])).toEqual([1600, 1960]);
    const { violations } = await new AxeBuilder({ page }).include("#shotDlg").analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await page.getByRole("button", { name: "סגירה" }).click();
    await expect(open(page)).toBeFocused();
    expect(downloads).toBe(0);
    await open(page).click();
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name: "הורדת תמונה" }).click();
    expect((await file).suggestedFilename()).toBe("aron-200x240x60.jpg");
  });
}

test("the doors are in the picture also while looking inside", async ({ page }) => {
  await backend(page);
  await page.goto("/#plan");
  await expect(page.locator("#planGl canvas")).toBeVisible();
  await page.getByRole("button", { name: "להציץ פנימה" }).click();
  await confirm(page);
  await open(page).click();
  const seen = await colours(page);
  expectWardrobe(seen);
  expect(Math.max(...seen[2]) - Math.min(...seen[2])).toBeLessThan(25); // the mirror is grey, the shelves are not
});

test("a 3D view that loads late, and was never on the screen, still gives a picture", async ({ page }) => {
  await backend(page);
  const release = await hold(page, "**/viewer.js");
  await page.goto("/#plan");
  await page.getByRole("button", { name: "שרטוט" }).click();
  await confirm(page);
  await expect(open(page)).toBeHidden();
  release();
  await open(page).click();
  expectWardrobe(await colours(page));
});

test("the picture waits for the wood, and does without a font that fails", async ({ page }) => {
  await backend(page);
  await page.addInitScript(() => { FontFaceSet.prototype.load = () => Promise.reject(new DOMException("", "NetworkError")); });
  const release = await hold(page, "**/walnut.jpg");
  await page.goto("/#plan");
  await confirm(page);
  await open(page).click();
  await page.waitForTimeout(300);
  await expect(page.locator("#shotDlg")).toBeHidden();
  release();
  await expect(page.locator("#shotDlg")).toBeVisible();
  expectWardrobe(await colours(page));
});

test("a summary that was closed meanwhile does not open the picture", async ({ page }) => {
  await backend(page);
  const release = await hold(page, "**/walnut.jpg");
  await page.goto("/#plan");
  await confirm(page);
  await open(page).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#dlg")).toBeHidden();
  release();
  await expect(page.locator("#shot")).toBeEnabled(); // the work is over
  await expect(page.locator("#shotDlg")).toBeHidden();
});
