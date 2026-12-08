import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

/** Opens the Integrity Lab in the first workspace that has recruitment, found through the UI. */
async function openLabWithRecruitment(page: Page, firstSlug: string) {
  await page.goto(`/w/${firstSlug}/lab/integrity`);
  await page.waitForLoadState("networkidle");
  const gate = page.getByText(/^Recruitment is not enabled for /);
  if (await gate.isVisible()) {
    // Capability gating comes from data: follow the suggested workspace.
    await expectNoHorizontalOverflow(page);
    await page.getByRole("link", { name: /^Open / }).click();
    await page.waitForURL((url) => !url.pathname.startsWith(`/w/${firstSlug}/`) && url.pathname.endsWith("/lab/integrity"));
    await page.waitForLoadState("networkidle");
  }
  await expect(page.getByRole("heading", { level: 1, name: "Integrity" })).toBeVisible();
}

test("journey 4: publish a version, start an interview, the earlier one stays bound, verify re-reads", async ({
  page,
}) => {
  const slug = await startDemo(page);
  await openLabWithRecruitment(page, slug);

  // Nothing has a result before it runs.
  await expect(page.getByTestId("verify-result")).toHaveCount(0);
  await expect(page.getByText("Not run yet in this session.")).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);

  // 1. The question picked from data is one with an interview on an older version.
  const question = page.getByRole("combobox", { name: "Question", exact: true });
  await expect(question).toHaveValue(/.+/);
  const questionLabel = (await question.locator("option:checked").innerText()).trim();
  const current = Number(/v(\d+)$/.exec(questionLabel)?.[1]);
  expect(current).toBeGreaterThanOrEqual(1);
  const next = current + 1;

  // 2. Publish version N+1 with changed words.
  const prompt = page.getByRole("textbox", { name: `Prompt for version ${next}` });
  await prompt.fill("Explain how you would stop one business from ever reading another business's records, and how a test would prove it.");
  await page.getByRole("button", { name: `Publish version ${next}` }).click();
  await expect(page.getByText(`Version ${next} published.`)).toBeVisible();
  await expect(question.locator("option:checked")).toHaveText(new RegExp(`v${next}$`));

  // 3. Start a new interview: it binds the new version.
  await page.getByRole("button", { name: "Start interview" }).click();
  await expect(page.getByText(/Interview started with \d+ bound questions\./)).toBeVisible();

  // 4. Side by side: the earlier interview is on an older version, the new one on N+1.
  const compare = page.getByTestId("integrity-compare");
  await expect(compare).toBeVisible();
  await expect(compare.getByText(`v${next}`, { exact: true })).toBeVisible();
  const earlierOption = (
    await page.getByRole("combobox", { name: "Earlier interview" }).locator("option:checked").innerText()
  ).trim();
  const earlierVersion = Number(/ · v(\d+) · /.exec(earlierOption)?.[1]);
  expect(earlierVersion).toBeLessThan(next);
  await expect(compare.getByText(`v${earlierVersion}`, { exact: true })).toBeVisible();
  await expect(compare.locator("ins").first()).toBeVisible();

  // 5. Verify re-reads both from the database.
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  const verify = page.getByTestId("verify-result");
  await expect(verify).toBeVisible();
  await expect(verify.getByText("Run now")).toBeVisible();
  await expect(verify.locator('li[data-result="error"]')).toHaveCount(0);
  await expect(verify.locator('li[data-result="pass"]')).toHaveCount(4);
  await expect(verify.getByText(`Earlier interview is still bound to version ${earlierVersion}`)).toBeVisible();
  await expect(verify.getByText(new RegExp(`Later interview is bound to version ${next}`))).toBeVisible();

  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});

test("journey 4: the database refuses edits to a version and answers to a completed interview", async ({ page }) => {
  const slug = await startDemo(page);
  await openLabWithRecruitment(page, slug);

  // Editing a published version through the visitor's own client.
  const edit = page.getByTestId("guard-edit-version");
  await edit.getByRole("button", { name: /^Run/ }).click();
  await expect(edit).toHaveAttribute("data-state", "done");
  const editCode = (await edit.getByTestId("guard-code").innerText()).trim();
  // The visitor role has SELECT only, so the privilege check refuses before the trigger.
  // Either refusal is a pass for the invariant; the UI must show the one that happened.
  expect(["42501", "MO006"]).toContain(editCode);
  await expect(edit.locator('li[data-result="blocked"]')).toHaveCount(1);
  await expect(edit.locator('li[data-result="blocked"]')).toContainText(editCode);
  await expect(edit.locator('li[data-result="pass"]')).toContainText("re-read after the attempt");
  if (editCode === "42501") {
    await expect(edit.locator('li[data-result="blocked"]')).toContainText("Table privileges");
  }

  // Answering a completed interview.
  const answer = page.getByTestId("guard-answer-completed");
  await answer.getByRole("button", { name: /^Run/ }).click();
  await expect(answer).toHaveAttribute("data-state", "done");
  await expect(answer.getByTestId("guard-code")).toHaveText("MO007");
  await expect(answer.locator('li[data-result="blocked"]')).toContainText("MO007");
  await expect(answer.locator('li[data-result="pass"]')).toContainText("Unchanged");

  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});
