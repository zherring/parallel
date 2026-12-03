import { test as base, expect } from "next/experimental/testmode/playwright";

/**
 * A face-off (see `src/lib/face-off.ts`): Brad Pitt, who worked with Quentin Tarantino and with David Fincher, and the two directors, who (before
 * "The Adventures of Cliff Booth", which all three made) never worked with each other. The address names Pitt first, so the specs see that the
 * lanes are ordered by the films, not by the address. The films are a likeness of the three careers, enough to pile up in a deck lane.
 */
export const FACE_OFF = "/p/287-brad-pitt+138-quentin-tarantino+7467-david-fincher";
export const PITT_AND_FINCHER = "/p/287-brad-pitt+7467-david-fincher";
export const FOUR_PEOPLE = `${FACE_OFF}+90003223-alexandra-verylongfamilyname`;
/** Separate TMDB cache keys: the server must never reuse the all-three fixture's filmographies. */
export const NO_INTERSECTION = "/p/90000287-brad-pitt+90000138-quentin-tarantino+90007467-david-fincher";

type Row = [id: number, title: string, date: string, votes: number];

const WITH_TARANTINO: Row[] = [
  [319, "True Romance", "1993-09-10", 3000],
  [16869, "Inglourious Basterds", "2009-08-21", 22000],
  [466272, "Once Upon a Time... in Hollywood", "2019-07-26", 14000],
];
const WITH_FINCHER: Row[] = [
  [807, "Se7en", "1995-09-22", 21000],
  [550, "Fight Club", "1999-10-15", 30000],
  [4922, "The Curious Case of Benjamin Button", "2008-12-25", 13000],
];
/** Out the week of the fixture's "today" or before it: the one film all three made. */
const ALL_THREE: Row[] = [[900001, "The Adventures of Cliff Booth", "2026-01-15", 900]];

const PITT_OWN: Row[] = [
  [900010, "Pitt's same-day film", "2026-01-15", 10],
  [1541, "Thelma & Louise", "1991-05-24", 3500],
  [293, "A River Runs Through It", "1992-10-09", 1200],
  [628, "Interview with the Vampire", "1994-11-11", 6000],
  [4476, "Legends of the Fall", "1994-12-23", 2500],
  [63, "Twelve Monkeys", "1995-12-29", 8500],
  [819, "Sleepers", "1996-10-18", 3600],
  [978, "Seven Years in Tibet", "1997-10-10", 2600],
  [297, "Meet Joe Black", "1998-11-13", 5000],
  [107, "Snatch", "2000-09-01", 9500],
  [6073, "The Mexican", "2001-03-02", 1500],
  [1535, "Spy Game", "2001-11-21", 2000],
  [161, "Ocean's Eleven", "2001-12-07", 12000],
  [652, "Troy", "2004-05-14", 10500],
  [163, "Ocean's Twelve", "2004-12-10", 7000],
  [787, "Mr. & Mrs. Smith", "2005-06-10", 10000],
  [1164, "Babel", "2006-10-27", 3700],
  [298, "Ocean's Thirteen", "2007-06-08", 6500],
  [4512, "The Assassination of Jesse James", "2007-09-21", 2700],
  [4944, "Burn After Reading", "2008-09-12", 5200],
  [8967, "The Tree of Life", "2011-05-27", 3100],
  [60308, "Moneyball", "2011-09-23", 5500],
  [64689, "Killing Them Softly", "2012-11-30", 2600],
  [72190, "World War Z", "2013-06-21", 15000],
  [76203, "12 Years a Slave", "2013-10-18", 11000],
  [228150, "Fury", "2014-10-17", 12000],
  [318846, "The Big Short", "2015-12-23", 9500],
  [369885, "Allied", "2016-11-23", 4500],
  [419430, "Ad Astra", "2019-09-20", 6800],
  [718930, "Bullet Train", "2022-08-05", 6500],
  [615777, "Babylon", "2022-12-23", 3200],
  [911430, "F1", "2025-06-27", 3000],
];
const TARANTINO_OWN: Row[] = [
  [900011, "Tarantino's same-day film", "2026-01-15", 10],
  [500, "Reservoir Dogs", "1992-10-23", 15000],
  [680, "Pulp Fiction", "1994-10-14", 28000],
  [241, "Natural Born Killers", "1994-08-26", 3400],
  [5, "Four Rooms", "1995-12-09", 2700],
  [755, "From Dusk Till Dawn", "1996-01-19", 6300],
  [184, "Jackie Brown", "1997-12-25", 6800],
  [24, "Kill Bill: Vol. 1", "2003-10-10", 17500],
  [393, "Kill Bill: Vol. 2", "2004-04-16", 14000],
  [1991, "Death Proof", "2007-05-22", 4500],
  [68718, "Django Unchained", "2012-12-25", 26000],
  [273248, "The Hateful Eight", "2015-12-25", 14500],
];
const FINCHER_OWN: Row[] = [
  [900012, "Fincher's same-day film", "2026-01-15", 10],
  [8077, "Alien 3", "1992-05-22", 5800],
  [2649, "The Game", "1997-09-12", 7000],
  [4547, "Panic Room", "2002-03-29", 4800],
  [1949, "Zodiac", "2007-03-02", 10500],
  [37799, "The Social Network", "2010-10-01", 12500],
  [65754, "The Girl with the Dragon Tattoo", "2011-12-20", 7500],
  [210577, "Gone Girl", "2014-10-03", 19000],
  [614560, "Mank", "2020-11-13", 2600],
  [800510, "The Killer", "2023-10-27", 3400],
];

