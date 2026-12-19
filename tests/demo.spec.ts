import { expect, test } from "@playwright/test";

async function useSample(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Use the sample desk" }).click();
}

test("sample algebra projection still reaches 91", async ({ page }) => {
  await useSample(page);
  await page.goto("/#/gradebook");
  await page
    .getByRole("slider", { name: "Hypothetical score for Graphing lines" })
    .press("End");
  await expect(page.locator("output")).toContainText("51% → 91.0%");
});

test("target score uses other hypothetical grades", async ({ page }) => {
  await useSample(page);
  await page.goto("/#/gradebook");
  const quadratic = page.getByRole("row", { name: /Quadratic functions/ });
  await expect(quadratic).toContainText("Not reachable");
  await page
    .getByRole("spinbutton", { name: "Hypothetical points for Graphing lines" })
    .fill("10");
  await expect(quadratic).toContainText("19.25 of 20");
});
