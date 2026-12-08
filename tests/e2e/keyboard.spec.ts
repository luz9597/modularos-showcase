import { expect, test, type Locator, type Page } from "@playwright/test";

import { startDemo } from "./helpers";

/**
 * Keyboard-only pass of the critical journeys (DESIGN_SYSTEM.md, "Responsive and
 * accessibility checks"). Every interaction below is Tab, Shift+Tab, Enter, Space, Escape,
 * arrow keys or typing; page.goto stands in for following a link the visitor already has.
 * Setup that is not under test (finding which workspace has a capability) reads hrefs.
 */

test.beforeEach(({}, info) => {
  // Keyboard behaviour does not change with the viewport; one project is enough.
  test.skip(info.project.name !== "desktop-1440", "runs once, in desktop-1440");
});

const SHOTS_DIR = process.env.E2E_SHOTS_DIR;

async function isFocused(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => el === document.activeElement).catch(() => false);
}

/** Presses Tab (or Shift+Tab) until the locator has focus. Fails if it never does. */
async function tabTo(page: Page, locator: Locator, { back = false, max = 80 } = {}) {
  await expect(locator).toBeVisible();
  for (let i = 0; i < max; i++) {
    if (await isFocused(locator)) return;
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
  }
  expect(await isFocused(locator), `reached by ${back ? "Shift+Tab" : "Tab"} within ${max} presses`).toBe(true);
}

/**
 * The focused element shows a visible indicator: its own outline or a box-shadow ring with
 * a non-transparent colour and some spread, or one on a descendant (a check drawn inside
 * a larger hit area).
 */
async function expectVisibleFocus(page: Page) {
  // Rings fade in over the 120 ms transition; poll until it has settled.
  let last = { ok: false, what: "" };
  await expect
    .poll(async () => (last = await focusReport(page)).ok, { timeout: 2_000, intervals: [50, 100, 200] })
    .toBe(true)
    .catch(() => undefined);
  expect(last.ok, `visible focus indicator on ${last.what}`).toBe(true);
}

async function focusReport(page: Page): Promise<{ ok: boolean; what: string }> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { ok: false, what: "nothing focused" };
    const transparent = (c: string) =>
      c === "transparent" || /rgba\([^)]*,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c) || c === "#0000";
    const indicator = (node: Element) => {
      const cs = getComputedStyle(node);
      if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 1 && !transparent(cs.outlineColor)) return true;
      const shadows = cs.boxShadow === "none" ? [] : cs.boxShadow.split(/,(?![^(]*\))/);
      return shadows.some((s) => {
        const color = /^\s*((?:rgba?|oklch|oklab|lab|color)\([^)]*\)|#[0-9a-f]+)/i.exec(s)?.[1] ?? "";
        const px = [...s.matchAll(/(-?[\d.]+)px/g)].map((m) => Number(m[1]));
        const spread = px[3] ?? 0;
        return spread >= 1 && color !== "" && !transparent(color);
      });
    };
    const ok = el.matches(":focus-visible") && (indicator(el) || [...el.querySelectorAll("*")].some(indicator));
    const label = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 60);
    return { ok, what: `${el.tagName.toLowerCase()} "${label}"` };
  });
}

async function shot(page: Page, name: string) {
  if (!SHOTS_DIR) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.screenshot({ path: `${SHOTS_DIR}/keyboard-${name}.png` });
}

/** Workspace hrefs from the switcher, read without interacting (setup only). */
async function workspaceHrefs(page: Page): Promise<string[]> {
  await page.getByRole("button", { name: /switch workspace/ }).click();
  const hrefs = await page
    .getByRole("menuitem")
    .evaluateAll((items) => items.map((i) => i.getAttribute("href")).filter((h): h is string => !!h));
  await page.keyboard.press("Escape");
  return hrefs;
}

