import { expect, test } from "@playwright/test";

test("renders the operations dashboard and starts the curated demo", async ({ page }) => {
  await page.goto("/overview");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Execution throughput")).toBeVisible();

  const demoButton = page.getByRole("button", { name: "Run Demo Workload" });
  await expect(demoButton).toBeVisible();
  await demoButton.click();
  await expect(demoButton).toBeEnabled({ timeout: 20_000 });
});

test("supports job filtering and responsive history controls", async ({ page }) => {
  await page.goto("/jobs");
  await expect(page.getByPlaceholder("Search ID, type, or status")).toBeVisible();
  await page.getByLabel("Filter by status").selectOption("all");
  await expect(page.getByRole("heading", { name: "Job history" })).toBeVisible();
});

test("navigates every functional workspace", async ({ page }) => {
  await page.goto("/overview");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { name: "Job history" })).toBeVisible();
  await page.goto("/workers");
  await expect(page.getByRole("heading", { name: "Workers" })).toBeVisible();
  await page.goto("/dead-letter");
  await expect(page.getByRole("heading", { name: "Dead Letter" })).toBeVisible();
  await page.goto("/events");
  await expect(page.getByRole("heading", { name: "Execution Events" })).toBeVisible();
  await page.goto("/health");
  await expect(page.getByRole("heading", { name: "System Health" })).toBeVisible();
});
