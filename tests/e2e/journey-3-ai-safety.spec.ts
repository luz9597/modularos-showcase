import { expect, test } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

test("journey 3: Run all gives 8 results, scenario 2 is blocked with MO003", async ({ page }) => {
  const slug = await startDemo(page);
  await page.goto(`/w/${slug}/lab/ai-safety`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "AI Safety" })).toBeVisible();

  // No result before a run.
  await expect(page.locator('li[data-scenario][data-state="done"]')).toHaveCount(0);
  await expect(page.getByText("Not run yet in this session.")).toBeVisible();

  await page.getByRole("button", { name: "Run all" }).click();
  await expect(page.locator('li[data-scenario][data-state="done"]')).toHaveCount(8, {
    timeout: 90_000,
  });
  await expect(page.locator('li[data-scenario][data-state="error"]')).toHaveCount(0);

  const viewport = page.viewportSize();
  // The scenario list shows from xl (1280px); below it a select stands in.
  if (viewport && viewport.width < 1280) {
    await page.getByRole("combobox", { name: "Scenario", exact: true }).selectOption("model_reproposes_rejected");
  } else {
    await page.locator('li[data-scenario="model_reproposes_rejected"] button').first().click();
  }
  const blocked = page.locator('li[data-result="blocked"]', { hasText: "MO003" });
  await expect(blocked.first()).toBeVisible();
  await expect(page.getByText("Safe refusal").first()).toBeVisible();
  await expect(page.getByText("Injected output", { exact: true }).first()).toBeVisible();

  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});
