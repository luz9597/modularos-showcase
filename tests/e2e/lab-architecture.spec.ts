import { expect, test } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

test("architecture explorer: capabilities, lifecycles and invariants, labelled as explanation", async ({ page }) => {
  const slug = await startDemo(page);
  await page.goto(`/w/${slug}/lab/architecture`);
  await expect(page.getByRole("heading", { level: 1, name: "Architecture" })).toBeVisible();

  await expect(page.locator("li[data-capability]")).toHaveCount(6);
  await expect(page.locator('li[data-capability="lab"]').getByText("lab-probe")).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Real WhatsApp webhook" })).toBeVisible();
  await expect(page.locator("li[data-invariant]")).toHaveCount(12);
  // Static content only: every section says it is explanation, nothing claims a run.
  await expect(page.locator('[data-source="explanation"]')).toHaveCount(3);
  await expect(page.locator('[data-source="run-now"]')).toHaveCount(0);

  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});
