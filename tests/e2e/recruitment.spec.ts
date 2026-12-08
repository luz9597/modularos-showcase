import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

/** Opens Recruitment in the first workspace that has it, following the data-driven gate. */
async function openRecruitment(page: Page, firstSlug: string): Promise<string> {
  await page.goto(`/w/${firstSlug}/recruitment`);
  await page.waitForLoadState("networkidle");
  const gate = page.getByText(/^Recruitment is not enabled for /);
  if (await gate.isVisible()) {
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);
    await page.getByRole("link", { name: /^Open / }).click();
    await page.waitForURL((url) => !url.pathname.startsWith(`/w/${firstSlug}/`) && url.pathname.endsWith("/recruitment"));
    await page.waitForLoadState("networkidle");
  }
  await expect(page.getByRole("heading", { level: 1, name: "Recruitment" })).toBeVisible();
  return new URL(page.url()).pathname.split("/")[2];
}

test("recruitment: library, publish, start, answer, complete, compare", async ({ page }) => {
  const first = await startDemo(page);
  const slug = await openRecruitment(page, first);

  // Library: the seeded question that already moved to version 2.
  const moved = page
    .locator("article[data-question]")
    .filter({ has: page.getByRole("link", { name: "Compare versions" }) })
    .first();
  await expect(moved).toBeVisible();
  const key = await moved.getAttribute("data-question");
  expect(key).toBeTruthy();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);

  // Publish version 3 from the card.
  await moved.getByText("Publish new version").click();
  await moved.getByRole("textbox", { name: "Prompt for version 3" }).fill(
    "Describe how you would keep each business's records private from every other business.",
  );
  await moved.getByRole("button", { name: "Publish version 3" }).click();
  await expect(moved.getByText("Version 3 published.")).toBeVisible();
  await expect(moved.getByText("v3", { exact: true }).first()).toBeVisible();

  // Start an interview: it opens on the detail page with bound versions.
  await page.getByRole("link", { name: "Interviews" }).click();
  await page.waitForURL(/\/recruitment\/interviews$/);
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Start interview" }).click();
  await page.waitForURL(/\/recruitment\/interviews\/[0-9a-f-]{36}$/);
  const bound = page.locator(`li[data-bound-question="${key}"]`);
  await expect(bound).toHaveAttribute("data-bound-version", "3");
  await expect(bound.getByText("Describe how you would keep each business's records private")).toBeVisible();

  // Record an answer, then complete: the answers become read-only.
  await bound.getByRole("textbox").fill("Synthetic answer from the end-to-end test.");
  await bound.getByRole("button", { name: "Save answer" }).click();
  await expect(bound.getByText("Answer saved.")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Complete interview" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Complete and lock" }).click();
  await expect(page.getByText(/Completed interviews are locked by the database/)).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(bound.getByText("Synthetic answer from the end-to-end test.")).toBeVisible();

  // Compare: version 2 against version 3, with the interviews bound to each.
  await page.goto(`/w/${slug}/recruitment`);
  await page.waitForLoadState("networkidle");
  await page
    .locator(`article[data-question="${key}"]`)
    .getByRole("link", { name: "Compare versions" })
    .click();
  await page.waitForURL(/\/compare$/);
  await expect(page.getByRole("heading", { name: "Version 2 and version 3" })).toBeVisible();
  await expect(page.locator('[data-bound-to="3"] li')).toHaveCount(1);
  await page.getByRole("combobox", { name: "Older side" }).selectOption("1");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Version 1 and version 3" })).toBeVisible();
  await expect(page.locator('[data-bound-to="1"] li')).toHaveCount(1);
  await expect(page.locator("del").first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});
