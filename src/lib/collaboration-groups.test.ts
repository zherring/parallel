import { describe, expect, it } from "vitest";
import { collaborationGroups, selectedCollaborationGroup } from "@/lib/collaboration-groups";
import type { PairShared } from "@/lib/shared";

const film = (id: number) => ({ id, title: `Film ${id}`, releaseDate: "2000-01-01", year: 2000, posterPath: null, byPerson: {} });
const lane = (id: number, name: string, films: number[]) => ({ person: { id, name }, films: films.map(film) });
const pair = (a: number, b: number, films: number[]): PairShared => ({ a, b, films: films.map(film) });

describe("collaborationGroups", () => {
  it("offers the hub's two collaborations, not a redundant third pair sharing only the all-three film", () => {
    const lanes = [lane(1, "Brad Pitt", [1, 2, 3]), lane(2, "Quentin Tarantino", [1, 3]), lane(3, "David Fincher", [2, 3])];
    expect(collaborationGroups(lanes, [pair(1, 2, [1, 3]), pair(1, 3, [2, 3]), pair(2, 3, [3])])).toEqual([
      { key: "1+2", label: "Pitt & Tarantino", personIds: [1, 2], count: 2 },
      { key: "1+3", label: "Pitt & Fincher", personIds: [1, 3], count: 2 },
    ]);
  });

  it("offers each non-empty pair without a face-off and disambiguates shared surnames", () => {
    const lanes = [lane(1, "Lana Wachowski", [1]), lane(2, "Lilly Wachowski", [1]), lane(3, "Someone Else", [])];
    expect(collaborationGroups(lanes, [pair(1, 2, [1]), pair(1, 3, []), pair(2, 3, [])])).toEqual([
      { key: "1+2", label: "Lana Wachowski & Lilly Wachowski", personIds: [1, 2], count: 1 },
    ]);
  });
});

describe("selectedCollaborationGroup", () => {
  const groups = collaborationGroups([lane(1, "Brad Pitt", []), lane(2, "Quentin Tarantino", []), lane(3, "David Fincher", [])], [pair(1, 2, [1]), pair(1, 3, [2])]);

  it("defaults to the intersection when it has films, otherwise the first non-empty pair", () => {
    expect(selectedCollaborationGroup(groups, 1, null)).toBeNull();
    expect(selectedCollaborationGroup(groups, 0, null)).toBe(groups[0]);
    expect(selectedCollaborationGroup([], 0, null)).toBeNull();
  });

  it("honors an explicit empty All, a pair URL and invalid/stale links", () => {
    expect(selectedCollaborationGroup(groups, 0, "all")).toBeNull();
    expect(selectedCollaborationGroup(groups, 1, "1+3")).toBe(groups[1]);
    expect(selectedCollaborationGroup(groups, 0, "unknown")).toBe(groups[0]);
    expect(selectedCollaborationGroup(groups, 1, "unknown")).toBeNull();
  });
});
