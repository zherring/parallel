import { test, expect } from "./face-off";
import { PIXEL } from "./fixtures";

const HREF = "/p/138-quentin-tarantino+287-brad-pitt+7467-david-fincher?view=timeline";

test.beforeEach(async ({ next, page }) => {
  void next;
  await page.route("https://image.tmdb.org/**", (route) => route.fulfill({ contentType: "image/png", body: PIXEL }));
});

for (const width of [1440, 390]) {
  test(`Action & Western has the full trio card, opening the Timeline comparison at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#action-western");
    const genre = page.getByRole("tabpanel", { name: "Action & Western", exact: true });
    await expect(genre).toBeVisible();
    const card = genre.locator(`a[data-landing-card][href="${HREF}"]`);
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading")).toContainText("Quentin Tarantino, Brad Pitt & David Fincher");
    await expect(card).toContainText("1 film together");
    await expect(card.locator("[data-card-portraits] [data-treated-portrait]")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    if (process.env.FACE_OFF_SHOTS) await page.screenshot({ path: `${process.env.FACE_OFF_SHOTS}/action-trio-card-${width}.png` });
    await card.click();
    await expect(page).toHaveURL(HREF);
    await expect(page.locator("[data-lane-portrait]")).toHaveCount(3);
    await expect(page.locator("[data-people-bar]")).toHaveAttribute("data-hero", "collapsed");
  });
}

test("the new directors' pairing keeps its sourced Quotes view", async ({ page }) => {
  await page.goto("/p/138-quentin-tarantino+7467-david-fincher?view=clippings");
  await expect(page.locator("[data-quote-exhibit-deck]")).toBeVisible();
  await expect(page.getByText(/having the excuse to hang out with David all week long/)).toBeAttached();
});
