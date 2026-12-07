import { expect, test } from "@playwright/test";

test("EduSphere home page, catalog, and public certificate verification", async ({ page }) => {
  await page.goto("http://localhost:3000");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Course authoring");

  await page.getByPlaceholder("e.g. EDU-2026-ORION01").fill("EDU-2026-ORION01");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/verify\/EDU-2026-ORION01/);
  await expect(page.getByText("Verified & Active")).toBeVisible();
});
