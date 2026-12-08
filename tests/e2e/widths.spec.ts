import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { expectNoHorizontalOverflow, startDemo } from "./helpers";

/**
 * Width matrix from DESIGN_SYSTEM.md "Responsive and accessibility checks": every page at
 * eight portrait widths, plus two landscape phones for the public gallery and Messages.
 * One demo session for the whole file; viewports change in place, so client state (a trace,
 * a probe run) stays on screen while the widths are walked.
 *
 * Each portrait walk ends with 1280 x 800 at 200% zoom (a 640 x 400 CSS viewport).
 *
 * Optional: E2E_SHOTS_DIR=/some/dir saves a full-page screenshot per page and width
 * (light, plus dark at 375 and 1440). Nothing is asserted on the images.
 */
const SHOTS_DIR = process.env.E2E_SHOTS_DIR;

const PORTRAIT = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 1366 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];
const LANDSCAPE = [
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];
const DARK_WIDTHS = new Set([375, 1440]);
/** 1280 x 800 at 200% browser zoom is a 640 x 400 CSS viewport at twice the pixel density. */
const ZOOM_200 = { width: 640, height: 400 };

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;
const urls: Record<string, string> = {};

async function setTheme(p: Page, theme: "light" | "dark") {
  await p.evaluate((dark) => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  }, theme === "dark");
}

async function settle(p: Page) {
  await p.waitForFunction(
    () =>
      document
        .getAnimations()
        .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
    undefined,
    { timeout: 5_000 },
  );
}

async function shot(p: Page, name: string) {
  if (!SHOTS_DIR) return;
  await p.screenshot({ path: `${SHOTS_DIR}/${name}.png`, fullPage: true });
}

