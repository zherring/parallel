import { test, expect, type Page } from "next/experimental/testmode/playwright";
import { PIXEL } from "./fixtures";

const SCORSESE = "/p/1032-martin-scorsese+3661-thelma-schoonmaker";
const ANDERSON = "/p/5655-wes-anderson+1532-bill-murray";
const FIRST = "i-want-to-thank-first-of";
const SECOND = "money-didnt-mean-anything-to-me";
const people: Record<string, string> = {
  "1032": "Martin Scorsese", "3661": "Thelma Schoonmaker", "5655": "Wes Anderson", "1532": "Bill Murray", "488": "Steven Spielberg", "491": "John Williams",
  // The pairs of the quotes that set the extremes of the fit (see `FIT_EXTREMES`).
  "4185": "Emmanuel Lubezki", "11218": "Alfonso Cuarón", "2372": "Guillermo del Toro", "10828": "Ron Perlman",
  "3098": "Nino Rota", "4415": "Federico Fellini", "2710": "James Cameron", "10205": "Sigourney Weaver",
};
/** The people TMDB has no photo of. John Williams has a committed cut, so the page shows the photo of the cut (`profilePathFor`), not initials. */
const NO_PHOTO = new Set(["491"]);

test.beforeEach(async ({ page, next }) => {
  await page.route("https://image.tmdb.org/**", (route) => route.fulfill({ contentType: "image/png", body: PIXEL }));
  next.onFetch((request) => {
    const url = new URL(request.url);
    if (url.hostname !== "api.themoviedb.org") return "abort";
    const match = url.pathname.match(/^\/3\/person\/(\d+)(\/movie_credits)?$/);
    if (match && people[match[1]]) {
      if (!match[2]) return Response.json({ id: Number(match[1]), name: people[match[1]], profile_path: NO_PHOTO.has(match[1]) ? null : `/portrait-${match[1]}.jpg`, biography: "A biography for the Quotes study." });
      return Response.json({ cast: [{ id: 1, title: "A Shared Film", release_date: "1998-01-01", poster_path: null, vote_count: 100, order: 0, character: "Lead" }], crew: [] });
    }
    if (url.pathname === "/3/discover/movie") return Response.json({ total_pages: 1, results: [] });
    return "abort";
  });
});

const deck = (page: Page) => page.locator("[data-quote-exhibit-deck]");
const active = (page: Page) => deck(page).locator('[data-quote-slide][aria-current="true"]');
const backdrop = (page: Page) => deck(page).locator(".quote-exhibit-media");
const scroller = (page: Page) => page.getByRole("region", { name: "Quotes exhibition", exact: true });

async function openExhibit(page: Page, path = `${SCORSESE}?view=clippings`) {
  await page.goto(path);
  await expect(deck(page)).toBeVisible();
  await expect(scroller(page)).toBeFocused();
}

async function expectSnap(page: Page, index: number) {
  await expect.poll(() => scroller(page).evaluate((element, target) => Math.abs(element.scrollTop - target * element.clientHeight), index)).toBeLessThan(1);
}

