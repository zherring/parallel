import { describe, expect, it } from "vitest";
import { heroPeopleNote } from "@/lib/hero-people-note";
import type { Film, PersonTimeline, RoleKey } from "@/lib/types";

const TODAY = "2026-11-30";
const film = (id: number, title: string, votes: number, role: RoleKey = "actor", extra: Partial<Film> = {}): Film => ({
  id, title, voteCount: votes, releaseDate: "2000-01-01", year: 2000, posterPath: null,
  credits: [{ role, job: role, minor: false }], minor: false, ...extra,
});
const person = (id: number, name: string, films: Film[], knownFor: string | null = null): PersonTimeline => ({
  person: { id, name, knownFor, profilePath: null, birthday: null, deathday: null, biography: null }, films,
});

describe("heroPeopleNote", () => {
  it("reuses career roles and vote-ranked films to introduce each person, not just their shared films", () => {
    const pitt = person(1, "Brad Pitt", [film(10, "Fight Club", 30000), film(11, "Se7en", 22000), film(12, "Shared Film", 1000)]);
    const gardner = person(2, "Dede Gardner", [film(12, "Shared Film", 1000, "producer"), film(13, "The Big Short", 18000, "producer"), film(14, "Moonlight", 14000, "producer")]);
    expect(heroPeopleNote([pitt, gardner], TODAY)).toEqual({
      kind: "people",
      people: [
        { id: 1, name: "Brad Pitt", role: "Actor", films: [{ id: 10, title: "Fight Club" }, { id: 11, title: "Se7en" }] },
        { id: 2, name: "Dede Gardner", role: "Producer", films: [{ id: 13, title: "The Big Short" }, { id: 14, title: "Moonlight" }] },
      ],
    });
  });

  it("leaves out upcoming films and minor credits, even when they have the most votes", () => {
    const a = person(1, "A", [
      film(1, "Released", 100),
      film(2, "Upcoming", 10000, "director", { releaseDate: "2030-01-01", year: 2030 }),
      film(3, "Cameo", 50000, "actor", { minor: true, credits: [{ role: "actor", job: "Actor", minor: true }] }),
    ], "Directing");
    expect(heroPeopleNote([a, person(2, "B", [])], TODAY)?.people[0]).toMatchObject({ role: "Actor", films: [{ id: 1, title: "Released" }] });
  });

  it("uses the department when no role is known, and omits unavailable facts instead of inventing them", () => {
    const note = heroPeopleNote([person(1, "Producer", [], "Production"), person(2, "Unknown", [])], TODAY);
    expect(note?.people).toEqual([
      { id: 1, name: "Producer", role: "Producer", films: [] },
      { id: 2, name: "Unknown", role: null, films: [] },
    ]);
  });

  it("deduplicates notable films, keeps the people's order, and does not mutate filmographies", () => {
    const people = [person(2, "B", [film(1, "One", 10), film(1, "One", 10), film(2, "Two", 5)]), person(1, "A", [])];
    const before = JSON.stringify(people);
    const note = heroPeopleNote(people, TODAY);
    expect(note?.people.map((p) => p.id)).toEqual([2, 1]);
    expect(note?.people[0].films.map((f) => f.id)).toEqual([1, 2]);
    expect(JSON.stringify(people)).toBe(before);
  });

  it("does not replace the existing solo biography or empty-solo behavior", () => {
    expect(heroPeopleNote([], TODAY)).toBeNull();
    expect(heroPeopleNote([person(1, "Solo", [])], TODAY)).toBeNull();
  });
});
