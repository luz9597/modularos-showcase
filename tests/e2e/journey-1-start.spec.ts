import { expect, test } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

test("landing page is accessible", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});

test("workspace pages need a session", async ({ page }) => {
  await page.goto("/w/any-workspace");
  await expect(page).toHaveURL(/\/$/);
});

test("journey 1: start demo opens the overview with real counts", async ({ page }) => {
  await startDemo(page);
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByText("Conversations", { exact: true })).toBeVisible();
  await expect(page.getByText("from your sandbox").first()).toBeVisible();
  await expect(page.getByText("Open slots, next 7 days")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});
