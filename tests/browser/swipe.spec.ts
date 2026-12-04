import type { Locator, Page } from "next/experimental/testmode/playwright";
import { PEOPLE_PATH, expect, test } from "./fixtures";

// The touch gestures of a phone: swiping the landing page's stage between pairings (src/components/landing/use-hero-swipe.ts) and
// pulling a details sheet down to dismiss it (src/components/side-panel/use-swipe-dismiss.ts). Both follow the finger 1:1 and then
// either snap to their action or spring back (the rules are in src/lib/swipe.ts). Real touch input, through the browser's own
// gesture handling (CDP), so what the page's scroll takes and what the swipe takes are the engine's decisions, not the test's.

test.use({ viewport: { width: 390, height: 740 }, hasTouch: true, isMobile: true });

// Activate the server-side fetch fixtures before any test navigates to a people page.
test.beforeEach(async ({ next }) => {
  void next;
});

/** One finger, driven through the browser's input pipeline. Moves are split into steps a real finger would make. */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  let at = { x: 0, y: 0 };
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[], timestamp?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points, timestamp });
  return {
    async down(x: number, y: number) {
      at = { x, y };
      await send("touchStart", [at]);
    },
    /** To a point, in `steps` moves `ms` apart. */
    async move(x: number, y: number, { steps = 8, ms = 12 } = {}) {
      const from = at;
      for (let step = 1; step <= steps; step++) {
        at = { x: from.x + ((x - from.x) * step) / steps, y: from.y + ((y - from.y) * step) / steps };
        await send("touchMove", [at]);
        await page.waitForTimeout(ms);
      }
    },
    /**
     * A whole flick from a point by (dx, dy): down, three moves and up, 10ms apart by the events' own clock, so its speed is what
     * is written here however busy the machine is.
     */
    async flick(x: number, y: number, dx: number, dy: number) {
      const began = Date.now() / 1000;
      const stamp = (step: number) => began + step * 0.01;
      await send("touchStart", [{ x, y }], stamp(0));
      for (let step = 1; step <= 3; step++) await send("touchMove", [{ x: x + (dx * step) / 3, y: y + (dy * step) / 3 }], stamp(step));
      await send("touchEnd", [], stamp(4));
    },
    /** Lifts, after resting `rest` ms (a finger that rests was not flung). */
    async up(rest = 0) {
      if (rest) await page.waitForTimeout(rest);
      await send("touchEnd", []);
    },
  };
}

const boxOf = async (locator: Locator) => (await locator.boundingBox())!;

/** Keep an exit pending to exercise close/reopen races without depending on test-runner timing. */
async function holdExit(page: Page, duration: number, id: string) {
  await page.evaluate(({ duration, id }) => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      if (typeof options === "object" && options.duration === duration && options.fill === "forwards") {
        animation.id = id;
        animation.pause();
      }
      return animation;
    };
  }, { duration, id });
}

