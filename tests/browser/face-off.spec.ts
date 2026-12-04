import type { Page } from "@playwright/test";
import { FACE_OFF, FOUR_PEOPLE, NO_INTERSECTION, PITT_AND_FINCHER, expect, test } from "./face-off";
import { PIXEL, bar, heroBody, timeline, viewLink } from "./fixtures";
import { DECK_LANE_HEIGHT, DECK_LANE_MAX_HEIGHT, DECK_LANE_PADDING } from "../../src/lib/timeline-layout";

/** A deck lane's minimum height (`DECK_LANE_HEIGHT`); extra room is shared equally by the lanes. */
const LANE = DECK_LANE_HEIGHT;

/** Posters: a flat colour per film (so a screenshot shows which poster is over which), or the 1x1 pixel. */
async function posters(page: Page) {
  await page.route("https://image.tmdb.org/**", (route) => {
    if (!process.env.FACE_OFF_SHOTS) return route.fulfill({ contentType: "image/png", body: PIXEL });
    const id = Number(/face-off-(\d+)/.exec(route.request().url())?.[1] ?? 0);
    const hue = (id * 47) % 360;
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="185" height="278"><rect width="185" height="278" fill="hsl(${hue} 45% 38%)"/><rect y="200" width="185" height="78" fill="hsl(${hue} 45% 22%)"/><circle cx="92" cy="100" r="46" fill="hsl(${(hue + 40) % 360} 55% 60%)"/></svg>`,
    });
  });
}

const shot = async (page: Page, name: string) => {
  if (process.env.FACE_OFF_SHOTS) await page.screenshot({ path: `${process.env.FACE_OFF_SHOTS}/${name}.png` });
};

const laneNames = (page: Page) => timeline(page).locator("section h2").allTextContents();
const laneHeights = (page: Page) => timeline(page).locator("section").evaluateAll((lanes) => lanes.map((lane) => lane.getBoundingClientRect().height));

async function filmDetails(page: Page) {
  await page.route("**/api/movie/*", (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/").pop());
    return route.fulfill({ json: { id, title: `Fixture Film ${id}`, year: 2000, releaseDate: "2000-01-01", posterPath: null, backdropPath: null, runtime: 100, tagline: null, overview: "A film.", genres: [], cast: [], crew: [] } });
  });
}

async function expectFittedLanes(page: Page, count: number) {
  await expect.poll(async () => {
    const axis = (await timeline(page).locator("[data-axis]").boundingBox())!;
    const minimap = (await page.locator("[data-minimap-bar]").boundingBox())!;
    return Math.abs(axis.y + axis.height - minimap.y);
  }).toBeLessThanOrEqual(1);
  const heights = await laneHeights(page);
  expect(heights).toHaveLength(count);
  for (const height of heights) {
    expect(height).toBeGreaterThanOrEqual(LANE);
    expect(height).toBeCloseTo(heights[0], 1);
  }
}

test.describe("face-off", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  // Asking for `next` is what puts the fixture's TMDB answers in front of the server.
  test.beforeEach(async ({ next, page }) => {
    void next;
    await posters(page);
  });

  test("three people: the one who worked with both of the others has the middle lane", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    // The address names Pitt first; the films put him between the two directors.
    expect(await laneNames(page)).toEqual(["Quentin Tarantino", "Brad Pitt", "David Fincher"]);
    await expectFittedLanes(page, 3);

    // Every lane lists each collaboration, including the two directors' one film with each other.
    const summaries = timeline(page).locator("[data-lane-summary]");
    await expect(summaries.nth(0).locator("li")).toHaveText(["4 films with Pitt", "1 film with Fincher"]);
    await expect(summaries.nth(1).locator("li")).toHaveText(["4 films with Tarantino", "4 films with Fincher"]);
    await expect(summaries.nth(2).locator("li")).toHaveText(["1 film with Tarantino", "4 films with Pitt"]);
    await expect(summaries).not.toContainText(["1993", "1995", "2026"]);

    // Three films with each director alone, and one all three made; the hub's line carries the years of both collaborations.
    await expect(timeline(page).locator("[data-connector]")).toHaveCount(7);
    await expect(timeline(page).locator('[data-connection="all"]')).toHaveCount(1);
    await expect(timeline(page).locator("[data-era]")).toHaveCount(2);
    await shot(page, "face-off");
  });

  test("a film in a pile rises over the deck, in every lane that has it, while it is pointed at", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    // Hydrated: the gear opens (as `openPeople` waits, in `fixtures.ts`).
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    const fightClub = timeline(page).locator('button[data-film="550"]:not([aria-hidden])');
    await expect(fightClub).toHaveCount(2);
    await fightClub.first().scrollIntoViewIfNeeded();
    await expect(timeline(page).locator("[data-deck-lift]")).toHaveCount(0);
    await fightClub.first().hover();
    // Pitt's lane and Fincher's.
    await expect(timeline(page).locator('[data-deck-lift="550"]')).toHaveCount(2);
    await shot(page, "face-off-hover");
  });

  test("a pair: two equal lanes keep full labels and the axis pinned above the minimap", async ({ page }) => {
    await page.goto(`${PITT_AND_FINCHER}?view=timeline`);
    expect(await laneNames(page)).toEqual(["Brad Pitt", "David Fincher"]);
    await expectFittedLanes(page, 2);
    await expect(timeline(page).locator("[data-era]")).toHaveCount(0);
    await shot(page, "pair-lanes");
  });

  for (const [label, path, count] of [["pitt-fincher", PITT_AND_FINCHER, 2], ["pitt-tarantino-fincher", FACE_OFF, 3]] as const) {
    for (const width of [1440, 390]) {
      test(`${label}: one poster row, generous equal padding and left-aligned labels at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${path}?view=timeline`);
        const sections = timeline(page).locator("section");
        await expect(sections).toHaveCount(count);
        await expect(timeline(page).locator('li > button[data-deck-row="0"]').first()).toBeAttached();
        await expect(timeline(page).locator('button[data-deck-row]:not([data-deck-row="0"])')).toHaveCount(0);

        for (const [index, section] of (await sections.all()).entries()) {
          const head = section.locator("[data-lane-head]");
          const padding = await head.locator("[data-lane-head-pin]").evaluate((element) => {
            const style = getComputedStyle(element);
            return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft];
          });
          expect(padding).toEqual(["24px", "24px", "24px", "24px"]);
          const headBox = (await head.boundingBox())!;
          const portrait = (await head.locator("[data-lane-portrait]").boundingBox())!;
          const name = head.locator("h2 button");
          const textInset = width >= 640 && count >= 3 ? 24 + 60 + 16 : 24;
          expect(portrait.x - headBox.x).toBe(24);
          expect((await name.boundingBox())!.x - headBox.x).toBe(textInset);
          await expect(name).toHaveCSS("text-align", "left");
          const years = head.locator("p");
          await expect(years).toBeVisible();
          await expect(years).toHaveText(/^\d{4}(–\d{4})?$/);
          expect((await years.boundingBox())!.x - headBox.x).toBe(textInset);
          await expect.poll(async () => {
            const lane = (await section.boundingBox())!;
            const dot = (await timeline(page).locator("[data-lane-dots]").nth(index).locator("circle").first().boundingBox())!;
            return Math.abs(lane.y + lane.height - (dot.y + dot.height / 2) - DECK_LANE_PADDING);
          }).toBeLessThanOrEqual(1);

          const tops = await section.locator('li > button[data-deck-row="0"]').evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().top));
          expect(new Set(tops).size).toBe(1);
        }
        await shot(page, `single-row-${label}-${width}`);
      });
    }
  }

  test("hovering a quiet poster lifts it above the single poster row", async ({ page }) => {
    await page.goto(`${PITT_AND_FINCHER}?view=timeline`);
    const card = timeline(page).locator('li > button[data-quiet]').first();
    await card.scrollIntoViewIfNeeded();
    const id = await card.getAttribute("data-film");
    const poster = (await card.boundingBox())!;
    await card.hover();
    const lift = timeline(page).locator(`[data-deck-lift="${id}"]`);
    await expect(lift).toHaveCount(1);
    const lifted = (await lift.boundingBox())!;
    expect(Math.abs(lifted.y - (poster.y - 11.76))).toBeLessThan(1);
    await shot(page, "single-row-hover");
  });

  for (const viewport of [{ width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1280, height: 700 }]) {
    test(`all three profiles fit at ${viewport.width}×${viewport.height}, with full labels, bounded gaps and no vertical scrolling`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`${FACE_OFF}?view=timeline`);
      await expectFittedLanes(page, 3);
      await expect.poll(() => timeline(page).evaluate((scroller) => scroller.scrollHeight - scroller.clientHeight)).toBeLessThanOrEqual(1);
      const header = (await bar(page).boundingBox())!;
      const axis = (await timeline(page).locator("[data-axis]").boundingBox())!;
      for (const section of await timeline(page).locator("section").all()) {
        const lane = (await section.boundingBox())!;
        expect(lane.height).toBeLessThanOrEqual(DECK_LANE_MAX_HEIGHT);
        expect(lane.y).toBeGreaterThanOrEqual(header.y + header.height);
        expect(lane.y + lane.height).toBeLessThanOrEqual(axis.y + 1);
        const label = (await section.locator("[data-lane-label]").boundingBox())!;
        expect(label.y + label.height + DECK_LANE_PADDING).toBeLessThanOrEqual(lane.y + lane.height);
        await expect(section.locator("[data-lane-head]")).toHaveCSS("overflow-y", "visible");
        expect(await section.locator("[data-lane-head-pin]").evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
        const portrait = (await section.locator("[data-lane-portrait]").boundingBox())!;
        const name = (await section.locator("h2").boundingBox())!;
        expect(name.y).toBe(portrait.y);
        expect(name.x - (portrait.x + portrait.width)).toBe(16);
      }
      await shot(page, `single-row-trio-desktop-fit-${viewport.width}x${viewport.height}`);
    });
  }

  test("the stacked lane portrait opens the person's details and gets focus back when they close", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    const portrait = timeline(page).getByRole("button", { name: "Details for Quentin Tarantino", exact: true });
    await portrait.click();
    const details = page.getByRole("dialog", { name: "Quentin Tarantino", exact: true });
    await expect(details).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(portrait).toBeFocused();
  });

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 1440, height: 600 }]) {
    test(`compact lanes start below the header, without connection pills, at ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`${FACE_OFF}?view=timeline`);
      await expect(bar(page)).toHaveAttribute("data-hero", "collapsed");
      await expect(bar(page).getByRole("button", { name: /^People on this page/ })).toBeVisible();
      await expect(heroBody(page)).toHaveCount(0);
      await expect(page.locator("[data-hero-band]")).toHaveCount(0);

      await expect(page.locator("#connection-legend")).toHaveCount(0);
      await expect.poll(async () => {
        const header = (await bar(page).boundingBox())!;
        const first = (await timeline(page).locator("section").first().boundingBox())!;
        return first.y - (header.y + header.height);
      }).toBeGreaterThanOrEqual(0);
      const header = (await bar(page).boundingBox())!;
      const first = (await timeline(page).locator("section").first().boundingBox())!;
      expect(first.y - (header.y + header.height)).toBeLessThanOrEqual(16);
      await expectFittedLanes(page, 3);
      for (const lane of await timeline(page).locator("section").all()) {
        const section = (await lane.boundingBox())!;
        const avatar = (await lane.locator("[data-lane-portrait]").boundingBox())!;
        expect(avatar.y - section.y).toBe(DECK_LANE_PADDING);
        expect(avatar.width).toBe(60);
        expect(avatar.height).toBe(90);
        const label = (await lane.locator("[data-lane-head] h2").boundingBox())!;
        if (viewport.width >= 640) expect(label.y).toBe(avatar.y);
        else expect(avatar.y + avatar.height).toBeLessThan(label.y);
        expect((await lane.locator("[data-lane-head]").boundingBox())!.width).toBe(viewport.width >= 640 ? 256 : 144);
        await expect(lane.locator("[data-lane-portrait] [data-treated-portrait]")).toHaveCount(1);
        // The portrait never shrinks; short screens scroll instead of letting labels overlap.
        const summary = lane.locator("[data-lane-summary]");
        const summaryBox = (await summary.boundingBox())!;
        expect(summaryBox.y + summaryBox.height).toBeLessThanOrEqual(section.y + section.height);
        const id = await lane.locator("[data-lane-portrait]").getAttribute("data-lane-portrait");
        const slot = id === "287" ? 1 : id === "138" ? 2 : 3;
        await expect(lane.locator("[data-treated-frame]")).toHaveAttribute("style", new RegExp(`var\\(--person-${slot}\\)`));
      }
      await expect(page.getByRole("group", { name: "Jump to a person's lane", exact: true })).toHaveCount(0);
      await shot(page, `face-off-compact-${viewport.width}x${viewport.height}`);
    });
  }

  test("resizing shares the available height without scaling posters or leaving a gap above the minimap", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    for (const viewport of [{ width: 1440, height: 1100 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await expectFittedLanes(page, 3);
      const poster = (await timeline(page).locator('li > button[data-film="319"]').first().boundingBox())!;
      expect(poster.width).toBe(64);
      expect(poster.height).toBe(96);
    }
  });

  test("white nodes paint above same-day coloured nodes, and their mouse targets follow the same priority", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    const nodes = timeline(page).locator("[data-lane-dots]");
    await expect(nodes).toHaveCount(3);
    for (const lane of await nodes.all()) {
      await expect(lane.locator("circle").last()).toHaveAttribute("data-film-dot", "900001");
      await expect(lane.locator("circle").last()).toHaveCSS("fill", "rgb(255, 255, 255)");
    }
    const node = timeline(page).locator('button[data-film="900001"][aria-hidden="true"]').first();
    await node.scrollIntoViewIfNeeded();
    await node.hover();
    await expect(timeline(page).locator('[data-deck-lift="900001"]')).toHaveCount(3);
    await shot(page, "face-off-white-nodes");
  });

  test("Timeline stays compact after a reload and a round-trip through Table", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await viewLink(page, "table").click();
    await expect(bar(page)).toHaveAttribute("data-hero", "collapsed");
    await expect(heroBody(page)).toHaveCount(0);
    await viewLink(page, "timeline").click();
    await expect(bar(page)).toHaveAttribute("data-hero", "collapsed");
    await expect(heroBody(page)).toHaveCount(0);
    await page.reload();
    await expect(bar(page)).toHaveAttribute("data-hero", "collapsed");
    await expect(heroBody(page)).toHaveCount(0);
  });

  for (const width of [1440, 390]) {
    test(`Table switches between the intersection and each pair without resetting its sort at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route("**/api/film-metrics?*", async (route) => {
        const ids = new URL(route.request().url()).searchParams.get("ids")!.split(",").map(Number);
        await route.fulfill({ json: { results: Object.fromEntries(ids.map((id) => [id, {
          voteAverage: id === 550 ? 9.1 : 7.2,
          voteCount: 1000,
          revenue: id === 16869 ? 500_000_000 : 50_000_000,
          budget: 10_000_000,
          releaseDate: "2000-01-01",
          awards: null,
        }])) } });
      });
      await page.goto(`${FACE_OFF}?view=table`);
      const filters = page.getByRole("group", { name: "Filter collaborations", exact: true });
      await expect(filters).toBeVisible();
      await expect(filters.getByRole("button")).toHaveCount(3);
      const all = filters.getByRole("button", { name: "All 3 1 film", exact: true });
      const tarantino = filters.getByRole("button", { name: "Pitt & Tarantino 4 films", exact: true });
      const fincher = filters.getByRole("button", { name: "Pitt & Fincher 4 films", exact: true });
      await expect(all).toHaveAttribute("aria-pressed", "true");
      const rows = page.locator("[data-film-row]").filter({ visible: true });
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toHaveAttribute("data-film-row", "900001");
      await expect(bar(page)).toHaveAttribute("data-hero", "collapsed");
      await expect(heroBody(page)).toHaveCount(0);
      await fincher.click();
      await expect(rows).toHaveCount(4);
      const fincherFilm = page.locator('[data-film-row="550"]').filter({ visible: true });
      const tarantinoFilm = page.locator('[data-film-row="16869"]').filter({ visible: true });
      await expect(fincherFilm).toContainText("Brad Pitt");
      await expect(fincherFilm).toContainText("David Fincher");
      await expect(fincherFilm).not.toContainText("Tarantino");
      await expect(fincherFilm).toContainText("9.1");
      await expect(page.locator('[data-film-row="900001"]').filter({ visible: true })).toHaveCount(1);
      await expect(page.locator('[data-film-row="900010"]').filter({ visible: true })).toHaveCount(0);

      await tarantino.click();
      await expect(rows).toHaveCount(4);
      await expect(tarantinoFilm).toContainText("Brad Pitt");
      await expect(tarantinoFilm).toContainText("Quentin Tarantino");
      await expect(tarantinoFilm).not.toContainText("Fincher");
      await expect(tarantinoFilm).toContainText("$500M");
      if (width >= 640) await page.getByRole("button", { name: "Box office", exact: true }).click();
      else await page.getByRole("combobox", { name: "Sort by", exact: true }).selectOption("box-office");
      await expect(rows.first()).toHaveAttribute("data-film-row", "16869");
      if (width >= 640) await page.getByRole("button", { name: "Rating", exact: true }).click();
      else await page.getByRole("combobox", { name: "Sort by", exact: true }).selectOption("rating");
      await fincher.click();
      await expect(rows.first()).toHaveAttribute("data-film-row", "550");
      await tarantino.click();
      await expect(tarantino).toHaveAttribute("aria-pressed", "true");
      await expect(rows).toHaveCount(4);
      await expect(page.locator('[data-film-row="550"]').filter({ visible: true })).toHaveCount(0);
      await expect(page.locator('[data-film-row="900001"]').filter({ visible: true })).toHaveCount(1);
      await fincher.click();
      await expect(fincher).toHaveAttribute("aria-pressed", "true");
      await expect(rows).toHaveCount(4);
      // Changing the collaboration preserves the rating sort.
      await expect(rows.first()).toHaveAttribute("data-film-row", "550");
      await expect(page.locator('[data-film-row="16869"]').filter({ visible: true })).toHaveCount(0);
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByRole("button", { name: "Export List as CSV", exact: true }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe("brad-pitt-david-fincher-shared-films.csv");
      const csv = await (await import("node:fs/promises")).readFile((await download.path())!, "utf8");
      expect(csv.trim().split("\r\n")).toHaveLength(5);
      expect(csv.split("\r\n")[1]).toContain("Fight Club");
      expect(csv).not.toContain("Inglourious Basterds");
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/group=287%2B7467/);
      await page.reload();
      await expect(fincher).toHaveAttribute("aria-pressed", "true");
      await expect(rows.first()).toHaveAttribute("data-film-row", "550");
      await all.click();
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toHaveAttribute("data-film-row", "900001");
      await shot(page, `face-off-table-${width}`);
    });
  }

  test("lane names open details and restore focus, just like their portraits", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    const name = timeline(page).locator("h2").getByRole("button", { name: "Quentin Tarantino", exact: true });
    await name.click();
    const details = page.getByRole("dialog", { name: "Quentin Tarantino", exact: true });
    await expect(details).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(name).toBeFocused();
    await expect(page).toHaveURL(`${FACE_OFF}?view=timeline`);
  });

  test("film navigation stays within the Table's selected pair, even when a Timeline profile is hidden", async ({ page }) => {
    await filmDetails(page);
    await page.goto(`${FACE_OFF}?view=timeline&group=287%2B7467`);
    await bar(page).getByRole("button", { name: /^People on this page/ }).click();
    for (const name of ["Brad Pitt", "David Fincher"]) {
      await page.getByRole("button", { name: `Show ${name}'s films on the timeline`, exact: true }).click();
    }
    await page.keyboard.press("Escape");
    await viewLink(page, "table").click();
    await expect(page.getByRole("group", { name: "Filter collaborations", exact: true }).getByRole("button", { name: "Pitt & Fincher 4 films", exact: true })).toHaveAttribute("aria-pressed", "true");
    const opener = page.getByRole("button", { name: "View details for Se7en (1995)", exact: true });
    await opener.click();
    const details = page.getByRole("dialog");
    await expect(details).toHaveAccessibleName("Fixture Film 807");
    await expect(details.getByRole("button", { name: "Previous film", exact: true })).toHaveAttribute("aria-disabled", "true");
    await details.getByRole("button", { name: "Next film", exact: true }).click();
    await expect(details).toHaveAccessibleName("Fixture Film 550");
    await details.getByRole("button", { name: "Next film", exact: true }).click();
    await expect(details).toHaveAccessibleName("Fixture Film 4922");
    await details.getByRole("button", { name: "Next film", exact: true }).click();
    await expect(details).toHaveAccessibleName("Fixture Film 900001");
    await expect(details.getByRole("button", { name: "Next film", exact: true })).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  });

  for (const [sort, order] of [
    ["year", [900001, 4922, 550, 807]],
    ["rating", [550, 807, 900001, 4922]],
    ["box-office", [807, 4922, 550, 900001]],
  ] as const) {
    test(`Table film navigation follows its ${sort} sort instead of release order`, async ({ page }) => {
      await filmDetails(page);
      const ratings = new Map([[550, 9.9], [807, 9.1], [900001, 8.5], [4922, 7]]);
      const revenues = new Map([[807, 400_000_000], [4922, 300_000_000], [550, 200_000_000], [900001, 100_000_000]]);
      await page.route("**/api/film-metrics?*", (route) => {
        const ids = new URL(route.request().url()).searchParams.get("ids")!.split(",").map(Number);
        return route.fulfill({ json: { results: Object.fromEntries(ids.map((id) => [id, {
          voteAverage: ratings.get(id) ?? 5, voteCount: 1000, revenue: revenues.get(id) ?? 0,
          budget: 10_000_000, releaseDate: "2000-01-01", awards: null,
        }])) } });
      });
      await page.goto(`${FACE_OFF}?view=table&group=287%2B7467&sort=${sort}&dir=desc`);
      const rows = page.locator("[data-film-row]").filter({ visible: true });
      await expect(rows).toHaveCount(4);
      await expect.poll(() => rows.evaluateAll((elements) => elements.map((element) => Number(element.getAttribute("data-film-row"))))).toEqual([...order]);
      const opener = rows.first().getByRole("button", { name: /^View details for/ });
      await opener.click();
      const details = page.getByRole("dialog");
      await expect(details).toHaveAccessibleName(`Fixture Film ${order[0]}`);
      await expect(details.getByRole("button", { name: "Previous film", exact: true })).toHaveAttribute("aria-disabled", "true", { timeout: 3000 });
      for (const id of order.slice(1)) {
        await details.getByRole("button", { name: "Next film", exact: true }).click();
        await expect(details).toHaveAccessibleName(`Fixture Film ${id}`, { timeout: 3000 });
      }
      await expect(details.getByRole("button", { name: "Next film", exact: true })).toHaveAttribute("aria-disabled", "true");
      await details.getByRole("button", { name: "Previous film", exact: true }).click();
      await expect(details).toHaveAccessibleName(`Fixture Film ${order[2]}`);
    });
  }

  test("trio Timeline navigation steps through pairwise shared films, including the all-person film", async ({ page }) => {
    await filmDetails(page);
    await page.goto(`${FACE_OFF}?view=timeline`);
    const card = (id: number) => timeline(page).locator(`li > button[data-film="${id}"]`).first();
    await card(807).press("Enter");
    const details = page.getByRole("dialog");
    await expect(details).toHaveAccessibleName("Fixture Film 807");
    await details.getByRole("button", { name: "Next film", exact: true }).click();
    await expect(details).toHaveAccessibleName("Fixture Film 550", { timeout: 3000 });
    await page.keyboard.press("Escape");
    await card(900001).press("Enter");
    await expect(details).toHaveAccessibleName("Fixture Film 900001");
    await details.getByRole("button", { name: "Previous film", exact: true }).click();
    await expect(details).toHaveAccessibleName("Fixture Film 466272");
  });

  test("summary dots use connector colors, with no misleading single color for mixed collaborations", async ({ page }) => {
    await page.goto(`${FACE_OFF}?view=timeline`);
    const tarantino = timeline(page).locator("section").filter({ has: page.locator('[data-lane-portrait="138"]') });
    await expect(tarantino.locator("[data-lane-summary] li").filter({ hasText: "1 film with Fincher" }).locator("[aria-hidden]")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(tarantino.locator("[data-lane-summary] li").filter({ hasText: "4 films with Pitt" }).locator("[aria-hidden]")).toHaveCount(0);
    await page.goto(`${PITT_AND_FINCHER}?view=timeline`);
    for (const dot of await timeline(page).locator("[data-lane-summary] [aria-hidden]").all()) {
      await expect(dot).toHaveCSS("background-color", "rgb(255, 255, 255)");
    }
  });

  for (const viewport of [{ width: 1440, height: 900 }, { width: 1440, height: 700 }, { width: 640, height: 600 }, { width: 390, height: 700 }]) {
    test(`four-person labels fit their lanes without shrinking portraits at ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`${FOUR_PEOPLE}?view=timeline`);
      const sections = timeline(page).locator("section");
      await expect(sections).toHaveCount(4);
      await expect.poll(() => timeline(page).evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(1);
      for (const section of await sections.all()) {
        await section.locator("[data-lane-portrait]").scrollIntoViewIfNeeded();
        const portrait = (await section.locator("[data-lane-portrait]").boundingBox())!;
        expect(portrait.width).toBe(60);
        expect(portrait.height).toBe(90);
        await expect(section.locator("[data-lane-summary] li")).toHaveCount(3);
        await expect.poll(async () => {
          const label = (await section.locator("[data-lane-label]").boundingBox())!;
          const lane = (await section.boundingBox())!;
          return lane.y + lane.height - label.y - label.height;
        }).toBeGreaterThanOrEqual(DECK_LANE_PADDING);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await shot(page, `four-person-${viewport.width}x${viewport.height}`);
    });
  }
});

test.describe("face-off without an all-person film", () => {
  test.use({ allThree: false });
  test.beforeEach(async ({ next, page }) => {
    void next;
    await posters(page);
  });

  test("Timeline shows the real collaborations; Table defaults to a pair but explicit All stays empty across reloads", async ({ page }) => {
    await page.goto(`${NO_INTERSECTION}?view=timeline`);
    await expect(timeline(page).locator("[data-connector]")).toHaveCount(6);
    await expect(page.getByText(/No films together found/)).toHaveCount(0);
    await viewLink(page, "table").click();
    const filters = page.getByRole("group", { name: "Filter collaborations", exact: true });
    await expect(filters.getByRole("button", { name: "Pitt & Tarantino 3 films", exact: true })).toHaveAttribute("aria-pressed", "true");
    const rows = page.locator("[data-film-row]").filter({ visible: true });
    await expect(rows).toHaveCount(3);
    const all = filters.getByRole("button", { name: "All 3 0 films", exact: true });
    await all.click();
    await expect(rows).toHaveCount(0);
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(0);
    await viewLink(page, "timeline").click();
    await expect(page.getByText(/No films together found/).filter({ visible: true })).toHaveCount(0);
  });
});
