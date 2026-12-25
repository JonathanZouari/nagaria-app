import { expect, test } from "@playwright/test";

// Motion is tested in site.spec.js. Here it only slows the 3D scene.
test.use({ contextOptions: { reducedMotion: "reduce" } });

test.beforeEach(async ({ page }) => { await page.goto("/#plan"); await expect(page.locator("#c-height")).toBeVisible(); });

test("plus changes the size, keeps the focus and says what changed", async ({ page }) => {
  await page.locator("#more-height").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#c-height")).toHaveValue("245");
  await expect(page.locator("#changed")).toHaveText("הגובה עכשיו 245 ס״מ");
  await expect(page.locator("#more-height")).toBeFocused();
  await page.locator('[data-key="body"] [data-v="אלון"]').click();
  await expect(page.locator('[data-key="body"] [data-v="אלון"]')).toBeFocused();
});

test("a refused size stays in its field with the reason, and the wardrobe does not change", async ({ page }) => {
  await page.locator("#c-height").fill("500");
  await page.locator("#c-height").press("Tab");
  await expect(page.locator("#c-height")).toHaveValue("500");
  await expect(page.locator("#c-height")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#e-height")).toContainText("ס״מ");
  await expect(page.locator("#cells caption")).toContainText("× 240 ×");
});

test("each door can have its own front, also in the table", async ({ page }) => {
  await page.locator('[data-key="each"] [data-v="1"]').click();
  await page.locator("#d-0").selectOption("כחול");
  await page.locator("#d-1").selectOption("מראה");
  await expect(page.locator("#cells p")).toHaveText("דלתות מימין: כחול, מראה.");
  await page.reload();
  await expect(page.locator("#d-0")).toHaveValue("כחול");
});

test("ready answers finish the sizes without typing", async ({ page }) => {
  for (const answer of ["200", "240", "לא בטוחים", "4"]) await page.locator("#ready").getByRole("button", { name: answer, exact: true }).click();
  await expect(page.locator("#ready button")).toHaveCount(0);
  await expect(page.locator("#log")).toContainText("יש לי את כל המידות");
});

test("the accessibility menu is remembered, and nothing is cut at 150% on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.locator("#access").click();
  await page.locator('[data-text="150"]').click();
  await page.locator("#a-contrast").check();
  await page.locator("#a-still").check();
  await page.keyboard.press("Escape");
  await expect(page.locator("#accessMenu")).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/contrast/);
  for (const hash of ["plan", "home"]) {
    await page.goto(`/#${hash}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  await expect(page.locator("#stepText")).toContainText("1 מתוך 4");
  await page.locator("#stepOn").click();
  await expect(page.locator("#stepText")).toContainText("2 מתוך 4");
});

test("typing a size keeps the keyboard's place, and a click right after it counts", async ({ page }) => {
  await page.locator("#c-height").fill("230");
  await page.keyboard.press("Tab");
  await expect(page.locator("#more-height")).toBeFocused();
  await page.locator("#c-height").fill("250");
  await page.locator('[data-key="body"] [data-v="אלון"]').click();
  await expect(page.locator("#cells caption")).toContainText(/× 250 ×.*גוף אלון/);
  await page.locator("#c-height").fill("500");
  await page.locator("#more-width").click(); // stopped by the refusal
  await expect(page.locator("#c-width")).toHaveValue("200");
  await page.locator("#more-width").click();
  await expect(page.locator("#c-width")).toHaveValue("205");
  await expect(page.locator("#c-height")).toHaveValue("500"); // still waits to be corrected
  await page.locator("#finish").click();
  await expect(page.locator("#c-height")).toBeFocused();
  await expect(page.locator("#dlg")).toBeHidden();
});

test("a refused size never blocks the summary after it was corrected in words", async ({ page }) => {
  await page.locator("#c-height").fill("500");
  await page.locator("#c-height").press("Enter");
  await expect(page.locator("#e-height")).toBeVisible();
  await page.locator("#planText").fill("גובה 240");
  await page.locator("#planText").press("Enter");
  await expect(page.locator("#c-height")).toHaveValue("240");
  await page.locator("#c-width").fill("250"); // the question moves on, so the old answer is not used
  await page.locator("#ready").getByRole("button", { name: "200" }).click();
  await expect(page.locator("#cells caption")).toContainText("250 × 240");
  await expect(page.locator("#ready button").first()).toBeFocused();
  await page.locator("#s-shelves").fill("99");
  await page.locator("#s-shelves").press("Enter");
  await expect(page.locator("#s-shelves")).toHaveValue("8");
  await page.locator("#finish").click();
  await expect(page.locator("#dlg")).toBeVisible();
});

test("a colour that is no longer sold is replaced everywhere", async ({ page, request }) => {
  const config = await (await request.get("/api/config")).json();
  test.skip(!config.items, "needs the local database");
  const items = config.items.map((i) => ({ ...i, active: i.color !== "אגוז" && i.material !== "מראה" }));
  await page.route("**/api/config", (r) => r.fulfill({ json: { ...config, items } }));
  await page.goto("/#home"); await page.reload();
  await page.locator("#sW").fill("240");
  await page.locator("#startForm .go").click();
  await expect(page.locator("#log")).toContainText("כבר לא נמכר");
  await expect(page.locator("#log")).toContainText("עכשיו: חזית לבן");
  await expect(page.locator('[data-key="front"] [aria-pressed=true]')).toHaveCount(1);
  await expect(page.locator('[data-key="front"] [data-v="אגוז"], [data-key="mirror"]')).toHaveCount(0);
});

test("an accessibility request says that it was sent", async ({ page }) => {
  await page.route("**/api/requests**", (r) => r.fulfill({ json: { link_code: "a.b" } }));
  await page.route("**/api/requests/me/**", (r) => r.fulfill({ json: {} }));
  await page.goto("/#home");
  await page.locator("#access").click();
  await page.locator("#a-ask").click();
  await page.locator("#backTel").fill("050-5550101");
  await page.getByRole("button", { name: "בקשת שיחה" }).click();
  await expect(page.getByRole("heading", { name: "הבקשה נשמרה" })).toBeFocused();
});
