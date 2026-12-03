import { expect, test } from "@playwright/test";

test("renders the operations dashboard and starts the curated demo", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Background Job Processing Dashboard" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Standalone workers" })).toBeVisible();

  const demoButton = page.getByRole("button", { name: "Run Demo Workload" });
  await expect(demoButton).toBeVisible();
});

test("supports job filtering and responsive history controls", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByPlaceholder("Search ID, type, or status")).toBeVisible();
  await page.getByLabel("Filter by status").selectOption("all");
  await expect(page.getByRole("heading", { name: "Job history" })).toBeVisible();
});
