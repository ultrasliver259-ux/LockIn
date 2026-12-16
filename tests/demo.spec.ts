import { test, expect } from "@playwright/test";
test("demo shows projected grade without changing original", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("article").first()).toContainText("Graphing lines");
  await page.getByRole("slider").press("End");
  await expect(page.locator("output")).toContainText("51% → 91.0%");
});