/** Walks the widths on the page as it is now: overflow check everywhere, screenshots if asked. */
async function walk(p: Page, name: string, sizes = PORTRAIT) {
  await p.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  for (const size of sizes) {
    await p.setViewportSize(size);
    await settle(p);
    await expect(p.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expectNoHorizontalOverflow(p);
    const suffix = sizes === LANDSCAPE ? `landscape-${size.width}x${size.height}` : `${size.width}`;
    await shot(p, `${name}-${suffix}`);
    if (sizes === PORTRAIT && DARK_WIDTHS.has(size.width)) {
      await setTheme(p, "dark");
      await settle(p);
      await expectNoHorizontalOverflow(p);
      await shot(p, `${name}-${suffix}-dark`);
      await setTheme(p, "light");
    }
  }
  if (sizes === PORTRAIT) {
    await p.setViewportSize(ZOOM_200);
    await settle(p);
    await expect(p.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expectNoHorizontalOverflow(p);
    await shot(p, `${name}-zoom200-1280x800`);
    if (SHOTS_DIR) {
      // What stays on screen after scrolling: sticky bars must leave room for content.
      await p.mouse.wheel(0, 600);
      await p.waitForTimeout(150);
      await p.screenshot({ path: `${SHOTS_DIR}/${name}-zoom200-scrolled.png` });
      await p.evaluate(() => window.scrollTo(0, 0));
    }
  }
}

/** Document title per page visited, checked for uniqueness at the end. */
const titles = new Map<string, string>();

async function open(p: Page, path: string, name = path) {
  await p.setViewportSize(PORTRAIT[6]);
  await p.goto(path);
  await p.waitForLoadState("networkidle");
  // One h1 per page, and a descriptive title that is not just the product name.
  await expect(p.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(p).toHaveTitle(/\S/);
  titles.set(name, await p.title());
}

/** Workspaces from the switcher: capabilities decide where each page has content. */
async function workspaceHrefs(p: Page): Promise<string[]> {
  await p.getByRole("button", { name: /switch workspace/ }).click();
  const hrefs = await p
    .getByRole("menuitem")
    .evaluateAll((items) => items.map((i) => i.getAttribute("href")).filter((h): h is string => !!h));
  await p.keyboard.press("Escape");
  return hrefs;
}

async function newSession(browser: Browser) {
  context = await browser.newContext({ viewport: PORTRAIT[6] });
  // Light unless a walk switches it; the stored preference would otherwise follow the OS.
  await context.addInitScript(() => localStorage.setItem("mo-theme", "light"));
  page = await context.newPage();
}

test.beforeAll(async ({ browser }, info) => {
  // One project is enough: the matrix sets its own viewports.
  test.skip(info.project.name !== "desktop-1440", "runs once, in desktop-1440");
  test.setTimeout(120_000);
  await newSession(browser);
  const first = await startDemo(page);
  urls.base = `/w/${first}`;
  const hrefs = await workspaceHrefs(page);

  for (const href of hrefs) {
    await page.goto(`${href}/recruitment`);
    await page.waitForLoadState("networkidle");
    const compare = page.getByRole("link", { name: "Compare versions" }).first();
    if ((await compare.count()) > 0) {
      urls.recruitment = href;
      urls.compare = (await compare.getAttribute("href")) ?? "";
      break;
    }
  }
  for (const href of hrefs) {
    await page.goto(`${href}/gallery`);
    await page.waitForLoadState("networkidle");
    if ((await page.getByTestId("gallery-row").count()) > 0) {
      urls.gallery = href;
      break;
    }
  }
  expect(urls.recruitment, "a workspace with recruitment").toBeTruthy();
  expect(urls.gallery, "a workspace with the gallery").toBeTruthy();

  await page.goto(`${urls.recruitment}/recruitment/interviews`);
  urls.interview =
    (await page.locator('a[href*="/recruitment/interviews/"]').first().getAttribute("href")) ?? "";
  expect(urls.interview).toMatch(/\/recruitment\/interviews\/[0-9a-f-]{36}$/);

  await page.goto(`${urls.gallery}/gallery`);
  await page.getByTestId("gallery-row").first().getByRole("button", { name: /Issue client link/ }).click();
  const field = page.getByTestId("issued-link");
  await expect(field).toHaveValue(/\/g\/[A-Za-z0-9_-]{43}$/);
  urls.publicGallery = new URL(await field.inputValue()).pathname;
  await page.keyboard.press("Escape");
});

test.afterAll(async () => {
  await context?.close();
});

test("landing", async () => {
  await open(page, "/", "landing");
  await walk(page, "landing");
});

test("overview", async () => {
  await open(page, urls.base, "overview");
  await walk(page, "overview");
});

test("messages, after one send", async () => {
  await open(page, `${urls.base}/messages`, "messages");
  const send = page.getByRole("button", { name: "Send", exact: true });
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Hi, can I book a time next week?");
  await send.click();
  await expect(page.getByTestId("routing-decision")).toContainText("routed");
  await expect(send).toBeEnabled();
  await walk(page, "messages");
  await walk(page, "messages", LANDSCAPE);
});

test("recruitment library", async () => {
  await open(page, `${urls.recruitment}/recruitment`, "recruitment-library");
  await walk(page, "recruitment-library");
});

test("recruitment interviews", async () => {
  await open(page, `${urls.recruitment}/recruitment/interviews`, "recruitment-interviews");
  await walk(page, "recruitment-interviews");
});

test("recruitment interview detail", async () => {
  await open(page, urls.interview, "recruitment-interview");
  await walk(page, "recruitment-interview");
});

test("recruitment compare", async () => {
  await open(page, urls.compare, "recruitment-compare");
  await walk(page, "recruitment-compare");
});

test("gallery admin", async () => {
  await open(page, `${urls.gallery}/gallery`, "gallery-admin");
  await walk(page, "gallery-admin");
});

test("settings", async () => {
  await open(page, `${urls.base}/settings`, "settings");
  await walk(page, "settings");
});

test("lab: isolation, after a run", async () => {
  test.setTimeout(180_000);
  await open(page, `${urls.base}/lab/isolation`, "lab-isolation");
  await page.getByRole("button", { name: "Run all probes" }).click();
  // Layout after a run either way: the results, or the request error panel.
  await expect(page.getByTestId("probe-summary").or(page.getByRole("alert"))).toBeVisible({ timeout: 60_000 });
  await walk(page, "lab-isolation");
});

test("lab: AI safety, after scenario 2", async () => {
  test.setTimeout(180_000);
  await open(page, `${urls.base}/lab/ai-safety`, "lab-ai-safety");
  await page.getByRole("button", { name: /^Run scenario 2:/ }).click();
  await expect(page.locator('li[data-scenario="model_reproposes_rejected"][data-state="done"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  await walk(page, "lab-ai-safety");
});

test("lab: integrity", async () => {
  test.setTimeout(180_000);
  await open(page, `${urls.recruitment}/lab/integrity`, "lab-integrity");
  await walk(page, "lab-integrity");
});

test("lab: reuse, example filled", async () => {
  await open(page, `${urls.base}/lab/reuse`, "lab-reuse");
  await page.getByRole("button", { name: "Fill example" }).click();
  await walk(page, "lab-reuse");
});

test("lab: evidence", async () => {
  await open(page, `${urls.base}/lab/evidence`, "lab-evidence");
  await walk(page, "lab-evidence");
});

test("lab: architecture", async () => {
  await open(page, `${urls.base}/lab/architecture`, "lab-architecture");
  await walk(page, "lab-architecture");
});

test("public gallery", async () => {
  test.setTimeout(180_000);
  await open(page, urls.publicGallery, "public-gallery");
  await expect(page.getByTestId("photo-tile").first()).toBeVisible();
  await expect(page).toHaveTitle("Your photo gallery");
  await walk(page, "public-gallery");
  await walk(page, "public-gallery", LANDSCAPE);
});

test("public gallery unavailable", async () => {
  await open(page, `/g/${"A".repeat(43)}`, "public-unavailable");
  await expect(page.getByTestId("gallery-unavailable")).toBeVisible();
  await expect(page).toHaveTitle("Gallery not available");
  await walk(page, "public-unavailable");
});

test("every page has its own title", async () => {
  expect(titles.size, "pages visited").toBe(17);
  const byTitle = new Map<string, string[]>();
  for (const [name, title] of titles) byTitle.set(title, [...(byTitle.get(title) ?? []), name]);
  const shared = [...byTitle].filter(([, names]) => names.length > 1);
  expect(shared, JSON.stringify(Object.fromEntries(titles), null, 2)).toEqual([]);
});
