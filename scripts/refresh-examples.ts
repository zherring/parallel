// Checks every pairing in src/lib/examples.ts against live TMDB and writes what the landing page
// renders from (canonical names, photos, shared-film counts) to src/lib/examples.generated.json.
//
//   npm run examples:refresh
//
// It fails, and writes nothing, when a person id does not resolve, a name differs from TMDB's
// (the slug would redirect), a pairing shares fewer than MIN_SHARED_FILMS films, a person has no
// photo, a pairing has fewer than HERO_POSTER_MIN shared films with a poster, or a pairing is
// listed twice. The count comes from the same code the pair page uses (getPersonMovieCredits,
// then sharedFilms with the default non-minor rules), so a card's number always matches its page.
// The hero's posters are the (up to HERO_POSTER_COUNT) most-voted of those same shared films. Its timeline's dots
// are the years of each person's own films (the person's list, released and non-minor, as the pair page's lanes show
// it, less the films they share) and of the shared films themselves; its two caps are the first and last of all of them.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  EXAMPLE_PAIRINGS,
  GENRES,
  HERO_POSTER_COUNT,
  HERO_POSTER_MIN,
  MIN_SHARED_FILMS,
  pairingKey,
  type GeneratedExamples,
  type GeneratedPoster,
  type GeneratedYears,
} from "../src/lib/examples";
import { joinNames } from "../src/lib/format";
import { mapLimited } from "../src/lib/map-limited";
import { MAX_PEOPLE } from "../src/lib/people-nav";
import { isReleased, todayIso } from "../src/lib/released";
import { sharedFilms } from "../src/lib/shared";
import { TmdbError, getPersonMovieCredits } from "../src/lib/tmdb";
import type { PersonTimeline, SharedFilm } from "../src/lib/types";
import { encodeYears } from "../src/lib/year-list";

const OUTPUT = fileURLToPath(new URL("../src/lib/examples.generated.json", import.meta.url));
/** Optional pairing keys refresh only those entries, leaving unrelated snapshots untouched. */
const onlyKeys = new Set(process.argv.slice(2));
const pairings = EXAMPLE_PAIRINGS.filter((pairing) => onlyKeys.size === 0 || onlyKeys.has(pairingKey(pairing)));
/** TMDB asks clients to stay well under its rate limit; this keeps a run polite and quick. */
const MAX_IN_FLIGHT = 8;
/**
 * People loaded at once. Each short-film lookup has 3 seconds (REFINEMENT_BUDGET_MS) counted from
 * the call, its wait in the two-wide short-film lane included: asking for every person at once left
 * most lookups cut short, and their shorts counted as ordinary credits.
 */
const PEOPLE_IN_FLIGHT = 2;

/** Caps concurrent TMDB requests across everything the shared client does for each person. */
function limitFetch(): void {
  const realFetch = globalThis.fetch;
  let active = 0;
  const waiting: (() => void)[] = [];
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    while (active >= MAX_IN_FLIGHT) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      return await realFetch(...args);
    } finally {
      active--;
      waiting.shift()?.();
    }
  }) as typeof fetch;
}

function describeFailure(id: number, name: string, error: unknown): string {
  const who = `person ${id} (${name})`;
  if (error instanceof TmdbError && error.status === 404) return `${who} does not exist on TMDB`;
  return `${who} could not be loaded: ${error instanceof Error ? error.message : String(error)}`;
}

/**
 * Posters of the `count` most-voted shared films that have one (ties: older, then lower id),
 * returned oldest first. Fewer than `count` when there are not enough films with a poster.
 */
function topPosters(shared: SharedFilm[], timelines: PersonTimeline[], count: number): GeneratedPoster[] {
  const votes = new Map<number, number>();
  for (const { films } of timelines) {
    for (const film of films) votes.set(film.id, Math.max(votes.get(film.id) ?? 0, film.voteCount));
  }
  const oldestFirst = (a: SharedFilm, b: SharedFilm) =>
    a.releaseDate.localeCompare(b.releaseDate) || a.id - b.id;
  return shared
    .filter((film): film is SharedFilm & { posterPath: string } => Boolean(film.posterPath))
    .sort((a, b) => (votes.get(b.id) ?? 0) - (votes.get(a.id) ?? 0) || oldestFirst(a, b))
    .slice(0, count)
    .sort(oldestFirst)
    .map((film) => ({ path: film.posterPath, title: film.title, year: film.year }));
}

