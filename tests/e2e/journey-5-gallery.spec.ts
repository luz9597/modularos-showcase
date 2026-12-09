import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";

import { expectAccessible, expectNoHorizontalOverflow, startDemo } from "./helpers";

// Optional: E2E_SHOTS_DIR=/some/dir saves review screenshots. Nothing is asserted on them.
const SHOTS_DIR = process.env.E2E_SHOTS_DIR;
const FN = `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:24521"}/functions/v1/gallery-access`;
const LIMIT_TEXT = "Limit reached. Remove one to choose another";

async function shot(page: Page, info: TestInfo, name: string, fullPage = false) {
  if (!SHOTS_DIR) return;
  // The dev-mode indicator is not part of the product.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.screenshot({ path: `${SHOTS_DIR}/${name}-${info.project.name}.png`, fullPage });
}

/** The workspace whose gallery page lists galleries (capability from data, not a name). */
async function findGalleryWorkspace(page: Page): Promise<string> {
  await page.getByRole("button", { name: /switch workspace/ }).click();
  const hrefs = await page
    .getByRole("menuitem")
    .evaluateAll((items) => items.map((i) => i.getAttribute("href")).filter((h): h is string => !!h));
  await page.keyboard.press("Escape");
  for (const href of hrefs) {
    await page.goto(`${href}/gallery`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if ((await page.getByTestId("gallery-row").count()) > 0) return href;
  }
  throw new Error("no workspace with the gallery capability");
}

async function issueLink(page: Page, title: RegExp): Promise<string> {
  const row = page.getByTestId("gallery-row").filter({ has: page.getByRole("heading", { name: title }) });
  await row.getByRole("button", { name: /Issue client link/ }).click();
  const field = page.getByTestId("issued-link");
  await expect(field).toHaveValue(/\/g\/[A-Za-z0-9_-]{43}$/);
  await expect(page.getByText(/stores only a SHA-256 hash/)).toBeVisible();
  const url = await field.inputValue();
  await page.keyboard.press("Escape");
  await expect(field).toBeHidden();
  return new URL(url).pathname;
}

/** A browser page with no session cookie: the token alone must be enough. */
async function clientPage(browser: Browser, page: Page, size?: { width: number; height: number }) {
  const viewport = size ?? page.viewportSize() ?? { width: 375, height: 812 };
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 768 });
  return context.newPage();
}

