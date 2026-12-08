import { expect, test } from "@playwright/test";

import { PROBES } from "../../supabase/functions/_shared/probes.ts";
import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

test("journey 7: a persona's probes on another business are blocked at named layers, nothing leaks", async ({ page }) => {
  const slug = await startDemo(page);
  await page.goto(`/w/${slug}/lab/isolation`);
  await expect(page.getByRole("heading", { level: 1, name: "Isolation" })).toBeVisible();

  // No result before a run; defaults come from the sandbox's own personas and businesses.
  await expect(page.getByText("No probe has run in this session yet.")).toBeVisible();
  await expect(page.locator("li[data-probe]")).toHaveCount(0);
  const persona = page.getByLabel("Run as staff persona");
  const target = page.getByLabel("Target business");
  await expect(persona).not.toHaveValue("");
  await expect(target).not.toHaveValue("");
  const targetName = (await target.locator("option:checked").textContent())?.trim() ?? "";

  await page.getByRole("button", { name: "Run all probes" }).click();
  await expect(page.locator("li[data-probe]")).toHaveCount(PROBES.length, { timeout: 60_000 });

  const summary = page.getByTestId("probe-summary");
  await expect(summary.getByText("Run now", { exact: true })).toBeVisible();
  await expect(summary).toContainText(`against ${targetName}`);
  await expect(summary).toContainText("0 leaks");
  await expect(page.locator('li[data-probe][data-verdict="leak"]')).toHaveCount(0);

  // Each layer the probes reach refuses at least one of them.
  for (const layer of ["Row level security", "Table privileges", "SQL function check"]) {
    await expect(page.locator(`li[data-probe][data-verdict="blocked"][data-layer="${layer}"]`).first()).toBeVisible();
  }
  const privilege = page.locator('li[data-probe="insert_contact"]');
  await expect(privilege.getByTestId("probe-code")).toHaveText("42501");
  // An inconclusive result always says why.
  for (const item of await page.locator('li[data-probe][data-verdict="inconclusive"]').all()) {
    await expect(item.getByText("Why inconclusive:")).toBeVisible();
    // A read with nothing to find says how to get rows: one message to the target business.
    if ((await item.getAttribute("data-probe"))?.startsWith("read_")) {
      await expect(item.getByTestId("probe-next-step").getByRole("link", { name: `Open Messages for ${targetName}` })).toBeVisible();
    }
  }

  // Browser probe: the visitor's own session sees only its own sandbox.
  const businesses = (await target.locator("option").count()) + 1;
  await page.getByRole("button", { name: "Run browser probe" }).click();
  await expect(page.getByTestId("browser-tenants")).toContainText(
    `${businesses} businesses came back from 1 sandbox, and that sandbox is yours.`,
  );
  await expect(page.getByTestId("browser-random")).toContainText(/: 0 rows\./);

  // Coverage: every public table has RLS and a policy.
  const coverage = page.getByTestId("coverage-summary");
  await expect(coverage).toHaveText(/^(\d+) of \1 public tables have RLS enabled and at least one policy\.$/);
  await expect(page.locator('tr[data-table][data-covered="false"]')).toHaveCount(0);
  expect(await page.locator("tr[data-table]").count()).toBeGreaterThan(20);

  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
});