const film = ([id, title, release_date, vote_count]: Row) => ({ id, title, release_date, poster_path: `/face-off-${id}.png`, vote_count });
const acted = (rows: Row[]) => rows.map((row) => ({ ...film(row), character: "Lead", order: 0 }));
const made = (rows: Row[], job: string) => rows.map((row) => ({ ...film(row), job }));

const PEOPLE: Record<string, { name: string; department: string; credits: { cast: object[]; crew: object[] } }> = {
  "287": { name: "Brad Pitt", department: "Acting", credits: { cast: acted([...PITT_OWN, ...WITH_TARANTINO, ...WITH_FINCHER, ...ALL_THREE]), crew: [] } },
  "138": { name: "Quentin Tarantino", department: "Directing", credits: { cast: [], crew: [...made([...TARANTINO_OWN, ...WITH_TARANTINO.slice(1)], "Director"), ...made([WITH_TARANTINO[0], ...ALL_THREE], "Screenplay")] } },
  "7467": { name: "David Fincher", department: "Directing", credits: { cast: [], crew: made([...FINCHER_OWN, ...WITH_FINCHER, ...ALL_THREE], "Director") } },
  // Deliberately wraps both their full name and other lanes' collaborator summaries at the 176px label width.
  "90003223": { name: "Alexandra Verylongfamilyname", department: "Acting", credits: { cast: acted([...WITH_FINCHER, ...ALL_THREE]), crew: [] } },
};

export const test = base.extend<{ allThree: boolean }>({
  allThree: [true, { option: true }],
  next: async ({ next, allThree }, provide) => {
    next.onFetch((request) => {
      const url = new URL(request.url);
      if (url.hostname !== "api.themoviedb.org") return "abort";
      const match = url.pathname.match(/^\/3\/person\/(\d+)(\/movie_credits)?$/);
      const sourceId = match ? (allThree ? match[1] : String(Number(match[1]) - 90_000_000)) : "";
      const person = PEOPLE[sourceId];
      if (match && person) {
        if (match[2]) return Response.json(allThree ? person.credits : {
          cast: person.credits.cast.filter((credit) => (credit as { id: number }).id !== 900001),
          crew: person.credits.crew.filter((credit) => (credit as { id: number }).id !== 900001),
        });
        return Response.json({ id: Number(match[1]), name: person.name, profile_path: `/face-off-person-${match[1]}.png`, known_for_department: person.department, biography: "A biography." });
      }
      if (url.pathname === "/3/discover/movie") return Response.json({ total_pages: 1, results: [] });
      return "abort";
    });
    await provide(next);
  },
});

export { expect };