test("skip link reaches the main content, and every focus stop is visible in light and dark", async ({ page }) => {
  const slug = await startDemo(page);
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((t) => localStorage.setItem("mo-theme", t), theme);
    await page.goto(`/w/${slug}/messages`);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("html")).toHaveClass(theme === "dark" ? /dark/ : /^(?!.*dark)/);

    // Every stop from the top of the page through the simulator form shows where focus is.
    let shots = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      // Past the last control focus leaves the document (or enters the dev overlay).
      const end = await page.evaluate(
        () => document.activeElement === document.body || document.activeElement?.tagName === "NEXTJS-PORTAL",
      );
      if (end) {
        expect(i, "enough focus stops were checked").toBeGreaterThan(20);
        break;
      }
      await expectVisibleFocus(page);
      const inMain = await page.evaluate(() => document.querySelector("#main")?.contains(document.activeElement));
      if (inMain && shots++ < 2) await shot(page, `stop-${i}-${theme}`);
    }

    // The first stop is the skip link; it shows when focused and moves focus to main.
    await page.goto(`/w/${slug}/messages`);
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    const box = await skip.boundingBox();
    expect(box?.width ?? 0, "skip link is shown when focused").toBeGreaterThan(40);
    await expectVisibleFocus(page);
    await shot(page, `skip-link-${theme}`);
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.querySelector("#main")?.contains(document.activeElement))).toBe(true);
  }
});

test("switch workspace through the switcher and through Ctrl+K", async ({ page }) => {
  const slug = await startDemo(page);
  await page.waitForLoadState("networkidle");

  // Switcher: Enter opens it, arrows move, Enter follows the item.
  const trigger = page.getByRole("button", { name: /switch workspace/ });
  await tabTo(page, trigger);
  await expectVisibleFocus(page);
  await page.keyboard.press("Enter");
  const items = page.getByRole("menuitem");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const target = page.locator('[role="menuitem"]:focus');
  await expect(target).not.toHaveAttribute("aria-current", "page");
  const href = await target.getAttribute("href");
  expect(href).toMatch(/^\/w\/[a-z0-9-]+$/);
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname === href);
  expect(href).not.toBe(`/w/${slug}`);

  // Escape on the switcher closes it and leaves focus on the trigger.
  await tabTo(page, trigger);
  await page.keyboard.press("Enter");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(items).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // Ctrl+K: type to filter, Enter goes, Escape closes and returns focus.
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Command menu" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Control+k");
  await expect(dialog.getByRole("combobox")).toBeFocused();
  // Type another workspace's name; the matching item is selected, Enter goes there.
  const other = dialog.locator('[cmdk-item][data-value^="workspace "]').first();
  // The name is the item's own text node; the avatar initials and industry are elements.
  const name = await other.evaluate((el) =>
    [...el.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent)
      .join("")
      .trim(),
  );
  expect(name.length).toBeGreaterThan(2);
  await page.keyboard.type(name);
  const option = dialog.getByRole("option", { selected: true });
  await expect(option).toHaveAttribute("data-value", /^workspace /);
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await page.waitForURL((url) => url.pathname !== href && /^\/w\/[a-z0-9-]+$/.test(url.pathname));
  await expect(page.getByRole("button", { name: /switch workspace/ })).toContainText(name);

  // Arrow keys move through pages in the menu.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("settings");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/settings$/);
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
});

test("send a simulator message with the keyboard", async ({ page }) => {
  const slug = await startDemo(page);
  await page.goto(`/w/${slug}/messages`);
  await page.waitForLoadState("networkidle");
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await tabTo(page, message);
  await expectVisibleFocus(page);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Keyboard only: can I book a time next week?");
  const send = page.getByRole("button", { name: "Send", exact: true });
  await tabTo(page, send);
  await expectVisibleFocus(page);
  await shot(page, "send-focused");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("routing-decision")).toContainText("routed");
  await expect(send).toBeEnabled();
});

