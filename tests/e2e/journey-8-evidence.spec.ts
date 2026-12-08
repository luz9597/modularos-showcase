import { copyFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

// The dev server reads EVIDENCE_PATH when set (Playwright passes its environment to the
// server it starts). Without it the page reads evidence/latest.json at the repo root,
// which these tests never write.
const override = process.env.EVIDENCE_PATH;
const repoReport = path.join(__dirname, "../../evidence/latest.json");
const fixture = path.join(__dirname, "../fixtures/evidence-sample.json");

test("journey 8: without a recorded report the page says so and shows how to make one", async ({ page }) => {
  if (override) rmSync(override, { force: true });
  else test.skip(existsSync(repoReport), "a real report exists; the next test checks it renders");

  const slug = await startDemo(page);
  await page.goto(`/w/${slug}/lab/evidence`);
  await expect(page.getByRole("heading", { level: 1, name: "Evidence" })).toBeVisible();
  const empty = page.getByTestId("evidence-empty");
  await expect(empty.getByText("No recorded run yet")).toBeVisible();
  await expect(empty.getByText("pnpm test:db")).toBeVisible();
  await expect(page.getByTestId("evidence-report")).toHaveCount(0);
  await expect(page.getByText(/^Recorded (local|CI) run$/)).toHaveCount(0);

  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});

test("journey 8: a recorded report shows its source, commit and counts per suite", async ({ page }) => {
  test.skip(!override && !existsSync(repoReport), "no report to show; set EVIDENCE_PATH to test the fixture");
  if (override) copyFileSync(fixture, override);
  try {
    const slug = await startDemo(page);
    await page.goto(`/w/${slug}/lab/evidence`);
    const report = page.getByTestId("evidence-report");
    await expect(report.getByRole("heading", { level: 2, name: /^Recorded (local|CI) run$/ })).toBeVisible();
    // Recorded, never presented as run in this session.
    await expect(page.locator('[data-source="run-now"]')).toHaveCount(0);

    if (override) {
      await expect(report.getByRole("heading", { level: 2, name: "Recorded local run" })).toBeVisible();
      await expect(report.getByTestId("evidence-commit")).toHaveText("f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1");
      await expect(report.getByTestId("evidence-dirty")).toHaveText("Uncommitted changes were present");
      await expect(report.getByTestId("evidence-build-match")).toHaveText("unknown");
      const totals = page.getByTestId("evidence-totals");
      await expect(totals.getByText("16", { exact: true })).toBeVisible();
      await expect(totals.getByText("3 of 4", { exact: true })).toBeVisible();
      await expect(page.locator('li[data-suite="pgtap"]').getByTestId("suite-counts")).toHaveText(
        "11 passed, 0 failed, 0 skipped",
      );
      await expect(page.locator('li[data-suite="mutation"]').getByTestId("suite-counts")).toHaveText(
        "3 caught, 1 survived, 0 skipped",
      );
      await expect(page.locator('li[data-suite="unit"]').getByText("fixture.test.ts")).toBeVisible();
    }

    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);
  } finally {
    if (override) rmSync(override, { force: true });
  }
});
