/**
 * The face-off: three people, one of whom (the hub) worked with each of the other two (the sides). The hub's lane is
 * drawn between the sides', so the films made with one side connect upward and the films made with the other connect
 * downward, and the hub's body of work reads as two collaborations side by side: Brad Pitt between Quentin Tarantino
 * and David Fincher.
 *
 * The hub is found from the films alone, never from the order of the address: the person whose weaker collaboration
 * is the strongest of the three. Pure, and `today` is a parameter (only released films count, see `isReleased`), so
 * the server and the browser agree.
 */

import { isReleased } from "@/lib/released";
import { yearSpan } from "@/lib/lanes";

export interface FaceOffLane {
  person: { id: number };
  films: readonly { id: number; releaseDate: string; year: number }[];
}

export interface FaceOff {
  /** The person in the middle: the one who worked with both of the others. */
  hubId: number;
  /** The other two, in the order they were given: the first is drawn above the hub, the second below. */
  sideIds: [number, number];
}

/** The released films both lanes list, oldest first. */
export function filmsTogether<F extends FaceOffLane["films"][number]>(a: { films: readonly F[] }, b: FaceOffLane, today: string): F[] {
  const theirs = new Set(b.films.map((film) => film.id));
  const seen = new Set<number>();
  return a.films
    .filter((film) => {
      if (!theirs.has(film.id) || seen.has(film.id) || !isReleased(film.releaseDate, today)) return false;
      seen.add(film.id);
      return true;
    })
    .sort((x, y) => x.releaseDate.localeCompare(y.releaseDate) || x.id - y.id);
}

/**
 * The face-off of exactly three lanes, or null when there is none: fewer or more people, or nobody who has a released
 * film with each of the other two. Among several candidates (all three have worked with each other) the hub is the one
 * whose smaller collaboration is the largest, then the one with the most films with the others in all, then the first given.
 */
export function faceOff(lanes: readonly FaceOffLane[], today: string): FaceOff | null {
  if (lanes.length !== 3) return null;
  const count = (i: number, j: number) => filmsTogether(lanes[i], lanes[j], today).length;
  const pairs = [count(0, 1), count(0, 2), count(1, 2)];
  // What each person has with the other two.
  const withOthers: [number, number][] = [
    [pairs[0], pairs[1]],
    [pairs[0], pairs[2]],
    [pairs[1], pairs[2]],
  ];
  let hub = -1;
  for (let i = 0; i < 3; i++) {
    const [a, b] = withOthers[i];
    if (Math.min(a, b) === 0) continue;
    if (hub === -1) {
      hub = i;
      continue;
    }
    const [bestA, bestB] = withOthers[hub];
    const weaker = Math.min(a, b) - Math.min(bestA, bestB);
    if (weaker > 0 || (weaker === 0 && a + b > bestA + bestB)) hub = i;
  }
  if (hub === -1) return null;
  const sides = [0, 1, 2].filter((i) => i !== hub);
  return { hubId: lanes[hub].person.id, sideIds: [lanes[sides[0]].person.id, lanes[sides[1]].person.id] };
}

/** The lanes in the order a face-off draws them: a side, the hub, the other side. Without a face-off, as given. */
export function faceOffOrder<L extends FaceOffLane>(lanes: readonly L[], face: FaceOff | null): L[] {
  if (!face) return [...lanes];
  const byId = new Map(lanes.map((lane) => [lane.person.id, lane]));
  const ordered = [face.sideIds[0], face.hubId, face.sideIds[1]].map((id) => byId.get(id));
  return ordered.every((lane) => lane !== undefined) ? (ordered as L[]) : [...lanes];
}

/** "3 films with Pitt · 1995–2008": what a side's lane header says of its collaboration with the hub. */
export function togetherSummary(count: number, years: number[], name: string): string {
  if (count === 0) return `No films with ${name}`;
  return `${count} ${count === 1 ? "film" : "films"} with ${name} · ${yearSpan(years)}`;
}
