import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Starts a fresh demo session from the landing page and returns the first workspace slug. */
export async function startDemo(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: "Start demo" }).click();
  await page.waitForURL(/\/w\/[a-z0-9-]+$/, { timeout: 30_000 });
  const slug = new URL(page.url()).pathname.split("/")[2];
  expect(slug).toMatch(/^[a-z0-9-]+$/);
  return slug;
}

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "page scrolls horizontally").toBeLessThanOrEqual(0);
}

/** WCAG 2.2 AA (and the 2.0/2.1 A and AA rules it includes) via axe-core. */
export async function expectAccessible(page: Page) {
  // Colour contrast is only meaningful once enter transitions (dialogs, sheets, toasts)
  // have finished; mid-fade colours fail it. Wait for every finite animation to end.
  await page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
    undefined,
    { timeout: 5_000 },
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const summary = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.slice(0, 3).map((n) => ({
      target: n.target.join(" "),
      html: n.html.slice(0, 160),
      why: n.failureSummary?.slice(0, 240),
    })),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
}
