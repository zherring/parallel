import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PersonSummary } from "@/lib/types";
import { LaneHeader } from "./lane-header";

const person: PersonSummary = {
  id: 3460,
  name: "Gene Wilder",
  profilePath: null,
  knownFor: "Acting",
  birthday: "1933-06-11",
  deathday: "2016-08-29",
  biography: "Gene Wilder was an American actor. He began on the stage.",
};

const props = {
  person,
  roles: "Actor, Writer",
  facts: "Born 1933 · died 2016 · first film 1966",
  span: "1966–2005",
  removeHref: "/",
  divider: false,
  onOpenPerson: () => {},
};

const html = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(LaneHeader, { ...props, ...extra }));

describe("LaneHeader", () => {
  it("keeps the name, roles, years and remove link, without an unused biography teaser", () => {
    const out = html();
    expect(out).not.toContain("data-person-bio");
    expect(out).not.toContain("Gene Wilder was an American actor.");
    expect(out).not.toContain("More<span");
    expect(out).toContain('id="person-3460"');
    expect(out).toContain("Actor, Writer");
    expect(out).toContain("Born 1933");
    expect(out).toContain("1966–2005");
    expect(out).toContain('aria-label="Remove Gene Wilder"');
  });

  it("pins its content under the page bar when told where (pinTop), and is the lane's height without it", () => {
    const pinned = html({ pinTop: "calc(0.75rem + var(--bar-h))" });
    expect(pinned).toMatch(/data-lane-head-pin[^>]*style="top:calc\(0\.75rem \+ var\(--bar-h\)\)"/);
    expect(pinned).not.toContain("h-full");
    const loose = html();
    expect(loose).toMatch(/data-lane-head-pin[^>]*class="[^"]*h-full/);
    expect(loose).not.toContain("top:");
  });

  it("keeps the header's own box (the one the track measures and draws its borders on) around the pinned block", () => {
    const out = html({ pinTop: "0px", divider: true });
    const header = out.indexOf('data-lane-head="true"');
    expect(header).toBeGreaterThanOrEqual(0);
    expect(header).toBeLessThan(out.indexOf("data-lane-head-pin"));
    expect(out).toMatch(/data-lane-head="true"[^>]*border-b/);
  });

  it("gives deck lanes a simple name and summary hierarchy without repeated controls, role teasers or clipped text", () => {
    const out = html({ summary: [{ text: "13 films · 1966–2005" }] });
    expect(out).toContain('id="person-3460"');
    expect(out).toContain("13 films · 1966–2005");
    expect(out).toContain("data-lane-summary");
    expect(out).not.toContain('aria-label="Remove Gene Wilder"');
    expect(out).not.toContain("line-clamp");
    expect(out).not.toContain("truncate");
    expect(out).not.toContain("data-person-bio");
    expect(out).not.toContain(">Actor, Writer</p>");
  });

  it("stacks a treated portrait above the full name, outlined in the person's original slot color", () => {
    const out = html({
      person: { ...person, profilePath: "/gene.png" },
      summary: [{ text: "13 films · 1966–2005" }],
      slot: 2,
      posters: ["/film.png"],
    });
    expect(out).toContain('data-lane-portrait="3460"');
    expect(out).toContain('aria-label="Details for Gene Wilder"');
    expect(out).toContain("data-treated-portrait");
    expect(out).toContain("var(--person-3)");
    expect(out).toContain("/film.png");
    expect(out.indexOf("data-lane-portrait")).toBeLessThan(out.indexOf('id="person-3460"'));
    expect(out).toContain("h-[120px] w-[80px]");
    expect(out).not.toContain("cqh");
  });

  it("pads every deck label generously and keeps portraits, names, career years and counts left-aligned", () => {
    const out = html({ summary: [{ text: "13 films with Pryor" }] });
    expect(out).toMatch(/data-lane-head-pin[^>]*class="[^"]*p-6/);
    expect(out).toMatch(/items-start[^\"]*text-left/);
    expect(out).toContain("[text-align:inherit]");
    expect(out).toContain("1966–2005");
    expect(out.indexOf("1966–2005</p>")).toBeLessThan(out.indexOf("data-lane-summary"));
    expect(out).not.toContain("sm:block");
  });

  it("uses a details button for the lane name, not a solo-page link", () => {
    const out = html({ summary: [] });
    expect(out).toMatch(/<h2[^>]*><button[^>]*>Gene Wilder<\/button><\/h2>/);
    expect(out).not.toContain("href=");
  });

  it("puts the shorter portrait beside the text on desktop without shrinking padding or omitting label content", () => {
    const out = html({ dense: true, summary: [{ text: "13 films with Pryor" }] });
    expect(out).toContain("h-[90px] w-[60px]");
    expect(out).toContain("sm:flex-row sm:gap-4");
    expect(out).toMatch(/data-lane-head-pin[^>]*class="[^"]*p-6/);
    expect(out).toContain("Gene Wilder");
    expect(out).toContain("1966–2005");
    expect(out).toContain("13 films with Pryor");
    expect(out).not.toContain("overflow-y-auto");
  });
});