test("journey 5: issue a link, select to the limit, confirm, download", async ({ page, browser, request }, info) => {
  test.setTimeout(240_000);
  await startDemo(page);
  await findGalleryWorkspace(page);
  await expect(page.getByRole("heading", { level: 1, name: "Gallery" })).toBeVisible();
  await expect(page.getByTestId("gallery-row")).toHaveCount(3);
  await expect(page.getByText(/Synthetic data/)).toBeVisible();
  await expect(page.locator('[data-testid="gallery-row"][data-state="expired"]')).toHaveCount(1);
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page);
  await shot(page, info, "admin", true);

  const galleryPath = await issueLink(page, /^Portrait session/);
  const token = galleryPath.split("/").pop()!;

  // Extra viewports, once.
  if (info.project.name === "mobile-375") {
    for (const size of [
      { width: 320, height: 700, name: "public-320" },
      { width: 667, height: 375, name: "public-landscape-667x375" },
      { width: 768, height: 1024, name: "public-768" },
    ]) {
      const p = await clientPage(browser, page, size);
      await p.goto(galleryPath);
      await expect(p.getByTestId("selection-count")).toHaveText("0 of 10 selected");
      await p.waitForLoadState("networkidle");
      await expectNoHorizontalOverflow(p);
      await shot(p, info, size.name);
      await p.context().close();
    }
  }

  const client = await clientPage(browser, page);
  await client.goto(galleryPath);
  await expect(client.getByRole("heading", { level: 1, name: /^Hello / })).toBeVisible();
  await expect(client.getByTestId("expiry")).toContainText(/Available until \w+day \d+ \w+/);
  await expect(client.getByTestId("expiry")).toContainText(/\d+ days left/);
  await expect(client.getByText("Demo gallery. Photos are CC0, with no real client in them.")).toBeVisible();
  const count = client.getByTestId("selection-count");
  const hint = client.getByTestId("selection-hint");
  await expect(count).toHaveText("0 of 10 selected");
  await expect(client.getByTestId("photo-tile")).toHaveCount(24);
  await client.waitForLoadState("networkidle");
  await expectNoHorizontalOverflow(client);
  await expectAccessible(client);
  await shot(client, info, "public");

  // Nine choices from this phone.
  for (let n = 1; n <= 9; n++) {
    await client.getByRole("button", { name: `Select photo ${n}`, exact: true }).click();
    await expect(count).toHaveText(`${n} of 10 selected`);
  }
  // Selections go out one at a time; let this phone's land before the other device acts.
  await expect(client.locator('button[aria-busy="true"]')).toHaveCount(0);
  // Another device takes the last place directly through the function.
  const view = await (await request.post(FN, { data: { action: "view", token } })).json();
  const last = view.photos[23];
  const other = await request.post(FN, { data: { action: "select", token, photo_id: last.id, selected: true } });
  expect(other.status()).toBe(200);
  expect((await other.json()).selected_count).toBe(10);

  // This phone still shows 9 free places' worth of state; the database refuses the 10th here.
  const tenth = client.getByRole("button", { name: "Select photo 10", exact: true });
  const refused = client.waitForResponse(
    (r) => r.url().startsWith(FN) && r.request().postDataJSON()?.action === "select" && r.status() === 409,
  );
  await tenth.click();
  const verdict = await (await refused).json();
  expect(verdict.code).toBe("MO008");
  // The screen now shows the server's state, not the optimistic one.
  await expect(hint).toHaveText(/Limit reached\. Your package allows 10 photos/);
  await expect(count).toHaveText("10 of 10 selected");
  await expect(tenth).toHaveAttribute("aria-pressed", "false");
  await expect(client.getByTestId("photo-tile").nth(23)).toHaveAttribute("data-selected", "true");

  // At the limit the remaining checks are disabled and the bar says so.
  const eleventh = client.getByRole("button", { name: "Select photo 11", exact: true });
  await expect(eleventh).toHaveAttribute("aria-disabled", "true");
  // aria-disabled keeps it focusable; activating it is answered by the bar and nothing is sent.
  await eleventh.focus();
  await client.keyboard.press("Enter");
  await expect(hint).toHaveText(LIMIT_TEXT);
  await expect(count).toHaveText("10 of 10 selected");
  await expect(eleventh).toHaveAttribute("aria-pressed", "false");
  await expectAccessible(client);
  await shot(client, info, "public-limit-reached");

  // Viewer: arrows, download, Escape returns focus to the tile last shown.
  await client.getByRole("button", { name: "View photo 1", exact: true }).click();
  const viewer = client.getByTestId("photo-viewer");
  await expect(viewer.getByRole("heading", { name: "Photo 1 of 24" })).toBeVisible();
  await client.keyboard.press("ArrowRight");
  await expect(viewer.getByRole("heading", { name: "Photo 2 of 24" })).toBeVisible();
  await expect(viewer.locator("img")).toHaveJSProperty("complete", true);
  await expectAccessible(client);
  await shot(client, info, "public-viewer");

  const issued = client.waitForResponse(
    (r) => r.url().startsWith(FN) && r.request().postDataJSON()?.action === "download",
  );
  const download = client.waitForEvent("download");
  await viewer.getByRole("button", { name: "Download" }).click();
  const reply = await (await issued).json();
  expect(reply.stage).toBe("url_issued");
  expect(reply.url).toContain("/storage/v1/object/sign/");
  expect((await download).suggestedFilename()).toBe("photo-02.webp");
  await expect(client.getByText("Download started")).toBeVisible();
  await expect(client.getByText(/saved/i)).toHaveCount(0);

  await client.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(client.getByRole("button", { name: "View photo 2", exact: true })).toBeFocused();

  // Review, then confirm.
  await client.getByRole("button", { name: "Review" }).click();
  const sheet = client.getByRole("dialog", { name: "Your selection" });
  await expect(sheet.getByRole("button", { name: /^Remove photo/ })).toHaveCount(10);
  await sheet.getByRole("button", { name: "Confirm selection" }).click();
  const dialog = client.getByRole("dialog", { name: "Confirm 10 photos?" });
  await expect(dialog.getByText("You will not be able to change them.")).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click();

  const banner = client.getByTestId("confirmed-banner");
  await expect(banner).toContainText("Selection confirmed");
  await expect(banner).toContainText("You chose 10 photos");
  await expect(client.getByRole("button", { name: /^Select photo/ })).toHaveCount(0);
  await expect(client.getByRole("button", { name: "Review" })).toHaveCount(0);
  await client.waitForLoadState("networkidle");
  await expectNoHorizontalOverflow(client);
  await expectAccessible(client);
  await shot(client, info, "public-confirmed");

  // The database keeps it locked, whatever a client sends.
  const late = await request.post(FN, { data: { action: "select", token, photo_id: last.id, selected: false } });
  expect(late.status()).toBe(409);
  expect((await late.json()).code).toBe("MO009");
  await client.context().close();

  // Admin sees what the server recorded.
  await page.reload();
  const fresh = page.getByTestId("gallery-row").filter({ has: page.getByRole("heading", { name: /^Portrait session/ }) });
  await expect(fresh).toHaveAttribute("data-state", "confirmed");
  await expect(fresh.getByTestId("selected-count")).toHaveText("10 of 10");
  await expect(fresh.getByText("url_issued").locator("..")).toContainText("1");

  // Reminders: the second run finds nothing new.
  const runs = page.getByTestId("reminder-runs");
  await page.getByRole("button", { name: "Run reminders now" }).click();
  await expect(runs.locator("li")).toHaveCount(1);
  await page.getByRole("button", { name: "Run reminders now" }).click();
  await expect(runs.locator("li")).toHaveCount(2);
  await expect(runs.locator("li").first()).toContainText("0 new reminders");
  const soon = page.getByTestId("gallery-row").filter({ has: page.getByRole("heading", { name: /^Family session/ }) });
  await expect(soon.getByTestId("reminders")).toContainText("expiry_soon");
  // Let the button finish fading back from its pending state before measuring contrast.
  const runButton = page.getByRole("button", { name: "Run reminders now" });
  await expect(runButton).toBeEnabled();
  await expect.poll(() => runButton.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await expectAccessible(page);
});

