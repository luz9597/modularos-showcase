import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

async function openReuseLab(page: Page, slug: string) {
  await page.goto(`/w/${slug}/lab/reuse`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Reuse" })).toBeVisible();
}

async function addExample(page: Page) {
  await page.getByRole("button", { name: "Fill example" }).click();
  const name = await page.getByRole("textbox", { name: "Business name" }).inputValue();
  const slug = await page.getByRole("textbox", { name: "Slug" }).inputValue();
  const number = await page.getByRole("textbox", { name: "WhatsApp phone_number_id" }).inputValue();
  await expect(page.getByTestId("definition-json")).toContainText(`"phone_number_id": "${number}"`);
  await page.getByRole("button", { name: "Add business" }).click();
  return { name, slug, number };
}

test("journey 6: a business added by configuration leaves the others unchanged and receives its messages", async ({
  page,
}) => {
  const first = await startDemo(page);
  await openReuseLab(page, first);

  const before = page.getByTestId("fingerprint-row");
  await expect(before).toHaveCount(3);
  const beforeHashes = await before.evaluateAll((rows) =>
    Object.fromEntries(rows.map((r) => [r.getAttribute("data-slug"), r.getAttribute("data-hash")])),
  );
  await expect(page.getByText(/read \d\d:\d\d:\d\d UTC/).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);

  const added = await addExample(page);
  expect(Object.keys(beforeHashes)).not.toContain(added.slug);

  // The stored definition comes back from the database.
  await expect(page.getByRole("heading", { name: /the definition as the database stored it/ })).toBeVisible();
  await expect(page.getByTestId("stored-differences")).toBeVisible();

  // After: a second read, compared row by row.
  const comparison = page.getByTestId("comparison-row");
  await expect(comparison).toHaveCount(4);
  for (const slug of Object.keys(beforeHashes)) {
    await expect(comparison.and(page.locator(`[data-slug="${slug}"]`))).toHaveAttribute("data-result", "unchanged");
  }
  await expect(comparison.and(page.locator(`[data-slug="${added.slug}"]`))).toHaveAttribute("data-result", "new");
  await expect(page.getByTestId("comparison-summary")).toContainText("3 of 3 existing businesses");

  // Routing to the new number.
  await page.getByRole("button", { name: "Send a simulated message" }).click();
  await expect(page.getByTestId("routing-decision")).toContainText("routed");
  await expect(page.getByTestId("landed-in")).toContainText(added.name);
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);

  // Kept to compare with the settings page of the first business at the end.
  const firstHash = beforeHashes[first];
  expect(firstHash).toMatch(/^[0-9a-f]{64}$/);

  // The new workspace is in the switcher and reachable.
  await page.getByRole("button", { name: /switch workspace/ }).click();
  await expect(page.getByRole("menuitem", { name: new RegExp(added.name) })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Open the new workspace" }).click();
  await page.waitForURL(new RegExp(`/w/${added.slug}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByText("Business added from a definition")).toBeVisible();

  // Its navigation shows only its own capabilities (messaging and booking).
  const mobile = (page.viewportSize()?.width ?? 1440) < 768;
  if (mobile) await page.getByRole("button", { name: "Open navigation" }).click();
  const nav = page.getByRole("navigation", { name: "Main" }).last();
  await expect(nav.getByRole("link", { name: "Messages" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Recruitment" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Gallery" })).toHaveCount(0);
  if (mobile) await page.keyboard.press("Escape");

  await page.goto(`/w/${added.slug}/settings`);
  await expect(page.locator("[data-capability]")).toHaveCount(2);
  await expect(page.getByText(added.number, { exact: true })).toBeVisible();

  // The first business's settings show the same fingerprint the lab read before.
  await page.goto(`/w/${first}/settings`);
  await expect(page.getByTestId("config-hash")).toHaveText(firstHash);
});

test("journey 6: a fourth added business is refused with MO010", async ({ page }) => {
  const first = await startDemo(page);
  await openReuseLab(page, first);
  for (let i = 0; i < 3; i++) {
    await addExample(page);
    await expect(page.getByTestId("comparison-row")).toHaveCount(4 + i);
    await page.getByRole("button", { name: "Add another business" }).click();
  }
  await addExample(page);
  const alert = page.getByRole("alert").filter({ hasText: "MO010" });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("three added businesses");
  await expect(alert).toContainText("Reset demo");
  await expectNoHorizontalOverflow(page);
});

test("settings shows the stored configuration and its fingerprint", async ({ page }) => {
  const slug = await startDemo(page);
  await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
  await expect(page.getByText("Business created from the seed definition")).toBeVisible();

  await page.goto(`/w/${slug}/settings`);
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.getByTestId("config-hash")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByText(/never needs a deploy/)).toBeVisible();
  await expect(page.getByText("phone_number_id", { exact: true })).toBeVisible();
  expect(await page.locator("[data-capability]").count()).toBeGreaterThan(0);
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});
