import { describe, expect, it } from "vitest";
import { faceOff, faceOffOrder, sharedPair, togetherSummary } from "@/lib/face-off";
import { sharedFilmsPairwise } from "@/lib/shared";
import type { PersonTimeline } from "@/lib/types";

const TODAY = "2026-11-30";
const film = (id: number, year = 2000, minor = false) => ({ id, year, title: `Film ${id}`, releaseDate: `${year}-06-01`, posterPath: null, voteCount: 100, minor, credits: [{ role: "actor" as const, job: "Actor", minor }] });
const lane = (id: number, films: ReturnType<typeof film>[]): PersonTimeline => ({ person: { id, name: `Person ${id}`, profilePath: null, knownFor: null, birthday: null, deathday: null, biography: null }, films });
const pairs = (lanes: PersonTimeline[], includeMinor = false) => sharedFilmsPairwise(lanes, { includeMinor, today: TODAY });

describe("sharedPair", () => {
  it("reads the canonical pair in either lane order, ignoring future and minor credits", () => {
    const a = lane(1, [film(3, 2010), film(1, 1995), film(2, 2030), film(4, 2001, true)]);
    const b = lane(2, [film(1, 1995), film(2, 2030), film(3, 2010), film(4, 2001)]);
    const shared = pairs([a, b, lane(3, [])]);
    expect(sharedPair(shared, 1, 2)?.films.map((f) => f.id)).toEqual([1, 3]);
    expect(sharedPair(shared, 2, 1)).toBe(sharedPair(shared, 1, 2));
    expect(sharedPair(shared, 1, 9)).toBeUndefined();
  });
});

describe("faceOff", () => {
  it("puts the person who worked with both of the others in the middle", () => {
    // 1 worked with 2 (films 10, 11) and with 3 (film 20); 2 and 3 never met.
    const lanes = [lane(1, [film(10), film(11), film(20)]), lane(2, [film(10), film(11)]), lane(3, [film(20)])];
    expect(faceOff(lanes, pairs(lanes))).toEqual({ hubId: 1, sideIds: [2, 3] });
  });

  it("finds the hub wherever it is in the address", () => {
    const lanes = [lane(2, [film(10)]), lane(3, [film(20)]), lane(1, [film(10), film(20)])];
    expect(faceOff(lanes, pairs(lanes))).toEqual({ hubId: 1, sideIds: [2, 3] });
  });

  it("is null without three people, or when nobody worked with both of the others", () => {
    expect(faceOff([lane(1, [film(10)]), lane(2, [film(10)])], [])).toBeNull();
    const lanes = [lane(1, [film(10)]), lane(2, [film(10)]), lane(3, [film(30)])];
    expect(faceOff(lanes, pairs(lanes))).toBeNull();
  });

  it("does not count a film that is not out", () => {
    const lanes = [lane(1, [film(10), film(20, 2031)]), lane(2, [film(10)]), lane(3, [film(20, 2031)])];
    expect(faceOff(lanes, pairs(lanes))).toBeNull();
  });

  it("chooses, when all three have worked with each other, the one whose weaker collaboration is the strongest", () => {
    // 1 & 2: three films, 2 & 3: two, 1 & 3: one. Person 2's weaker collaboration (two) beats 1's and 3's (one).
    const lanes = [lane(1, [film(1), film(2), film(3), film(6)]), lane(2, [film(1), film(2), film(3), film(4), film(5)]), lane(3, [film(4), film(5), film(6)])];
    expect(faceOff(lanes, pairs(lanes))?.hubId).toBe(2);
  });

  it("uses the same minor-credit toggle as the Table rather than intersecting raw film IDs", () => {
    const lanes = [lane(1, [film(10), film(20, 2000, true)]), lane(2, [film(10)]), lane(3, [film(20)])];
    expect(faceOff(lanes, pairs(lanes))).toBeNull();
    expect(faceOff(lanes, pairs(lanes, true))?.hubId).toBe(1);
  });
});

describe("faceOffOrder", () => {
  it("draws a side, the hub, the other side, and is the order given without a face-off", () => {
    const lanes = [lane(1, []), lane(2, []), lane(3, [])];
    expect(faceOffOrder(lanes, { hubId: 1, sideIds: [2, 3] }).map((l) => l.person.id)).toEqual([2, 1, 3]);
    expect(faceOffOrder(lanes, null).map((l) => l.person.id)).toEqual([1, 2, 3]);
  });
});

describe("togetherSummary", () => {
  it("counts films with each collaborator without repeating the dates", () => {
    expect(togetherSummary(3, "Pitt")).toBe("3 films with Pitt");
    expect(togetherSummary(1, "Pitt")).toBe("1 film with Pitt");
    expect(togetherSummary(0, "Pitt")).toBe("No films with Pitt");
  });
});
