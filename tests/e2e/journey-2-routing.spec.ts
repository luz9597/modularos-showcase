import { expect, test } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

test("journey 2: routed, duplicate on resend, unknown number rejected", async ({ page }) => {
  const slug = await startDemo(page);
  await page.goto(`/w/${slug}/messages`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();

  // This stack has no live model configured: the option says so and cannot be chosen.
  const liveOption = page.getByRole("combobox", { name: "Booking model" }).locator('option[value="live"]');
  await expect(liveOption).toHaveText("Live model: not configured on this deployment");
  await expect(liveOption).toBeDisabled();

  const decision = page.getByTestId("routing-decision");
  const send = page.getByRole("button", { name: "Send", exact: true });
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Hi, can I book a time next week?");
  await send.click();
  await expect(decision).toContainText("routed");
  // The inbox refresh after a send finishes before the controls are enabled again.
  await expect(send).toBeEnabled();
  await expect(page.getByText("Simulated provider: no real WhatsApp number").last()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);

  await page.getByRole("button", { name: "Resend same message id" }).click();
  await expect(decision).toContainText("duplicate");

  await page.getByRole("combobox", { name: "Destination number" }).selectOption("100000000009999");
  await send.click();
  await expect(decision).toContainText("rejected_unknown_destination");
  await expect(send).toBeEnabled();
  await expect(page.getByText(/There is no default business/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