/** Two fingers either side of a point, driven through the browser's native gesture pipeline. */
async function pinch(page: Page, x: number, y: number, from: number, to: number) {
  const cdp = await page.context().newCDPSession(page);
  const points = (gap: number) => [{ x: x - gap / 2, y, id: 0 }, { x: x + gap / 2, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(from) });
  for (let step = 1; step <= 10; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(from + ((to - from) * step) / 10) });
    await page.waitForTimeout(12);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test.describe("the landing stage", () => {
  const stage = (page: Page) => page.locator("[data-hero-stage]");
  const link = (page: Page) => page.locator("[data-stage-link]");
  /** A piece of the scene: the first poster of the cluster. */
  const piece = (page: Page) => page.locator("[data-cue-poster]").first();
  const status = (page: Page) => stage(page).locator("[role='status']");
  const shift = (page: Page) => stage(page).evaluate((element) => parseFloat(element.style.getPropertyValue("--swipe") || "0"));

  async function openLanding(page: Page) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    // The link is there once the scene's images are in and it has been revealed; then its entrance plays out.
    await expect(link(page)).toHaveAttribute("aria-label", / together$/);
    await expect.poll(() => stage(page).evaluate((element) => element.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running").length)).toBe(0);
    const box = await boxOf(stage(page));
    // On the figures, clear of the headline over the top of the stage and of the keycaps in the names' row.
    return { box, mid: { x: box.x + box.width / 2, y: box.y + box.height * 0.5 }, label: (await link(page).getAttribute("aria-label"))! };
  }

  test("the scene follows the finger, and a short swipe let go comes back without changing the pairing or opening the link", async ({ page }) => {
    const { mid, label } = await openLanding(page);
    const touch = await finger(page);
    const before = await boxOf(piece(page));
    await touch.down(mid.x, mid.y);
    await touch.move(mid.x - 40, mid.y);
    // 1:1 with the finger, less the 8px of slop it took to know it was a swipe.
    const dragged = await boxOf(piece(page));
    expect(before.x - dragged.x).toBeCloseTo(32, 0);
    expect(Math.abs(dragged.y - before.y)).toBeLessThan(2);

    await touch.up(160);
    await expect.poll(async () => Math.abs((await boxOf(piece(page))).x - before.x)).toBeLessThan(1);
    await expect(link(page)).toHaveAttribute("aria-label", label);
    await expect(status(page)).toHaveText("");
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("past the point of no return the keycap is down, and letting go shows the next pairing", async ({ page }) => {
    const { mid, label, box } = await openLanding(page);
    const touch = await finger(page);
    await touch.down(mid.x, mid.y);
    await touch.move(mid.x - box.width * 0.4, mid.y, { steps: 14 });
    await expect(page.locator('[data-keycap="next"]')).toHaveAttribute("data-pressed", "true");
    await expect(page.locator('[data-keycap="prev"]')).toHaveAttribute("data-pressed", "false");
    await touch.up(160);

    await expect(link(page)).not.toHaveAttribute("aria-label", label);
    await expect(status(page)).toHaveText(/^Showing /);
    await expect(page.locator('[data-keycap="next"]')).toHaveAttribute("data-pressed", "false");
    // The scene is back in its place, and the finger did not open the link.
    await expect.poll(() => shift(page)).toBe(0);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("a flick is enough, and a swipe to the right goes back to the pairing before", async ({ page }) => {
    const { mid, label } = await openLanding(page);
    const touch = await finger(page);
    // 45px in 30ms: short of the distance that steps by itself, fast enough to step.
    await touch.flick(mid.x, mid.y, -45, 0);
    await expect(link(page)).not.toHaveAttribute("aria-label", label);
    await expect.poll(() => shift(page)).toBe(0);

    await touch.flick(mid.x, mid.y, 45, 0);
    await expect(link(page)).toHaveAttribute("aria-label", label);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("a touch that moves up scrolls the page and changes nothing", async ({ page }) => {
    const { mid, label } = await openLanding(page);
    const touch = await finger(page);
    await touch.down(mid.x, mid.y + 60);
    await touch.move(mid.x - 10, mid.y - 120, { steps: 12 });
    await touch.up(160);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(40);
    await expect(link(page)).toHaveAttribute("aria-label", label);
    await expect(status(page)).toHaveText("");
    expect(await shift(page)).toBe(0);
  });

  test("a tap on the link still opens the pairing", async ({ page }) => {
    await openLanding(page);
    const href = await link(page).getAttribute("href");
    const box = await boxOf(link(page));
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 40);
    await expect.poll(() => new URL(page.url()).pathname).toBe(href);
  });

  test("pinching the hero preserves native page zoom instead of swiping to another pairing", async ({ page }) => {
    const { mid, label } = await openLanding(page);
    await expect(stage(page)).toHaveCSS("touch-action", "pan-y pinch-zoom");
    await pinch(page, mid.x, mid.y, 120, 240);
    await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBeGreaterThan(1);
    await expect(link(page)).toHaveAttribute("aria-label", label);
    expect(new URL(page.url()).pathname).toBe("/");
  });
});

test.describe("a details sheet", () => {
  const dialog = (page: Page) => page.getByRole("dialog", { name: "Scroll Alpha", exact: true });
  const trigger = (page: Page) => page.locator("[data-lane-head] h2").getByRole("button", { name: "Scroll Alpha", exact: true });

  async function openSheet(page: Page) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`${PEOPLE_PATH}?view=timeline`);
    // A state transition of the live page, not a sleep: the gear's sheet opens and closes.
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await page.getByRole("button", { name: "Settings", exact: true }).tap();
    await expect(settings).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await trigger(page).tap();
    await expect(dialog(page)).toBeVisible();
    // The slide-in is over: from here the sheet moves only with the finger.
    await expect.poll(() => dialog(page).evaluate((element) => element.getAnimations().length)).toBe(0);
    return boxOf(dialog(page));
  }

  test("has a grabber and follows the finger down; let go short, it settles back", async ({ page }) => {
    const rest = await openSheet(page);
    await expect(page.locator("[data-side-panel-grabber]")).toBeVisible();
    const touch = await finger(page);
    // From the content, which is at its top: the whole sheet is the handle.
    const x = rest.x + rest.width / 2;
    const y = rest.y + rest.height / 2;
    await touch.down(x, y);
    await touch.move(x, y + 60);
    expect((await boxOf(dialog(page))).y - rest.y).toBeCloseTo(60, 0);
    // The backdrop lightens as the sheet goes.
    expect(Number(await page.locator("[data-side-panel] > div").first().evaluate((element) => getComputedStyle(element).opacity))).toBeLessThan(1);

    await touch.up(160);
    await expect.poll(async () => (await boxOf(dialog(page))).y).toBe(rest.y);
    await expect(dialog(page)).toBeVisible();
    expect(await dialog(page).evaluate((element) => element.style.transform)).toBe("");
  });

  test("pulled far enough and let go, it closes from where the finger left it and hands focus back", async ({ page }) => {
    const rest = await openSheet(page);
    const touch = await finger(page);
    const x = rest.x + rest.width / 2;
    await touch.down(x, rest.y + 20);
    await touch.move(x, rest.y + 20 + 180, { steps: 14 });
    await touch.up(160);
    await expect(dialog(page)).toBeHidden();
    await expect(trigger(page)).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");
  });

  test("a flick down closes it from a short pull", async ({ page }) => {
    const rest = await openSheet(page);
    const touch = await finger(page);
    const x = rest.x + rest.width / 2;
    // 60px in 30ms: short of the distance that closes by itself.
    await touch.flick(x, rest.y + 20, 0, 60);
    await expect(dialog(page)).toBeHidden();
  });

  test("content that has scrolled takes the pull itself: the sheet stays", async ({ page }) => {
    await openSheet(page);
    const scroller = dialog(page).locator("[data-side-panel-scroll]");
    // This person's details are short: make them long enough to scroll, and scroll them.
    await scroller.evaluate((element) => {
      const more = document.createElement("div");
      more.style.height = "1200px";
      element.append(more);
      element.scrollTo({ top: 60 });
    });
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(60);
    const rest = await boxOf(dialog(page));
    const touch = await finger(page);
    const x = rest.x + rest.width / 2;
    const y = rest.y + rest.height / 2;
    await touch.down(x, y);
    await touch.move(x, y + 40);
    expect((await boxOf(dialog(page))).y).toBe(rest.y);
    expect(await scroller.evaluate((element) => element.scrollTop)).toBeLessThan(60);
    await touch.up(160);
    await expect(dialog(page)).toBeVisible();
  });

  test("a pull upwards moves nothing", async ({ page }) => {
    const rest = await openSheet(page);
    const touch = await finger(page);
    const x = rest.x + rest.width / 2;
    await touch.down(x, rest.y + 20);
    await touch.move(x, rest.y - 60);
    expect((await boxOf(dialog(page))).y).toBe(rest.y);
    await touch.up(160);
    await expect(dialog(page)).toBeVisible();
  });
});

test.describe("a film's sheet", () => {
  const filmDialog = (page: Page, id: number) => page.getByRole("dialog", { name: `Scroll Film ${id}`, exact: true });
  // The films the pair made together, in release order: 100 to 107 (2000 and 2001), then 200 (2020).
  const filmButton = (page: Page, id: number) => page.getByRole("button", { name: new RegExp(`^Scroll Film ${id}, \\d{4}\\.`) }).first();

  async function openFilm(page: Page, id: number) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // The film's details, which the fixtures do not serve: a title to tell one film from the next is all the sheet needs here.
    await page.route("**/api/movie/*", (route) => {
      const film = Number(new URL(route.request().url()).pathname.split("/").pop());
      return route.fulfill({
        json: { id: film, title: `Scroll Film ${film}`, year: 2000, releaseDate: "2000-01-01", posterPath: null, backdropPath: null, runtime: 100, tagline: null, overview: "A film.", genres: [], cast: [], crew: [] },
      });
    });
    await page.goto(`${PEOPLE_PATH}?view=timeline`);
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await page.getByRole("button", { name: "Settings", exact: true }).tap();
    await expect(settings).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    // The single-row deck can bury this poster under a neighbour. Its keyboard control still opens that exact film.
    await filmButton(page, id).press("Enter");
    await expect(filmDialog(page, id)).toBeVisible();
    await expect.poll(() => filmDialog(page, id).evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
    return boxOf(filmDialog(page, id));
  }

  test("swiped left it shows the next film they made together, and right the one before, in the same sheet", async ({ page }) => {
    const rest = await openFilm(page, 101);
    const touch = await finger(page);
    const x = rest.x + rest.width / 2;
    const y = rest.y + rest.height / 2;
    const content = filmDialog(page, 101).locator("[data-side-panel-scroll]");
    const before = await boxOf(content);

    // The content follows the finger (less the 4px it took to know it was a swipe); the sheet itself stays.
    await touch.down(x, y);
    await touch.move(x - 60, y);
    expect(before.x - (await boxOf(content)).x).toBeCloseTo(56, 0);
    expect((await boxOf(filmDialog(page, 101))).x).toBe(rest.x);
    await touch.move(x - 180, y, { steps: 10 });
    await touch.up(160);
    await expect(filmDialog(page, 102)).toBeVisible();
    await expect(filmDialog(page, 101)).toHaveCount(0);

    await touch.flick(x, y, 60, 0);
    await expect(filmDialog(page, 101)).toBeVisible();
    // Closing it hands focus back to the film that opened it, whichever film it shows by then.
    await touch.flick(x, y, 60, 0);
    await expect(filmDialog(page, 100)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(filmButton(page, 101)).toBeFocused();
  });

  test("a short swipe springs back, and at the first film there is nothing before it: the content only gives a little", async ({ page }) => {
    const rest = await openFilm(page, 100);
    const touch = await finger(page);
    const x = rest.x + rest.width / 2;
    const y = rest.y + rest.height / 2;
    const dialog = filmDialog(page, 100);
    const content = dialog.locator("[data-side-panel-scroll]");
    const before = await boxOf(content);
    await expect(dialog.getByRole("button", { name: "Previous film", exact: true })).toHaveAttribute("aria-disabled", "true");

    await touch.down(x, y);
    await touch.move(x + 204, y, { steps: 12 });
    expect((await boxOf(content)).x - before.x).toBeCloseTo(50, 0);
    await touch.up(160);
    await expect.poll(async () => (await boxOf(content)).x).toBe(before.x);
    await expect(dialog).toBeVisible();

    await touch.down(x, y);
    await touch.move(x - 40, y);
    await touch.up(160);
    await expect.poll(async () => (await boxOf(content)).x).toBe(before.x);
    await expect(dialog).toBeVisible();
  });

  test("the header's arrows step too, and a pull down still closes the sheet", async ({ page }) => {
    const rest = await openFilm(page, 100);
    await filmDialog(page, 100).getByRole("button", { name: "Next film", exact: true }).tap();
    await expect(filmDialog(page, 101)).toBeVisible();
    await filmDialog(page, 101).getByRole("button", { name: "Previous film", exact: true }).tap();
    await expect(filmDialog(page, 100)).toBeVisible();
    const touch = await finger(page);
    const now = await boxOf(filmDialog(page, 100));
    await touch.flick(rest.x + rest.width / 2, now.y + 20, 0, 60);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("film stepping announces the new title politely without moving focus or changing the visible layout", async ({ page }) => {
    await openFilm(page, 101);
    const details = page.getByRole("dialog");
    const announcement = details.locator("[data-film-announcement]");
    await expect(announcement).toHaveAttribute("aria-live", "polite", { timeout: 3000 });
    await expect(announcement).toHaveAttribute("aria-atomic", "true");
    await details.getByRole("button", { name: "Next film", exact: true }).press("Enter");
    await expect(announcement).toHaveText("Scroll Film 102");
    await expect(details.getByRole("button", { name: "Next film", exact: true })).toBeFocused();
    await details.getByRole("button", { name: "Previous film", exact: true }).press("Enter");
    await expect(announcement).toHaveText("Scroll Film 101");
    await expect(details.getByRole("button", { name: "Previous film", exact: true })).toBeFocused();
    const box = (await announcement.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
  });

  test("closing a sheet cancels a pending film swipe instead of reopening the next film", async ({ page }) => {
    const rest = await openFilm(page, 101);
    // Hold the 130ms exit at release so closing wins deterministically, even on a busy browser.
    await holdExit(page, 130, "pending-film-swipe");
    const touch = await finger(page);
    await touch.flick(rest.x + rest.width / 2, rest.y + rest.height / 2, -60, 0);
    await expect.poll(() => page.evaluate(() => document.getAnimations().some((animation) => animation.id === "pending-film-swipe"))).toBe(true);
    const exit = await page.evaluateHandle(() => document.getAnimations().find((animation) => animation.id === "pending-film-swipe"));
    await page.keyboard.press("Escape");
    // If closing did not cancel it, let the old exit complete now. It must not open the next film after close.
    await exit.evaluate((animation) => { if (animation?.playState === "paused") animation.finish(); });
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 3000 });
    await expect(filmButton(page, 101)).toBeFocused();
  });
});

test.describe("the Timeline's track", () => {
  const zoomLabel = (page: Page) => page.getByRole("group", { name: "Zoom", exact: true }).locator("[aria-live]");

  /** The film whose card is nearest `x` on screen, and how far its middle is from it. */
  const nearestFilm = (page: Page, x: number, id?: string) =>
    page.evaluate(
      ([at, wanted]) => {
        const track = [...document.querySelectorAll<HTMLElement>('[aria-label^="Film timeline. Scroll sideways"]')].find((element) => element.getClientRects().length > 0)!;
        const cards = [...track.querySelectorAll<HTMLElement>("[data-film]")].map((card) => {
          const box = card.getBoundingClientRect();
          return { id: card.dataset.film!, dx: box.left + box.width / 2 - (at as number) };
        });
        const pool = wanted ? cards.filter((card) => card.id === wanted) : cards;
        return pool.sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx))[0];
      },
      [x, id ?? null] as const,
    );

  test("two fingers spread zoom it in a step at a time about the point between them, and pinched zoom it back out", async ({ page }) => {
    await page.goto(`${PEOPLE_PATH}?view=timeline`);
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await page.getByRole("button", { name: "Settings", exact: true }).tap();
    await expect(settings).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect(zoomLabel(page)).toHaveText(/100%/);

    const x = 150;
    const y = 400;
    const before = await nearestFilm(page, x);
    // 1.5 times apart: past 133% (the next step) and not yet 60% of the way on to 178%.
    await pinch(page, x, y, 120, 180);
    await expect(zoomLabel(page)).toHaveText(/133%/);
    // The year under the fingers stayed under them: the film that was nearest is 4/3 as far from the point, no more.
    const after = await nearestFilm(page, x, before.id);
    expect(Math.abs(after.dx - before.dx * (96 / 72))).toBeLessThan(3);
    // The page itself did not zoom.
    expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);

    await pinch(page, x, y, 240, 120);
    await expect(zoomLabel(page)).toHaveText(/78%/);
  });
});

test.describe("the gear's settings on a phone", () => {
  const settings = (page: Page) => page.getByRole("dialog", { name: "Settings", exact: true });
  const gear = (page: Page) => page.getByRole("button", { name: "Settings", exact: true });

  async function openSettings(page: Page) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`${PEOPLE_PATH}?view=timeline`);
    // Live: the sheet opens, closes on Escape, and opens again.
    await gear(page).tap();
    await expect(settings(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings(page)).toBeHidden();
    await gear(page).tap();
    await expect(settings(page)).toBeVisible();
    await expect.poll(() => settings(page).evaluate((element) => element.getAnimations().length)).toBe(0);
    return boxOf(settings(page));
  }

  test("are a sheet across the bottom of the screen, with a grabber, that a finger pulls down and lets settle back", async ({ page }) => {
    const rest = await openSettings(page);
    expect(rest.x).toBe(0);
    expect(rest.width).toBe(390);
    expect(rest.y + rest.height).toBe(740);
    await expect(page.locator("[data-settings-grabber]")).toBeVisible();

    const touch = await finger(page);
    await touch.down(195, rest.y + 12);
    await touch.move(195, rest.y + 12 + 50);
    expect((await boxOf(settings(page))).y - rest.y).toBeCloseTo(50, 0);
    await touch.up(160);
    await expect.poll(async () => (await boxOf(settings(page))).y).toBe(rest.y);
    await expect(settings(page)).toBeVisible();
  });

  test("pulled far enough, or flicked, they close and the gear has focus again; a tap on the page behind closes them without pressing what is there", async ({ page }) => {
    const rest = await openSettings(page);
    const touch = await finger(page);
    await touch.down(195, rest.y + 12);
    await touch.move(195, rest.y + 12 + 180, { steps: 14 });
    await touch.up(160);
    await expect(settings(page)).toBeHidden();
    await expect(gear(page)).toBeFocused();

    await gear(page).tap();
    await expect(settings(page)).toBeVisible();
    await expect.poll(() => settings(page).evaluate((element) => element.getAnimations().length)).toBe(0);
    await touch.flick(195, rest.y + 12, 0, 60);
    await expect(settings(page)).toBeHidden();

    await gear(page).tap();
    await expect(settings(page)).toBeVisible();
    // Over the hero's portraits, which open a person's details when pressed.
    await page.touchscreen.tap(60, 120);
    await expect(settings(page)).toBeHidden();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("are modal: the page behind is inert and Tab stays in the sheet, and closing them gives focus back to the gear", async ({ page }) => {
    await openSettings(page);
    await expect(settings(page)).toHaveAttribute("aria-modal", "true");
    // Everything on the body but the sheet's own box is out of reach, and the page does not scroll behind it.
    expect(await page.evaluate(() => [...document.body.children].filter((child) => !child.matches("[data-settings-root], script, style, link, template, noscript") && !child.tagName.includes("-")).every((child) => child.hasAttribute("inert")))).toBe(true);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let step = 0; step < 14; step++) {
        await page.keyboard.press(key);
        expect(await settings(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
      }
    }
    await page.keyboard.press("Escape");
    await expect(settings(page)).toBeHidden();
    await expect(gear(page)).toBeFocused();
    await expect(page.locator("[inert]:not([data-people-bar] [inert])")).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  });

  test("reopening settings during a pulled exit starts a fresh sheet without the old drag offset", async ({ page }) => {
    const rest = await openSettings(page);
    await holdExit(page, 200, "pending-settings-exit");
    const touch = await finger(page);
    await touch.flick(195, rest.y + 12, 0, 60);
    await expect(settings(page)).toHaveAttribute("inert", "");
    await gear(page).tap();
    await expect(settings(page)).toBeVisible();
    await expect.poll(() => settings(page).evaluate((element) => element.getAnimations().length)).toBe(0);
    const reopened = await boxOf(settings(page));
    expect(reopened.y).toBe(rest.y);
    expect(reopened.y + reopened.height).toBe(740);
    expect(await settings(page).evaluate((element) => element.style.transform)).toBe("");
    expect(await page.locator("[data-settings-backdrop]").evaluate((element) => element.style.opacity)).toBe("");
    await page.keyboard.press("Escape");
    await expect(gear(page)).toBeFocused();
  });

  test("a real short-phone Settings sheet scrolls its own content before a pull can dismiss it", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await openSettings(page);
    await expect.poll(() => settings(page).evaluate((element) => element.scrollHeight - element.clientHeight), { timeout: 3000 }).toBeGreaterThan(0);
    // No injected overflow styles: the production sheet must really be its own scroller.
    await settings(page).evaluate((element) => {
      element.scrollTop = 30;
    });
    expect(await settings(page).evaluate((element) => element.scrollTop)).toBe(30);
    const rest = await boxOf(settings(page));
    const touch = await finger(page);
    await touch.down(160, rest.y + 100);
    await touch.move(160, rest.y + 140);
    expect((await boxOf(settings(page))).y).toBe(rest.y);
    expect(await settings(page).evaluate((element) => element.scrollTop)).toBeLessThan(30);
    await touch.up(160);
    await expect(settings(page)).toBeVisible();
  });

  test("a checkbox in them still works, and the sheet stays open", async ({ page }) => {
    await openSettings(page);
    const minor = settings(page).getByRole("checkbox", { name: /shorts/i });
    await minor.tap();
    await expect(minor).toBeChecked();
    await expect(settings(page)).toBeVisible();
  });
});

test.describe("the gear's settings on a wider screen", () => {
  test.use({ viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false });

  test("are still the pop-up that hangs from the gear", async ({ page }) => {
    await page.goto(`${PEOPLE_PATH}?view=timeline`);
    const gear = page.getByRole("button", { name: "Settings", exact: true });
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await gear.click();
    await expect(settings).toBeVisible();
    const box = await boxOf(settings);
    const anchor = await boxOf(gear);
    expect(box.width).toBe(320);
    expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
    await expect(page.locator("[data-settings-backdrop], [data-settings-grabber]")).toHaveCount(0);
  });
});
