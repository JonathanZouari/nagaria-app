import { defineConfig } from "@playwright/test";

// Start the site first with `docker compose up --build --wait`, or set BASE_URL to a deployed one.
export default defineConfig({
  testDir: "e2e",
  timeout: process.env.CI ? 120_000 : 45_000, // GitHub draws the 3D scene without a graphics card
  expect: { timeout: process.env.CI ? 30_000 : 10_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:8080", trace: "retain-on-failure", locale: "he-IL" },
});
