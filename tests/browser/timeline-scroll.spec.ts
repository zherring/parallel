import { test, expect, collapseHero, openPeople, scrollState, timeline, viewLink, PEOPLE_PATH } from "./fixtures";

// Activate the server-side fetch fixtures before any test navigates to a people page.
test.beforeEach(async ({ next }) => { void next; });

/** A pair's deck lanes share the viewport, with one poster row each and no unnecessary vertical scroll. */
async function expectNoVerticalScroll(track: ReturnType<typeof timeline>) {
  await expect.poll(async () => (await scrollState(track)).max).toBe(0);
  const heights = await track.locator("section").evaluateAll((lanes) => lanes.map((lane) => lane.getBoundingClientRect().height));
  expect(heights).toHaveLength(2);
    expect(heights[0]).toBeGreaterThanOrEqual(176);
  expect(heights[0]).toBeCloseTo(heights[1], 1);
  const gap = await track.evaluate((element) => {
    const axis = element.querySelector("[data-axis]")!.getBoundingClientRect();
    return element.getBoundingClientRect().bottom - axis.bottom;
  });
  expect(Math.abs(gap)).toBeLessThanOrEqual(1);
}

test("a pair's lanes fill the screen without scrolling up or down, even in a short viewport", async ({ page }) => {
  await openPeople(page);
  await expectNoVerticalScroll(timeline(page));
});

test("a linked period, the first visit from the Table, and a manual zoom keep the lanes fitted to the screen", async ({ page }) => {
  await openPeople(page, "?from=2000&to=2019");
  await expectNoVerticalScroll(timeline(page));
  await page.goto(`${PEOPLE_PATH}?view=table`);
  await expect(viewLink(page, "table")).toHaveAttribute("aria-current", "page");
  await viewLink(page, "timeline").click();
  await expect(viewLink(page, "timeline")).toHaveAttribute("aria-current", "page");
  await expectNoVerticalScroll(timeline(page));
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expectNoVerticalScroll(timeline(page));
});

test("dragging empty track pans, while labels, film targets and custom controls keep their own pointer gestures", async ({ page }) => {
  await openPeople(page);
  await collapseHero(page);
  const track = timeline(page);
  // The lanes do not scroll up or down, so the drag is sideways. Isolate the target boundary from whichever film happens to sit under this point of the track.
  for (const markup of [
    '<div>Empty track</div>',
    '<label>Label</label>',
    '<button>Button</button>',
    '<span role="tab">Tab</span>',
    '<span role="slider" aria-valuenow="1">Slider</span>',
    '<span data-film="1">Film</span>',
  ]) {
    await track.evaluate((element, html) => {
      element.scrollLeft = 400;
      const host = document.createElement("div");
      host.id = "drag-target-test";
      host.style.cssText = "position:fixed;left:700px;top:200px;width:100px;height:50px;z-index:40";
      host.innerHTML = html;
      element.append(host);
    }, markup);
    const left = () => track.evaluate((element) => element.scrollLeft);
    await expect.poll(left).toBe(400);
    const before = await left();
    const target = page.locator("#drag-target-test > *");
    const box = (await target.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 70, y, { steps: 6 });
    await page.mouse.up();
    if (markup.startsWith("<div>")) {
      await expect.poll(left).toBeLessThan(before - 50);
    } else {
      expect(await left(), markup).toBe(before);
    }
    await page.locator("#drag-target-test").evaluate((element) => element.remove());
  }
});

test("the Timeline is the whole screen under the bar, edge to edge: no box, no border, and the minimap pinned to the bottom of the viewport", async ({ page }) => {
  await openPeople(page);
  const track = timeline(page);
  // The narrower stacked labels use 176px on a desktop, leaving more room for films.
  await expect(page.getByRole("complementary", { name: "People", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await scrollState(track)).inset).toBe(176);
  const viewport = page.viewportSize()!;
  const box = (await track.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.y).toBe(0);
  expect(box.width).toBe(viewport.width);
  // No card: no border, no rounded corners, and no outline while nothing has the keyboard.
  const look = await track.evaluate((element) => {
    const css = getComputedStyle(element);
    return { border: css.borderTopWidth, radius: css.borderTopLeftRadius, outline: css.outlineStyle };
  });
  expect(look).toEqual({ border: "0px", radius: "0px", outline: "none" });
  // The minimap and zoom bar are the last of the screen: under the track, at the viewport's bottom edge.
  const bar = (await page.locator("[data-minimap-bar]").boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBe(viewport.height);
  expect(Math.round(box.y + box.height)).toBe(Math.round(bar.y));
  // The page does not scroll under it: the footer is out of the way while the Timeline is the view shown.
  await expect(page.locator("body > footer")).toBeHidden();
});

test("the track's focus ring is for the keyboard, drawn inside its edge; a click gives it none", async ({ page }) => {
  await openPeople(page);
  const track = timeline(page);
  const ring = () => track.evaluate((element) => {
    const css = getComputedStyle(element);
    return { style: css.outlineStyle, width: css.outlineWidth, offset: parseFloat(css.outlineOffset) };
  });
  expect((await ring()).style).toBe("none");
  // A click on the empty surface focuses it (it is focusable for the arrow keys), but a mouse does not show a ring. (With the pair hero collapsed: while it is open its
  // band is over the top of the track.)
  await collapseHero(page);
  await page.mouse.click(700, 120);
  await expect(track).toBeFocused();
  expect((await ring()).style).toBe("none");
  // The keyboard does: 2px, and inside the edge (a negative offset), not the page's usual ring round the outside.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(track).toBeFocused();
  const shown = await ring();
  expect(shown.style).toBe("solid");
  expect(shown.width).toBe("2px");
  expect(shown.offset).toBeLessThan(0);
});

test("the footer is under the Timeline's screen: it is there on the Table, and not on the Timeline", async ({ page }) => {
  await page.goto(`${PEOPLE_PATH}?view=table`);
  await expect(viewLink(page, "table")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("body > footer")).toBeAttached();
  await expect(page.locator("body > footer")).toBeVisible();
  await viewLink(page, "timeline").click();
  await expect(viewLink(page, "timeline")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("body > footer")).toBeHidden();
});
