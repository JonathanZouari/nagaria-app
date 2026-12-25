import { expect, test } from "@playwright/test";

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