test("journey 5: expired and unknown links show the same page", async ({ page, browser }, info) => {
  await startDemo(page);
  await findGalleryWorkspace(page);
  const expiredPath = await issueLink(page, /^Headshots/);
  const soonPath = await issueLink(page, /^Family session/);

  const client = await clientPage(browser, page);
  // Under 48 hours the time left is set in the warning colour.
  await client.goto(soonPath);
  const left = client.getByTestId("expiry").getByText(/^\d+ hours left$/);
  await expect(left).toBeVisible();
  await expect(left).toHaveClass(/text-warning/);
  await expectAccessible(client);
  await shot(client, info, "public-expiring-soon");

  await client.goto(expiredPath);
  const main = client.getByTestId("gallery-unavailable");
  await expect(main.getByRole("heading", { level: 1, name: "This gallery is not available" })).toBeVisible();
  const expiredText = await main.innerText();
  await expect(client.locator("img")).toHaveCount(0);
  await expectNoHorizontalOverflow(client);
  await expectAccessible(client);
  await shot(client, info, "public-expired");

  for (const path of ["/g/" + "A".repeat(43), "/g/not-a-token"]) {
    await client.goto(path);
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await main.innerText()).toBe(expiredText);
  }
  await shot(client, info, "public-invalid");
  await client.context().close();
});

test("gallery admin in dark theme", async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem("mo-theme", "dark"));
  await startDemo(page);
  await findGalleryWorkspace(page);
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expectAccessible(page);
  await shot(page, info, "admin-dark", true);
});
