import type { Page } from "@playwright/test";
import { FACE_OFF, PITT_AND_FINCHER, expect, test } from "./face-off";
import { PIXEL, timeline } from "./fixtures";

/** A deck lane's height (`DECK_LANE_HEIGHT`): a poster, the room over it and the line under it. */
const LANE = 144;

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
    // Every lane is one poster high, whatever number of films it holds.
    expect(await laneHeights(page)).toEqual([LANE, LANE, LANE]);

    // Each side says what it made with the hub, and the hub what it made with each side.
    const summaries = timeline(page).locator("[data-lane-summary]");
    await expect(summaries.nth(0)).toHaveText("4 films with Pitt · 1993–2026");
    await expect(summaries.nth(1)).toContainText("4 films with Tarantino · 1993–2026");
    await expect(summaries.nth(1)).toContainText("4 films with Fincher · 1995–2026");
    await expect(summaries.nth(2)).toHaveText("4 films with Pitt · 1995–2026");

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

  test("a pair: two lanes of one fixed height", async ({ page }) => {
    await page.goto(`${PITT_AND_FINCHER}?view=timeline`);
    expect(await laneNames(page)).toEqual(["Brad Pitt", "David Fincher"]);
    expect(await laneHeights(page)).toEqual([LANE, LANE]);
    await expect(timeline(page).locator("[data-era]")).toHaveCount(0);
    await shot(page, "pair-lanes");
  });
});
