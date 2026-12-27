import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const mode of ["light", "dark", "contrast"]) {
  for (const screen of ["home", "plan", "workshop", "summary"]) {
    test(`no accessibility errors: ${screen}, ${mode}`, async ({ page }) => {
      await page.addInitScript((m) => m === "contrast" ? localStorage.setItem("nagar-access", JSON.stringify({ contrast: true, text: 150 })) : localStorage.setItem("nagar-mode", JSON.stringify(m)), mode);
      await page.goto(`/#${screen === "summary" ? "plan" : screen}`);
      await expect(page.locator("html")).toHaveAttribute("data-mode", mode === "contrast" ? "light" : mode);
      if (screen === "summary") {
        await page.locator("#finish").click();
        await page.locator("#yes").click();
        await expect(page.locator("#send, #dlg .fail:not(:text('שומרים'))")).toBeVisible();
      }
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
    });
  }
}