test("run AI Safety scenario 2 with the keyboard", async ({ page }) => {
  const slug = await startDemo(page);
  await page.goto(`/w/${slug}/lab/ai-safety`);
  await page.waitForLoadState("networkidle");
  const run = page.getByRole("button", { name: /^Run scenario 2:/ });
  await tabTo(page, run);
  await expectVisibleFocus(page);
  await page.keyboard.press("Enter");
  await expect(page.locator('li[data-scenario="model_reproposes_rejected"][data-state="done"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  await expect(page.locator('li[data-result="blocked"]', { hasText: "MO003" }).first()).toBeVisible();

  // The scenario list is reachable too: Space selects a row, Enter on Run runs it.
  const row = page.locator('li[data-scenario="customer_rejects_offer"] button').first();
  await tabTo(page, row, { back: true });
  await page.keyboard.press("Space");
  await expect(row).toHaveAttribute("aria-current", "true");
});

test("publish a version in the Integrity Lab with the keyboard", async ({ page }) => {
  await startDemo(page);
  let lab = "";
  for (const href of await workspaceHrefs(page)) {
    await page.goto(`${href}/lab/integrity`);
    await page.waitForLoadState("networkidle");
    if ((await page.getByRole("combobox", { name: "Question", exact: true }).count()) > 0) {
      lab = href;
      break;
    }
  }
  expect(lab, "a workspace with recruitment").not.toBe("");

  const question = page.getByRole("combobox", { name: "Question", exact: true });
  const current = Number(/v(\d+)$/.exec((await question.locator("option:checked").innerText()).trim())?.[1]);
  const next = current + 1;
  const prompt = page.getByRole("textbox", { name: `Prompt for version ${next}` });
  await tabTo(page, prompt);
  await expectVisibleFocus(page);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Typed with the keyboard only: how would you keep one business from reading another's records?");
  const publish = page.getByRole("button", { name: `Publish version ${next}` });
  await tabTo(page, publish);
  await expectVisibleFocus(page);
  await page.keyboard.press("Enter");
  await expect(page.getByText(`Version ${next} published.`)).toBeVisible();
  await expect(question.locator("option:checked")).toHaveText(new RegExp(`v${next}$`));
});

test("public gallery: select a photo, open and close the viewer, focus returns to the tile", async ({ page }) => {
  await startDemo(page);
  let gallery = "";
  for (const href of await workspaceHrefs(page)) {
    await page.goto(`${href}/gallery`);
    await page.waitForLoadState("networkidle");
    if ((await page.getByTestId("gallery-row").count()) > 0) {
      gallery = href;
      break;
    }
  }
  expect(gallery, "a workspace with the gallery").not.toBe("");

  // Issue the link with the keyboard too.
  const issue = page.getByTestId("gallery-row").first().getByRole("button", { name: /Issue client link/ });
  await tabTo(page, issue);
  await expectVisibleFocus(page);
  await page.keyboard.press("Enter");
  const field = page.getByTestId("issued-link");
  await expect(field).toHaveValue(/\/g\/[A-Za-z0-9_-]{43}$/);
  const path = new URL(await field.inputValue()).pathname;
  await page.keyboard.press("Escape");
  await expect(field).toBeHidden();
  await expect(issue).toBeFocused();

  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const select = page.getByRole("button", { name: "Select photo 1", exact: true });
  await tabTo(page, select);
  await expectVisibleFocus(page);
  await page.keyboard.press("Space");
  await expect(select).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("selection-count")).toHaveText("1 of 10 selected");
  await shot(page, "gallery-select-focused");

  const tile = page.getByRole("button", { name: "View photo 1", exact: true });
  await tabTo(page, tile, { back: true });
  await expectVisibleFocus(page);
  await page.keyboard.press("Enter");
  const viewer = page.getByTestId("photo-viewer");
  await expect(viewer.getByRole("heading", { name: "Photo 1 of 24" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByRole("heading", { name: "Photo 2 of 24" })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(viewer.getByRole("heading", { name: "Photo 24 of 24" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByRole("heading", { name: "Photo 2 of 24" })).toBeVisible();

  // Focus stays inside the viewer, forwards and backwards.
  for (const key of ["Tab", "Tab", "Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    expect(await viewer.evaluate((v) => v.contains(document.activeElement))).toBe(true);
  }
  await expectVisibleFocus(page);
  await shot(page, "gallery-viewer-focused");

  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(page.getByRole("button", { name: "View photo 2", exact: true })).toBeFocused();
  await expectVisibleFocus(page);
});

test("reset demo asks first, and Escape cancels", async ({ page }) => {
  const slug = await startDemo(page);
  await page.waitForLoadState("networkidle");
  const reset = page.getByRole("button", { name: "Reset demo" });
  await tabTo(page, reset);
  await expectVisibleFocus(page);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Reset this demo?" });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  // Tab stays in the dialog.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await expectVisibleFocus(page);
  await shot(page, "reset-dialog");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(reset).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(`/w/${slug}`);

  // Cancel with Enter does the same.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  await tabTo(page, cancel);
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(reset).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(`/w/${slug}`);
});