/**
 * The years of the films on the hero's timeline: for each person the films of their own timeline that are out and not minor (the pair page's default
 * lane: `includeMinor` off, only released films count), less the ones every person has, which are `together` (all of the shared films, not only those
 * with a poster). Each list is sorted, a year repeated once per film, and stored delta-coded (`encodeYears`) to keep the page's payload small.
 */
function filmYears(timelines: PersonTimeline[], shared: SharedFilm[], today: string): GeneratedYears {
  const together = new Set(shared.map((film) => film.id));
  return {
    own: timelines.map(({ films }) =>
      encodeYears(films.filter((film) => !film.minor && isReleased(film.releaseDate, today) && !together.has(film.id)).map((film) => film.year)),
    ),
    together: encodeYears(shared.map((film) => film.year)),
  };
}

/**
 * The file as JSON, two spaces deep, except that a list of numbers (the years) stays on one line: a year to a line is most of a long
 * career's size.
 */
function toJson(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(/\[\s*(-?\d[\d,.\s-]*?)\s*\]/g, (_, list: string) => `[${list.split(",").map((item) => item.trim()).join(", ")}]`);
}

function fail(problems: string[]): void {
  console.error(`examples:refresh failed. Nothing was written.\n`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exitCode = 1;
}

function checkListing(): string[] {
  const problems: string[] = [];
  const genreIds = new Set<string>(GENRES.map((genre) => genre.id));
  const firstSeen = new Map<string, string>();

  for (const pairing of EXAMPLE_PAIRINGS) {
    const label = `[${pairing.genre}] ${joinNames(pairing.people.map((p) => p.name))}`;
    const ids = pairing.people.map((p) => p.id);

    if (!genreIds.has(pairing.genre)) problems.push(`${label}: unknown genre "${pairing.genre}"`);
    if (pairing.minimumSharedFilms !== undefined && (!Number.isInteger(pairing.minimumSharedFilms) || pairing.minimumSharedFilms < 1 || pairing.minimumSharedFilms > MIN_SHARED_FILMS)) {
      problems.push(`${label}: minimumSharedFilms must be an integer from 1 to ${MIN_SHARED_FILMS}`);
    }
    if (ids.length < 2 || ids.length > MAX_PEOPLE) {
      problems.push(`${label}: needs 2 to ${MAX_PEOPLE} people, has ${ids.length}`);
    }
    if (new Set(ids).size !== ids.length) problems.push(`${label}: lists the same person twice`);

    const key = pairingKey(pairing);
    const earlier = firstSeen.get(key);
    if (earlier) problems.push(`${label}: appears twice (also ${earlier})`);
    else firstSeen.set(key, label);
  }
  return problems;
}

async function main(): Promise<void> {
  if (!process.env.TMDB_READ_ACCESS_TOKEN) {
    return fail(["TMDB_READ_ACCESS_TOKEN is not set. Add it to .env (see the README)."]);
  }
  const listingProblems = checkListing();
  for (const key of onlyKeys) {
    if (!pairings.some((pairing) => pairingKey(pairing) === key)) listingProblems.push(`Unknown pairing key: ${key}`);
  }
  if (listingProblems.length > 0) return fail(listingProblems);

  limitFetch();

  const names = new Map<number, string>();
  for (const pairing of pairings) {
    for (const person of pairing.people) names.set(person.id, person.name);
  }
  const ids = [...names.keys()];
  console.log(`Checking ${pairings.length} pairings (${ids.length} people) against TMDB...`);

  const settled = await mapLimited(ids, PEOPLE_IN_FLIGHT, (id) => getPersonMovieCredits(id));
  const timelines = new Map<number, PersonTimeline>();
  const problems: string[] = [];
  settled.forEach((result, i) => {
    if (result.status === "fulfilled") timelines.set(ids[i], result.value);
    else problems.push(describeFailure(ids[i], names.get(ids[i])!, result.reason));
  });
  // A short-film lookup that did not finish counts that person's shorts as ordinary credits, which
  // inflates every count they are in. Each such person is asked once more, alone; one that still
  // does not finish is a failure, not a number to write.
  for (const [id, timeline] of timelines) {
    if (!timeline.shortsIncomplete) continue;
    const retry = await getPersonMovieCredits(id).catch(() => timeline);
    timelines.set(id, retry);
    if (retry.shortsIncomplete) {
      problems.push(`person ${id} (${names.get(id)}): the short-film lookup did not finish, so its shorts would count; run again`);
    }
  }

  const generated: GeneratedExamples = onlyKeys.size > 0 ? JSON.parse(readFileSync(OUTPUT, "utf8")) : {};
  const rows: { genre: string; pair: string; sharedCount: number; posters: string }[] = [];
  const genreLabels = new Map<string, string>(GENRES.map((genre) => [genre.id, genre.label]));

  // One date for every pairing, so a film that comes out today is in all of them or none.
  const today = todayIso();
  for (const pairing of pairings) {
    const label = `[${pairing.genre}] ${joinNames(pairing.people.map((p) => p.name))}`;
    const loaded = pairing.people.map((p) => timelines.get(p.id));
    if (!loaded.every((t): t is PersonTimeline => t !== undefined)) continue; // reported above

    const people: GeneratedExamples[string]["people"] = [];
    let ok = true;
    pairing.people.forEach((expected, i) => {
      const { person } = loaded[i]!;
      if (person.name !== expected.name) {
        problems.push(`${label}: person ${expected.id} is "${person.name}" on TMDB, not "${expected.name}"`);
        ok = false;
      }
      if (!person.profilePath) {
        problems.push(`${label}: ${person.name} (${expected.id}) has no profile photo on TMDB`);
        ok = false;
      }
      people.push({ id: expected.id, name: person.name, profilePath: person.profilePath ?? "" });
    });

    const shared = sharedFilms(loaded as PersonTimeline[], { includeMinor: false, today });
    const sharedCount = shared.length;
    const minimum = pairing.minimumSharedFilms ?? MIN_SHARED_FILMS;
    if (sharedCount < minimum) {
      problems.push(`${label}: shares ${sharedCount} film(s), needs at least ${minimum}`);
      ok = false;
    }

    const posters = topPosters(shared, loaded as PersonTimeline[], HERO_POSTER_COUNT);
    const posterMinimum = Math.min(minimum, HERO_POSTER_MIN);
    if (posters.length < posterMinimum) {
      problems.push(
        `${label}: only ${posters.length} shared film(s) have a poster, needs at least ${posterMinimum}`,
      );
      ok = false;
    }

    if (ok) {
      generated[pairingKey(pairing)] = { sharedCount, years: filmYears(loaded as PersonTimeline[], shared, today), people, posters };
      rows.push({
        genre: genreLabels.get(pairing.genre) ?? pairing.genre,
        pair: joinNames(people.map((p) => p.name)),
        sharedCount,
        posters: posters.map((poster) => poster.title).join(" / "),
      });
    }
  }

  if (problems.length > 0) return fail(problems);

  writeFileSync(OUTPUT, `${toJson(generated)}\n`);

  const genreWidth = Math.max(5, ...rows.map((row) => row.genre.length));
  const pairWidth = Math.max(4, ...rows.map((row) => row.pair.length));
  console.log(`\n${"Genre".padEnd(genreWidth)}  ${"Pair".padEnd(pairWidth)}  Films  Hero posters`);
  for (const row of rows) {
    console.log(
      `${row.genre.padEnd(genreWidth)}  ${row.pair.padEnd(pairWidth)}  ${String(row.sharedCount).padStart(5)}  ${row.posters}`,
    );
  }
  console.log(`\nWrote ${rows.length} pairings to src/lib/examples.generated.json.`);
}

await main();