test("the split exhibit keeps compact navigation without the masthead, with framed imagery and one viewport per quote", async ({ page }) => {
  await page.goto(`${SCORSESE}?view=timeline`);
  await expect(deck(page)).toHaveCount(0);
  await expect(page.locator("[data-people-bar]")).toBeVisible();

  const views = page.getByRole("navigation", { name: "Views", exact: true });
  await expect(views.getByRole("link", { name: "Timeline", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-people-bar]")).toBeVisible();
  await expect(deck(page)).toHaveCount(0);
  await views.getByRole("link", { name: "Quotes", exact: true }).click();
  await expect(scroller(page)).toBeFocused();
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await expect(scroller(page)).toHaveCSS("scroll-snap-type", "y mandatory");
  await expect(active(page).locator(".quote-exhibit-quote")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const credit = deck(page).getByRole("link", { name: /Portraits via TMDB/ });
  await expect(credit).toHaveAttribute("href", "https://www.themoviedb.org/");
  await expect(credit).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("button", { name: /Photograph|Portraits|Reading view/ })).toHaveCount(0);
  await expect(page.locator("[data-people-bar]")).toBeVisible();
  await expect(page.locator("[data-people-bar]")).toHaveAttribute("data-hero", "collapsed");
  await expect(page.locator("[data-hero-body]")).toBeHidden();
  await credit.click({ trial: true });
  await expect(active(page).locator(".quote-exhibit-context")).toBeVisible();
  const share = active(page).getByRole("button", { name: /Share this quote/ });
  await expect(share).toHaveCSS("opacity", "1");
  expect((await share.boundingBox())!.y + (await share.boundingBox())!.height).toBeLessThan((await active(page).locator("blockquote").boundingBox())!.y);

  for (const [width, height] of [[1440, 900], [768, 900], [390, 844], [464, 538], [650, 900], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expectSnap(page, 0);
    expect(await deck(page).boundingBox()).toEqual({ x: 0, y: 0, width, height });
    const media = (await backdrop(page).boundingBox())!;
    const frame = (await deck(page).locator(".quote-exhibit-visual").boundingBox())!;
    const plate = (await active(page).locator(".quote-exhibit-plate").boundingBox())!;
    const siteBackground = await page.locator("body").evaluate((element) => getComputedStyle(element).backgroundColor);
    await expect(backdrop(page)).toHaveCSS("background-color", siteBackground);
    await expect(deck(page)).not.toHaveCSS("background-color", siteBackground);
    expect(frame.x).toBeGreaterThan(media.x);
    expect(frame.x + frame.width).toBeLessThan(media.x + media.width);
    expect(frame.y).toBeGreaterThan(media.y);
    const bar = (await page.locator("[data-people-bar]").boundingBox())!;
    expect(frame.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    await expect(page.getByRole("button", { name: /^People on this page:/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
    if (width >= 768) {
      expect(frame.y + frame.height).toBeLessThan(media.y + media.height);
      expect(media).toEqual({ x: 0, y: 0, width: width / 2, height });
      expect(Math.abs((frame.x - media.x) - (media.x + media.width - frame.x - frame.width))).toBeLessThanOrEqual(1);
      expect(frame.y + frame.height / 2).toBeCloseTo(media.y + media.height / 2, 0);
      expect(plate.x).toBeGreaterThan(media.x + media.width);
      expect(plate.x + plate.width).toBeLessThanOrEqual(width);
      await expect(backdrop(page)).toHaveCSS("border-right-width", "1px");
    } else {
      expect(media.width).toBe(width);
      expect(frame.x - media.x).toBeCloseTo(media.x + media.width - frame.x - frame.width, 0);
      // The portrait panel meets the quote panel: no empty strip below a small inset image.
      expect(frame.y + frame.height).toBeCloseTo(media.y + media.height, 0);
      expect(plate.y).toBeGreaterThan(media.y + media.height);
      await expect(backdrop(page)).toHaveCSS("border-bottom-width", "0px");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const toolbar = (await deck(page).locator(".quote-exhibit-toolbar").boundingBox())!;
    expect(toolbar.x).toBeGreaterThanOrEqual(0);
    expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(width);
    expect(plate.y + plate.height).toBeLessThanOrEqual(toolbar.y);
  }
});

test("mobile uses a broad stationary picture above a compact, top-aligned quote panel", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openExhibit(page);
  await page.evaluate(() => document.fonts.ready);
  const picture = deck(page).locator(".quote-exhibit-visual");
  const frame = (await picture.boundingBox())!;
  expect(frame.width).toBeGreaterThan(frame.height);
  expect(frame.width).toBeGreaterThan((await backdrop(page).boundingBox())!.width / 2);
  const text = (await active(page).locator("blockquote").boundingBox())!;
  const source = (await active(page).locator(".quote-exhibit-source").boundingBox())!;
  const toolbar = (await deck(page).locator(".quote-exhibit-toolbar").boundingBox())!;
  expect(text.y).toBeGreaterThan(frame.y + frame.height);
  expect(text.x).toBeGreaterThan(frame.x);
  expect(source.y + source.height).toBeLessThan(toolbar.y);
  expect(await active(page).locator(".quote-exhibit-plate").evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(false);

  // Scrolling the picture still advances the quotes without moving the picture itself.
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
  await page.mouse.wheel(0, 600);
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expectSnap(page, 1);
  expect(await picture.boundingBox()).toEqual(frame);

  // The compact proportions in the reference still leave a short quote's explainer and source on screen.
  await page.setViewportSize({ width: 464, height: 538 });
  await deck(page).getByRole("button", { name: "Previous quote", exact: true }).click();
  await expectSnap(page, 0);
  expect(await active(page).locator(".quote-exhibit-plate").evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(false);
  const compactSource = (await active(page).locator(".quote-exhibit-source").boundingBox())!;
  const compactToolbar = (await deck(page).locator(".quote-exhibit-toolbar").boundingBox())!;
  expect(compactSource.y + compactSource.height).toBeLessThan(compactToolbar.y);
});

test("native wheel scrolling snaps forwards and backwards by quote", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openExhibit(page);
  await page.mouse.move(100, 300); // Wheel over the stationary image pane still scrolls the deck.
  await page.mouse.wheel(0, 600);
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expectSnap(page, 1);
  await expect(page).toHaveURL(new RegExp(`quote=${SECOND}`));
  await page.mouse.wheel(0, -600);
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await expectSnap(page, 0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

for (const width of [1440, 390]) {
  test(`pairing controls and view navigation work above Quotes at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openExhibit(page);
    const bar = page.locator("[data-people-bar]");
    await expect(bar).toHaveAttribute("data-hero", "collapsed");
    await expect(bar.getByRole("link", { name: "Back to Parallel home", exact: true })).toBeVisible();
    await bar.getByRole("button", { name: /^People on this page:/ }).click();
    const field = page.getByRole("combobox", { name: "Add a person", exact: true });
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    await page.keyboard.press("Space");
    await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
    await bar.getByRole("button", { name: "Close people", exact: true }).click();
    await expect(field).toBeHidden();

    await bar.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await expect(settings).toBeVisible();
    if (width < 640) {
      const views = settings.getByRole("navigation", { name: "Views", exact: true });
      await expect(views.getByRole("link", { name: "Quotes", exact: true })).toHaveAttribute("aria-current", "page");
      await views.getByRole("link", { name: "Table", exact: true }).click();
    } else {
      await page.keyboard.press("Escape");
      await expect(settings).toBeHidden();
      const views = bar.getByRole("navigation", { name: "Views", exact: true });
      await expect(views.getByRole("link", { name: "Quotes", exact: true })).toHaveAttribute("aria-current", "page");
      await views.getByRole("link", { name: "Table", exact: true }).click();
    }
    await expect(deck(page)).toHaveCount(0);
    await expect(bar).toBeVisible();
    await expect(page.locator("[data-hero-body]")).toHaveCount(0);
    await expect(page).toHaveURL(/view=table/);
  });
}

test("Space advances, Shift+Space goes back, held Space advances once, and the ends wrap without adding history entries", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openExhibit(page, `${SCORSESE}?view=clippings&from=1980&to=2000`);
  const historyLength = await page.evaluate(() => history.length);
  await page.keyboard.press("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expectSnap(page, 1);
  await page.keyboard.press("Shift+Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await expectSnap(page, 0);

  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expectSnap(page, 1);

  const slides = deck(page).locator("[data-quote-slide]");
  const count = await slides.count();
  const lastId = await slides.last().getAttribute("data-quote-slide");
  await scroller(page).evaluate((element) => element.scrollTo({ top: element.scrollHeight, behavior: "instant" }));
  await expect(deck(page)).toHaveAttribute("data-active-quote", lastId!);
  await expectSnap(page, count - 1);
  await page.keyboard.press("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await expectSnap(page, 0);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  expect(await page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)))).toEqual({ view: "clippings", from: "1980", to: "2000", quote: FIRST });
});

// The router's copy of the address (`useSearchParams`, which the Views links below are built from) trails what the deck writes by a transition. An urgent
// re-render of the page in that gap (the people dialog opening here; a metrics response or a hydration effect for a visitor) hands the deck the older address.
test("a re-render that still carries the router's older address does not undo a Space press", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openExhibit(page);
  const quotes = page.getByRole("navigation", { name: "Views", exact: true }).getByRole("link", { name: "Quotes", exact: true });
  await expect(quotes).toHaveAttribute("href", new RegExp(`quote=${FIRST}`));
  await page.evaluate(() => {
    const seen: string[] = [];
    const target = document.querySelector("[data-quote-exhibit-deck]")!;
    new MutationObserver(() => seen.push(target.getAttribute("data-active-quote")!)).observe(target, { attributes: true, attributeFilter: ["data-active-quote"] });
    (window as unknown as { __seen: string[] }).__seen = seen;
  });

  // One task: the press writes the address and queues the router's update; the click then re-renders the page before that update has been rendered.
  await page.evaluate((id) => {
    document.querySelector("[data-quote-exhibit-deck] [role=region]")!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    document.querySelector<HTMLElement>(`[data-quote-slide="${id}"] .quote-exhibit-context a`)!.click();
  }, FIRST);

  await expect(quotes, "the router catches up with the quote the press moved to, not the one it left").toHaveAttribute("href", new RegExp(`quote=${SECOND}`));
  await expect(page.getByRole("dialog", { name: "Thelma Schoonmaker", exact: true })).toBeVisible();
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  expect(new URL(page.url()).searchParams.get("quote")).toBe(SECOND);
  expect(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)).toEqual([SECOND]);
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`wrapping to quote one visibly rewinds, unless reduced motion is requested: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await openExhibit(page);
    const slides = deck(page).locator("[data-quote-slide]");
    const count = await slides.count();
    const lastId = (await slides.last().getAttribute("data-quote-slide"))!;
    await scroller(page).evaluate((element) => element.scrollTo({ top: element.scrollHeight, behavior: "instant" }));
    await expect(deck(page)).toHaveAttribute("data-active-quote", lastId);
    await expectSnap(page, count - 1);
    const movement = await scroller(page).evaluate(async (element) => {
      const start = element.scrollTop;
      element.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      const frames: number[] = [];
      for (let i = 0; i < 10; i++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        frames.push(element.scrollTop);
      }
      return { start, frames };
    });
    if (reducedMotion === "reduce") {
      expect(movement.frames.every((position) => position === 0)).toBe(true);
    } else {
      expect(movement.frames.some((position) => position > 0 && position < movement.start)).toBe(true);
    }
    await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
    await expectSnap(page, 0);
  });
}

test("Space leaves typing, native button activation and a person's dialog alone; exiting cleans up the shortcut", async ({ page }) => {
  await openExhibit(page);
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Typing test");
    document.querySelector(".quote-exhibit-toolbar")!.append(input);
    input.focus();
  });
  await page.keyboard.press("Space");
  await expect(page.getByRole("textbox", { name: "Typing test" })).toHaveValue(" ");
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await page.getByRole("textbox", { name: "Typing test" }).evaluate((input) => input.remove());

  const next = deck(page).getByRole("button", { name: "Next quote", exact: true });
  await next.focus();
  await page.keyboard.press("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await deck(page).getByRole("button", { name: "Previous quote", exact: true }).click();
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  const person = active(page).locator(".quote-exhibit-context").getByRole("link", { name: "Thelma Schoonmaker", exact: true });
  await person.click();
  const panel = page.getByRole("dialog", { name: "Thelma Schoonmaker", exact: true });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(person).toBeFocused();

  await page.getByRole("navigation", { name: "Views", exact: true }).getByRole("link", { name: "Table", exact: true }).click();
  await expect(deck(page)).toHaveCount(0);
  await expect(page.locator("[data-people-bar]")).toBeVisible();
  const address = page.url();
  await page.locator("body").evaluate((body) => (body as HTMLElement).focus());
  await page.keyboard.press("Space");
  expect(page.url()).toBe(address);
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
  await page.getByRole("navigation", { name: "Views", exact: true }).getByRole("link", { name: "Timeline", exact: true }).click();
  await expect(page.locator("[data-people-bar]")).toBeVisible();
  await expect(page.locator('[data-quotes-page="true"]')).toHaveCount(0);
});

test("labels, custom controls and overlays retain Space instead of navigating the deck", async ({ page }) => {
  await openExhibit(page);
  for (const html of [
    '<label tabindex="0">Label</label>',
    '<span role="link" tabindex="0">Custom link</span>',
    '<span role="tab" tabindex="0">Tab</span>',
    '<span role="slider" tabindex="0" aria-valuenow="1">Slider</span>',
    '<span data-film="1" tabindex="0">Film</span>',
    '<div role="alertdialog"><div tabindex="0">Alert content</div></div>',
    '<div aria-modal="true"><div tabindex="0">Modal content</div></div>',
    '<div popover="manual"><div tabindex="0">Popover content</div></div>',
  ]) {
    await page.evaluate((markup) => {
      const host = document.createElement("div");
      host.id = "shortcut-test";
      host.innerHTML = markup;
      document.querySelector(".quote-exhibit-toolbar")!.append(host);
      host.querySelector<HTMLElement>("[popover]")?.showPopover();
      host.querySelector<HTMLElement>("[tabindex]")!.focus();
    }, html);
    await page.keyboard.press("Space");
    await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
    await page.locator("#shortcut-test").evaluate((element) => element.remove());
  }
});

test("the explainer carries person links without a separate name-on-name byline", async ({ page }) => {
  await openExhibit(page, `${SCORSESE}?quote=for-me-the-editing-process-of`);
  const explainer = active(page).locator(".quote-exhibit-context");
  await expect(explainer).toHaveText("From Scorsese's video tribute played before Thelma accepted the BAFTA Fellowship at the Royal Albert Hall; reported in a PA wire story.");
  const scorsese = explainer.getByRole("link", { name: "Martin Scorsese", exact: true });
  const thelma = explainer.getByRole("link", { name: "Thelma Schoonmaker", exact: true });
  await expect(scorsese).toHaveText("Scorsese");
  await expect(scorsese).toHaveAttribute("href", "/p/1032-martin-scorsese");
  await expect(thelma).toHaveText("Thelma");
  await expect(thelma).toHaveAttribute("href", "/p/3661-thelma-schoonmaker");
  await expect(active(page).locator("figcaption > :not(.quote-exhibit-context):not(.quote-exhibit-source):not(.sr-only)")).toHaveCount(0);
  await scorsese.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "Martin Scorsese", exact: true });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(scorsese).toBeFocused();

  const [popup] = await Promise.all([
    page.context().waitForEvent("page"),
    scorsese.click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await popup.waitForLoadState("domcontentloaded");
  expect(new URL(popup.url()).pathname).toBe("/p/1032-martin-scorsese");
  await expect(panel).toBeHidden();
  await expect(deck(page)).toHaveAttribute("data-active-quote", "for-me-the-editing-process-of");
  await popup.close();
});

test("the counter opens a keyboard-accessible index that jumps to a quote without adding history", async ({ page }) => {
  await openExhibit(page);
  const count = await deck(page).locator("[data-quote-slide]").count();
  const historyLength = await page.evaluate(() => history.length);
  const browse = deck(page).getByRole("button", { name: "Browse all quotes", exact: true });
  await browse.click();
  const index = page.getByRole("dialog", { name: "All quotes", exact: true });
  await expect(index).toBeVisible();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(index.locator("[data-side-panel-scroll]")).toBeFocused();
  const links = index.locator("ol a");
  await expect(links).toHaveCount(count);
  await expect(links.first()).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await page.keyboard.press("Escape");
  await expect(index).toBeHidden();
  await expect(browse).toBeFocused();
  await browse.click();
  await links.nth(1).click();
  await expect(index).toBeHidden();
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expectSnap(page, 1);
  await expect(browse).toBeFocused();
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
});

test("index links keep the period and settings when opened in another tab", async ({ page }) => {
  await openExhibit(page, `${SCORSESE}?view=clippings&from=1980&to=2000&utm_source=zine`);
  await deck(page).getByRole("button", { name: "Browse all quotes", exact: true }).click();
  const index = page.getByRole("dialog", { name: "All quotes", exact: true });
  const link = index.locator("ol a").nth(1);
  const params = new URLSearchParams((await link.getAttribute("href"))!);
  expect(Object.fromEntries(params)).toEqual({ view: "clippings", from: "1980", to: "2000", utm_source: "zine", quote: SECOND });
  const [popup] = await Promise.all([page.context().waitForEvent("page"), link.click({ modifiers: ["ControlOrMeta"] })]);
  await popup.waitForLoadState("domcontentloaded");
  expect(Object.fromEntries(new URL(popup.url()).searchParams)).toEqual(Object.fromEntries(params));
  await expect(deck(page)).toHaveAttribute("data-active-quote", FIRST);
  await expect(index).toBeVisible();
  await popup.close();
});

test("further reading stays reachable and legacy exhibit links become ordinary quote links", async ({ page }) => {
  await openExhibit(page, "/p/488-steven-spielberg+491-john-williams?view=clippings");
  await deck(page).getByRole("button", { name: "More reading", exact: true }).click();
  const index = page.getByRole("dialog", { name: "More reading", exact: true });
  await expect(index.getByRole("heading", { name: "More reading", exact: true })).toBeVisible();
  await expect(index.locator(".quote-exhibit-index-list")).toHaveCount(0);
  await expect(index.getByRole("link", { name: /Spielberg-Williams: Symphonic Cinema/ })).toHaveAttribute("target", "_blank");
  await page.keyboard.press("Escape");

  await openExhibit(page, `${SCORSESE}?view=clippings&exhibit=photograph&quote=${SECOND}&from=1980&to=2000`);
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expect(deck(page).locator("[data-quote-exhibit]")).toHaveAttribute("data-quote-exhibit", "portraits");
  expect(new URL(page.url()).searchParams.has("exhibit")).toBe(false);
  expect(new URL(page.url()).searchParams.get("from")).toBe("1980");
  await expect(page.getByRole("button", { name: /Photograph|Portraits|Reading view/ })).toHaveCount(0);
});

for (const width of [1440, 390]) {
  test(`More reading uses the shared slide-out shell and restores its opener at ${width}px`, async ({ page }) => {
    const height = 844;
    await page.setViewportSize({ width, height });
    await openExhibit(page, "/p/488-steven-spielberg+491-john-williams?view=clippings");
    const quote = await deck(page).getAttribute("data-active-quote");
    const button = deck(page).getByRole("button", { name: "More reading", exact: true });
    await button.click();
    const panel = page.getByRole("dialog", { name: "More reading", exact: true });
    await expect(panel).toBeVisible();
    await expect(panel.locator("[data-side-panel-scroll]")).toBeFocused();
    await expect(page.locator("[data-side-panel]")).toHaveCount(1);
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect.poll(async () => {
      const box = (await panel.boundingBox())!;
      return Math.round(box.y + box.height);
    }).toBe(height);
    await expect.poll(async () => {
      const box = (await panel.boundingBox())!;
      return Math.round(box.x + box.width);
    }).toBe(width);
    const box = (await panel.boundingBox())!;
    expect(Math.round(box.x + box.width)).toBe(width);
    if (width >= 768) {
      expect(box.y).toBe(0);
      expect(box.width).toBe(480);
    } else {
      expect(box.x).toBe(0);
      expect(box.y).toBeGreaterThan(0);
      expect(box.height).toBeLessThanOrEqual(height * 0.9 + 1);
    }
    await page.keyboard.press("Space");
    await expect(deck(page)).toHaveAttribute("data-active-quote", quote!);
    await panel.getByRole("button", { name: "Close more reading", exact: true }).click();
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
    await button.click();
    await expect(panel).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
  });
}

test("linked quotes keep their original order; history and resizing retain the active quote and canonical share URL", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const quoteId = "when-i-read-rushmore-i-figured";
  await openExhibit(page, `${ANDERSON}?view=clippings&quote=${quoteId}`);
  await expect(active(page).locator("blockquote")).toContainText("When I read Rushmore");
  await expect(backdrop(page).locator('[data-portrait-person="1532"]')).toHaveAttribute("data-speaking", "true");
  await expect(backdrop(page).locator('[data-portrait-person="5655"] .quote-exhibit-treated')).toHaveCSS("filter", "grayscale(1) brightness(0.72)");
  await expect(active(page).locator(".quote-exhibit-plate")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const ids = await deck(page).locator("[data-quote-slide]").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-quote-slide")));
  await active(page).getByRole("button", { name: "Share this quote by Bill Murray", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${new URL(baseURL!).origin}${ANDERSON}/q/${quoteId}`);

  const otherId = ids.find((id) => id !== quoteId)!;
  await page.evaluate((id) => {
    const params = new URLSearchParams(location.search);
    params.set("quote", id!);
    history.pushState(null, "", `${location.pathname}?${params}`);
  }, otherId);
  await expect(deck(page)).toHaveAttribute("data-active-quote", otherId!);
  await page.goBack();
  await expect(deck(page)).toHaveAttribute("data-active-quote", quoteId);
  expect(await deck(page).locator("[data-quote-slide]").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-quote-slide")))).toEqual(ids);

  await openExhibit(page);
  await scroller(page).focus();
  await page.keyboard.press("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expect(deck(page).locator("[data-quote-exhibit]")).toHaveAttribute("data-quote-exhibit", "portraits");
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expectSnap(page, 1);
  await page.setViewportSize({ width: 320, height: 568 });
  await expectSnap(page, 1);
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
});

test("a long quote needs no scroller inside its slide: its type is fitted to the plate, the focused text pane hands Space to the deck, and switching views removes and restores the exhibition cleanly", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 375, height: 667 });
  await openExhibit(page, `${ANDERSON}?view=clippings&quote=when-i-read-rushmore-i-figured`);
  const quote = active(page).locator(".quote-exhibit-plate");
  // The deck is the only scroller that scrolls: the plate is one only for a room smaller than a quote can be read in (see `the plate scrolls ...` below), and here has nothing to scroll,
  // since the quote's type is fitted to the room it leaves (`.quote-exhibit-words` in quote-exhibit.css), so nothing of it overflows the plate and the plate sits whole in its slide.
  expect(await quote.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
  const slide = (await active(page).boundingBox())!;
  const plate = (await quote.boundingBox())!;
  expect(plate.y).toBeGreaterThanOrEqual(slide.y);
  expect(plate.y + plate.height).toBeLessThanOrEqual(slide.y + slide.height);
  // This quote (and its lines) is more than a short phone has room for at full size (15px), so it is set smaller.
  expect(await active(page).locator(".quote-exhibit-words").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeLessThan(15);
  const quoteId = await deck(page).getAttribute("data-active-quote");
  // Tab from the deck still reaches the named text pane; click focus is not stolen by the outer scroller either.
  await page.keyboard.press("Tab");
  await expect(quote).toBeFocused();
  await expect(quote).toHaveAttribute("aria-label", /Quote \d+ text/);
  // With nothing in the pane to scroll, Space is the deck's: it goes to the next quote and the focus goes back to the deck's scroller.
  await page.keyboard.press("Space");
  await expect(deck(page)).not.toHaveAttribute("data-active-quote", quoteId!);
  await expect(scroller(page)).toBeFocused();
  await page.keyboard.press("Shift+Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", quoteId!);
  await quote.click({ position: { x: 3, y: 3 } });
  await expect(quote).toBeFocused();
  expect(await quote.evaluate((element) => element.scrollTop)).toBe(0);
  await expectSnap(page, await active(page).evaluate((element) => Array.from(element.parentElement!.children).indexOf(element)));
  await page.keyboard.press("Space");
  await expect(deck(page)).not.toHaveAttribute("data-active-quote", quoteId!);
  await expect(scroller(page)).toBeFocused();

  // The restored top switcher works directly from the exhibit.
  await page.setViewportSize({ width: 1440, height: 900 });
  const views = page.getByRole("navigation", { name: "Views", exact: true });
  await expect(views).toBeVisible();
  await views.getByRole("link", { name: "Table", exact: true }).click();
  await expect(deck(page)).toHaveCount(0);
  await expect(views).toBeVisible();
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
  const address = page.url();
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("Space");
  expect(page.url()).toBe(address);
  await views.getByRole("link", { name: "Quotes", exact: true }).click();
  await expect(scroller(page)).toBeFocused();
  const returnedId = await deck(page).getAttribute("data-active-quote");
  expect(returnedId).toBeTruthy();
  await page.keyboard.press("Space");
  await expect(deck(page)).not.toHaveAttribute("data-active-quote", returnedId!);
});

/**
 * The full size of a quote's type, which a quote with room is set at (the CSS's `--quote-size`, restated here so that the test checks it, not itself):
 * clamp(1.375rem, 2.1vw, 2rem) and at most 4% of the height from 48rem wide; a phone's clamp(1.125rem, 4.5vw, 1.375rem); 15px on a short phone.
 */
function fullSize(width: number, height: number) {
  if (width >= 768) return Math.min(Math.min(Math.max(22, 0.021 * width), 32), 0.04 * height);
  return height < 768 ? 15 : Math.min(Math.max(18, 0.045 * width), 22);
}

/**
 * The plate of the active quote against the room its stage leaves it: whether any of it is outside the room (clipped, by the slide, or over the portraits or
 * the toolbar), whether it needs to scroll, and whether its end is reachable when it does.
 */
async function plateFit(page: Page) {
  return active(page).locator(".quote-exhibit-plate").evaluate((plate) => {
    const stage = plate.closest(".quote-exhibit-stage")!;
    const stageStyle = getComputedStyle(stage);
    const room = stage.getBoundingClientRect();
    const plateStyle = getComputedStyle(plate);
    const rect = plate.getBoundingClientRect();
    // The plate's padding (4px, where a focus ring is drawn) is taken back by its negative margin: what it takes of the room is inside that.
    const outside = {
      top: room.top + parseFloat(stageStyle.paddingTop) - (rect.top - parseFloat(plateStyle.marginTop)),
      bottom: rect.bottom + parseFloat(plateStyle.marginBottom) - (room.bottom - parseFloat(stageStyle.paddingBottom)),
      left: room.left + parseFloat(stageStyle.paddingLeft) - (rect.left - parseFloat(plateStyle.marginLeft)),
      right: rect.right + parseFloat(plateStyle.marginRight) - (room.right - parseFloat(stageStyle.paddingRight)),
    };
    const words = plate.querySelector<HTMLElement>(".quote-exhibit-words")!;
    const scrollable = plate.scrollHeight - plate.clientHeight > 1;
    let reachable = true;
    if (scrollable) {
      plate.scrollTop = plate.scrollHeight;
      const source = plate.querySelector(".quote-exhibit-source")!.getBoundingClientRect();
      reachable = source.bottom <= plate.getBoundingClientRect().bottom + 0.5;
      plate.scrollTop = 0;
    }
    return {
      fontSize: Number.parseFloat(getComputedStyle(words).fontSize),
      outside: Math.max(outside.top, outside.bottom, outside.left, outside.right),
      wordsOverflow: words.scrollWidth - words.clientWidth,
      scrollable,
      reachable,
    };
  });
}

/**
 * The quotes that set the extremes of the fit, each with its pair: the longest quote of all (556 characters); the shortest (24); the longest context line (a
 * secondhand translation, with its original: 600+ characters, and the longest source line to go with it); and the longest word (30 characters).
 */
const FIT_EXTREMES = [
  { what: "the longest quote", path: "/p/4185-emmanuel-lubezki+11218-alfonso-cuaron", id: "chivo-sometimes-makes-these-comments-and", short: false },
  { what: "the shortest quote", path: "/p/2372-guillermo-del-toro+10828-ron-perlman", id: "ron-was-born-for-hellboy", short: true },
  { what: "the longest context", path: "/p/3098-nino-rota+4415-federico-fellini", id: "if-i-hadnt-managed-to-replace", short: false },
  { what: "the longest word", path: "/p/2710-james-cameron+10205-sigourney-weaver", id: "i-was-petrified-of-you-i", short: false },
];
const FIT_VIEWPORTS = [[390, 844], [375, 667], [320, 568], [1280, 720], [1686, 815]] as const;

for (const { what, path, id, short } of FIT_EXTREMES) {
  test(`${what} fits its plate at every size: the plate is inside its room, nothing is clipped, and a quote with room keeps its full size`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openExhibit(page, `${path}?view=clippings&quote=${id}`);
    for (const [width, height] of FIT_VIEWPORTS) {
      await page.setViewportSize({ width, height });
      await expect(deck(page)).toHaveAttribute("data-active-quote", id);
      // The deck puts the quote back in view after a resize (`ResizeObserver`); measure when it is.
      await expectSnap(page, await active(page).evaluate((element) => Array.from(element.parentElement!.children).indexOf(element)));
      const fit = await plateFit(page);
      const label = `${what} at ${width}x${height}`;
      // Nothing is outside the room, to the pixel, and no word runs out of its line.
      expect(fit.outside, label).toBeLessThanOrEqual(0.5);
      expect(fit.wordsOverflow, label).toBeLessThanOrEqual(1);
      // The plate holds all it has, with nothing to scroll, wherever there is room to set the quote at a size it can be read in. Below that (a phone as small as
      // a 320x568 one, or 375x667 with the longest context line: a room of 200 to 300px for the share button, the quote, its context and its source), the quote
      // is set at the floor, 11px, and the plate scrolls, to the end of its source, instead of clipping any of it.
      if (width < 400 && height < 700) {
        if (fit.scrollable) {
          expect(fit.fontSize, label).toBeCloseTo(11, 1);
          expect(fit.reachable, label).toBe(true);
        }
      } else {
        expect(fit.scrollable, label).toBe(false);
      }
      if (short) {
        // A quote with room is at the full size it always had (at 320x568 the room, 200px, is one in which the fit still reserves a worst-case line count for its context and source).
        if (width !== 320) expect(fit.fontSize, label).toBeCloseTo(fullSize(width, height), 1);
      } else if (id === "chivo-sometimes-makes-these-comments-and") {
        expect(fit.fontSize, label).toBeLessThan(fullSize(width, height));
      }
    }
  });
}

test("a long context at the smallest sizes scrolls its plate rather than clip it, and Space reads on through the plate before it moves the deck", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 568 });
  const { path, id } = FIT_EXTREMES[2];
  await openExhibit(page, `${path}?view=clippings&quote=${id}`);
  const plate = active(page).locator(".quote-exhibit-plate");
  const fit = await plateFit(page);
  // The context, the source and the share button take more of 200px than any size of the quote leaves it room beside, so the quote is at its floor and the plate scrolls.
  expect(fit.scrollable).toBe(true);
  expect(fit.reachable).toBe(true);
  expect(fit.fontSize).toBeCloseTo(11, 1);
  await page.keyboard.press("Tab");
  await expect(plate).toBeFocused();
  await page.keyboard.press("Space");
  await expect(deck(page)).toHaveAttribute("data-active-quote", id);
  await expect.poll(() => plate.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  // At its end, Space is the deck's again.
  await plate.evaluate((element) => element.scrollTo({ top: element.scrollHeight, behavior: "instant" }));
  await page.keyboard.press("Space");
  await expect(deck(page)).not.toHaveAttribute("data-active-quote", id);
});

test("critics treat the portraits equally, a person TMDB has no photo of keeps the photo of their cut, and one whose photo is broken is their initials", async ({ page }) => {
  await openExhibit(page, "/p/488-steven-spielberg+491-john-williams?view=clippings&quote=critic-knowing-the-family-issues-of-spielbergs");
  await expect(active(page).locator("blockquote")).toContainText("Knowing the family issues");
  await expect(backdrop(page).locator('[data-speaking="true"], [data-quiet="true"]')).toHaveCount(0);
  await expect(backdrop(page).getByRole("img", { name: "Steven Spielberg", exact: true })).toBeVisible();
  await expect(deck(page).locator("[data-quote-exhibit]")).toHaveAttribute("data-quote-exhibit", "portraits");
  await expect(deck(page).locator(".quote-exhibit-credit")).toContainText("Portraits via TMDB");
  // Both are cut out: the one with a photo from TMDB, and the one TMDB has none of (the fixture) from the photo of the cut we hold, so a photo that TMDB lost leaves no hole.
  await expect(backdrop(page).locator('[data-portrait-person="488"] .quote-exhibit-treated')).toHaveCount(1);
  await expect(backdrop(page).locator('[data-portrait-person="491"] .quote-exhibit-treated')).toHaveCount(1);
  await expect(backdrop(page).locator('[data-portrait-person="491"] [data-treated-initials]')).toHaveCount(0);

  // A photo that is there but cannot be loaded falls back to the initials too (on the person's colour), not to an empty plate.
  await page.route("https://image.tmdb.org/**", (route) => route.abort());
  await openExhibit(page);
  await expect(deck(page).locator("[data-quote-exhibit]")).toHaveAttribute("data-quote-exhibit", "portraits");
  await expect(backdrop(page).locator('[data-portrait-person="1032"] [data-treated-failed]')).toHaveCount(1);
  await expect(backdrop(page).locator('[data-portrait-person="1032"] img')).toHaveCount(0);
  await expect(backdrop(page).locator('[data-portrait-person="1032"] [data-treated-initials]')).toBeVisible();
  await expect(backdrop(page).locator('[data-portrait-person="1032"]')).toContainText("MS");
});

test("one image and credit stay stationary while quotes move, and portrait changes reuse the same images", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openExhibit(page);
  await page.evaluate(() => document.fonts.ready);
  await expect(backdrop(page)).toHaveCount(1);
  await expect(backdrop(page).locator(".quote-exhibit-treated")).toHaveCount(2);
  expect(await backdrop(page).evaluate((element) => element.closest(".quote-exhibit-scroller") === null)).toBe(true);
  const image = backdrop(page).locator(".quote-exhibit-treated").first();
  const originalImage = (await image.elementHandle())!;
  const imageBox = await image.boundingBox();
  const credit = deck(page).locator(".quote-exhibit-credit");
  const creditBox = await credit.boundingBox();
  const firstQuote = deck(page).locator(`[data-quote-slide="${FIRST}"] blockquote`);
  const quoteBox = (await firstQuote.boundingBox())!;

  // Hold the content between snap points to verify the backdrop is stationary during the movement, not just after it.
  await scroller(page).evaluate((element) => {
    element.style.scrollSnapType = "none";
    element.scrollTo({ top: element.clientHeight / 4, behavior: "instant" });
  });
  await expect.poll(() => scroller(page).evaluate((element) => element.scrollTop)).toBe(200);
  expect(await image.boundingBox()).toEqual(imageBox);
  expect(await credit.boundingBox()).toEqual(creditBox);
  expect((await firstQuote.boundingBox())!.y).toBeCloseTo(quoteBox.y - 200, 0);

  await scroller(page).evaluate((element) => {
    element.style.scrollSnapType = "";
    element.scrollTo({ top: element.clientHeight, behavior: "instant" });
  });
  await expect(deck(page)).toHaveAttribute("data-active-quote", SECOND);
  await expectSnap(page, 1);
  expect(await originalImage.evaluate((element) => element === document.querySelector(".quote-exhibit-portrait .quote-exhibit-treated"))).toBe(true);
  expect(await image.boundingBox()).toEqual(imageBox);

  const portraits = backdrop(page).locator(".quote-exhibit-portrait .quote-exhibit-treated");
  await expect(portraits).toHaveCount(2);
  const originals = await portraits.elementHandles();
  const boxes = await portraits.evaluateAll((images) => images.map((element) => element.getBoundingClientRect().toJSON()));
  await page.evaluate(() => {
    const params = new URLSearchParams(location.search);
    params.set("quote", "for-me-the-editing-process-of");
    history.replaceState(null, "", `${location.pathname}?${params}`);
  });
  await expect(backdrop(page).locator('[data-portrait-person="1032"]')).toHaveAttribute("data-speaking", "true");
  await expect(backdrop(page).locator('[data-portrait-person="3661"] .quote-exhibit-treated')).toHaveCSS("filter", "grayscale(1) brightness(0.72)");
  for (const original of originals) expect(await original.evaluate((element) => element.isConnected)).toBe(true);
  expect(await portraits.evaluateAll((images) => images.map((element) => element.getBoundingClientRect().toJSON()))).toEqual(boxes);
  await expect(backdrop(page)).toHaveCount(1);
});

test.describe("on a short phone, where a quote's text pane has a little room to scroll", () => {
  test.use({ viewport: { width: 375, height: 548 }, hasTouch: true, isMobile: true });

  test("a swipe that starts on the quote's text still moves the deck: the pane does not swallow it", async ({ page }) => {
    await openExhibit(page, "/p/488-steven-spielberg+491-john-williams?view=clippings");
    const plate = active(page).locator(".quote-exhibit-plate");
    // The case: the browser gives a touch that starts here to the pane, however little it has to scroll.
    expect(await plate.evaluate((pane) => pane.scrollHeight - pane.clientHeight)).toBeGreaterThan(1);
    const box = (await plate.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (dy: number) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let step = 1; step <= 10; step++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * step) / 10 }] });
        await page.waitForTimeout(12);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };

    await swipe(-150);
    await expect(active(page)).toHaveAttribute("aria-label", "Quote 2 of 17");
    // The deck has come to rest on it before the next finger comes down.
    await expect.poll(() => scroller(page).evaluate((deck) => deck.scrollTop)).toBe(548);
    await swipe(-150);
    await expect(active(page)).toHaveAttribute("aria-label", "Quote 3 of 17");
    await expect.poll(() => scroller(page).evaluate((deck) => deck.scrollTop)).toBe(1096);
    // A short drag is reading the pane: the deck stays.
    await swipe(-30);
    await page.waitForTimeout(400);
    await expect(active(page)).toHaveAttribute("aria-label", "Quote 3 of 17");
  });
});
