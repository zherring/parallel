import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeroPeopleNoteBlock } from "./hero-people-note";

describe("HeroPeopleNoteBlock", () => {
  it("renders a distinct entry per person, with a person-details button, role and italic film titles", () => {
    const html = renderToStaticMarkup(createElement(HeroPeopleNoteBlock, {
      note: { kind: "people", people: [
        { id: 1, name: "Brad Pitt", role: "Actor", films: [{ id: 10, title: "Fight Club" }, { id: 11, title: "Se7en" }] },
        { id: 2, name: "Dede Gardner", role: "Producer", films: [] },
      ] },
      onOpenPerson: () => {},
    }));
    expect(html).toContain('data-hero-note="people"');
    expect(html).toContain("Brad Pitt</button>");
    expect(html).toContain(", actor");
    expect(html).toContain("<i>Fight Club</i>");
    expect(html).toContain("<i>Se7en</i>");
    expect(html).toContain("Dede Gardner</button>");
    expect(html).toContain(", producer");
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html).not.toContain("line-clamp");
  });
});
