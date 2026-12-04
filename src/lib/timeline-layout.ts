/**
 * Pure geometry for the timeline: one shared time axis, every film as a node on its
 * lane's line, collision packing of poster cards into sub-rows (capped, with the rest left
 * as nodes), continuous node-to-node connector lines between lanes, and zoom/scroll math.
 *
 * A film shown in several lanes has its own poster card in each of them, at the same x,
 * packed first so it keeps a card (and the row nearest the line) in every lane that has
 * it; one connector line joins its nodes, from the first lane's node down to the last's.
 *
 * Each lane's line (with its nodes) is at the bottom of the lane, next to the year axis, with the
 * poster rows stacked above it: row 0, the row nearest the line, stands on it and every further row
 * is a card and a gap higher. A lane's height follows from its number of rows (see `laneHeight`).
 *
 * Only released films connect (see `isReleased`). An announced film that two lanes both list is
 * an ordinary "upcoming" poster in each: no connector, no membership, no priority, never lit. The
 * helpers that decide this take `today` (`yyyy-mm-dd`) as a parameter and never read the clock,
 * so a page that passes the date it computed on the server gets the same layout in the browser.
 *
 * Nothing here touches the DOM. Every pixel the UI draws (node and card positions, lane
 * heights, connector endpoints) is derived from these functions, so a film shared by
 * two lanes lands at the identical x in both and the SVG overlay lines up without
 * measuring anything. Lanes are stacked from y = 0; the year axis is a row under the last
 * lane (AXIS_HEIGHT tall), so nothing here is offset by it.
 */

import { connectionSlot } from "@/lib/connections";
import { isReleased } from "@/lib/released";

// ---- Dimensions (px) -------------------------------------------------------

export const CARD_WIDTH = 64;
export const POSTER_HEIGHT = 96;
/**
 * Size of the card of a film that no other lane shares while another film on screen is shared
 * (see `quietFilmIds`): the same 2:3 poster at 78% of the full size, so the linked films stand
 * out. Rows keep the full card height, so lane heights do not change; only the packing does,
 * because cards are packed by their own width.
 */
export const QUIET_CARD_WIDTH = 50;
export const QUIET_POSTER_HEIGHT = 75;
/** How much a quiet card grows to be back at full size (a poster of CARD_WIDTH by POSTER_HEIGHT) while it is hovered, focused or open. */
export const QUIET_RESTORE_SCALE = CARD_WIDTH / QUIET_CARD_WIDTH;
/** Title (2 lines) + year under the poster. */
export const CAPTION_HEIGHT = 44;
export const CARD_HEIGHT = POSTER_HEIGHT + CAPTION_HEIGHT;
export const CARD_GAP = 8;
/** Vertical gap between sub-rows inside a lane. */
export const ROW_GAP = 10;
/** Distance from the bottom edge of a lane up to its track line, which every node sits on. */
export const LINE_FROM_BOTTOM = 14;
/** Distance from the lane's line up to the bottom edge of the first row of cards (CARD_FROM_BOTTOM less LINE_FROM_BOTTOM). */
export const LINE_TO_CARD = 16;
/** Distance from the bottom edge of a lane up to the bottom edge of its first row of cards. */
export const CARD_FROM_BOTTOM = LINE_FROM_BOTTOM + LINE_TO_CARD;
/** Empty space above the highest row of cards. */
export const LANE_PAD_TOP = 18;
/** Height of the year axis row under the lanes. */
export const AXIS_HEIGHT = 44;
/** Empty space before the first and after the last year so edge cards are not clipped. */
export const TRACK_PAD = CARD_WIDTH / 2 + CARD_GAP;
/** Rows of poster cards a lane shows before the rest are left as nodes. */
export const DEFAULT_MAX_ROWS = 2;
/**
 * The most rows of poster cards a frame in a post draws (the pair embed). A frame never scrolls up or down (that gesture is the feed's), so the rows are held to
 * what its height holds (`embedRowsFor`): one in an inline card or a short panel, two where there is room.
 */
export const EMBED_MAX_ROWS = 2;
/** Widest hit area of the invisible button around a node. */
export const DOT_HIT_SIZE = 24;
/** Narrowest hit area a node is squeezed to when its neighbours are close. */
export const DOT_HIT_MIN = 8;
/** Height of a node's hit area, centred on the line; it stops short of the first row of cards (LINE_TO_CARD away). */
export const NODE_HIT_HEIGHT = 28;
/** How far past a card's edge a vertical line still counts as running over the card (half its halo). */
export const LINE_HALO = 1;
/** Radii of the nodes on a lane line: a film of one lane, a film shared by some lanes, a film shared by all. */
export const NODE_RADIUS = { plain: 3, some: 4.5, lit: 6 } as const;

// ---- Time ------------------------------------------------------------------

const MS_PER_DAY = 86_400_000;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * `yyyy-mm-dd` to a fractional year: 1999-01-01 is 1999, 1999-07-02 is about 1999.5.
 * Falls back to mid-year when only the year can be read, and NaN when not even that.
 */
export function yearFraction(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) {
    const year = Number.parseInt(isoDate.slice(0, 4), 10);
    return Number.isFinite(year) ? year + 0.5 : Number.NaN;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const dayOfYear = (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / MS_PER_DAY;
  return year + dayOfYear / (isLeapYear(year) ? 366 : 365);
}

export interface AxisRange {
  startYear: number;
  endYear: number;
}

/** Earliest year - 1 to latest year + 1. With no films it brackets `fallbackYear`. */
export function axisRange(years: number[], fallbackYear: number): AxisRange {
  const finite = years.filter(Number.isFinite);
  if (finite.length === 0) return { startYear: fallbackYear - 1, endYear: fallbackYear + 1 };
  return { startYear: Math.min(...finite) - 1, endYear: Math.max(...finite) + 1 };
}

export interface Scale {
  pxPerYear: number;
  /** Integer year at the left of the axis. */
  axisStartYear: number;
  /** Integer year at the right of the axis. */
  axisEndYear: number;
  /** Padding inside the track on both sides. */
  pad: number;
}

export function makeScale(range: AxisRange, pxPerYear: number, pad: number = TRACK_PAD): Scale {
  return { pxPerYear, axisStartYear: range.startYear, axisEndYear: range.endYear, pad };
}

/** x of a fractional year inside the track (0 is the track's left edge). */
export function xForYear(scale: Pick<Scale, "pxPerYear" | "axisStartYear" | "pad">, fractionalYear: number): number {
  return scale.pad + (fractionalYear - scale.axisStartYear) * scale.pxPerYear;
}

export function xForDate(scale: Pick<Scale, "pxPerYear" | "axisStartYear" | "pad">, isoDate: string): number {
  return xForYear(scale, yearFraction(isoDate));
}

export function trackWidth(scale: Scale): number {
  return Math.round(scale.pad * 2 + (scale.axisEndYear - scale.axisStartYear) * scale.pxPerYear);
}

export interface AxisTick {
  year: number;
  x: number;
  kind: "decade" | "year";
  /** Text to print at the tick, if any. Decades are always labelled. */
  label: string | null;
}

/** How often plain years get a label at this zoom: every year, every 5, or only decades. */
export function labelStep(pxPerYear: number): 1 | 5 | 10 {
  if (pxPerYear >= 56) return 1;
  if (pxPerYear >= 28) return 5;
  return 10;
}

export function axisTicks(scale: Scale): AxisTick[] {
  const step = labelStep(scale.pxPerYear);
  const ticks: AxisTick[] = [];
  for (let year = scale.axisStartYear; year <= scale.axisEndYear; year++) {
    const decade = year % 10 === 0;
    ticks.push({
      year,
      x: xForYear(scale, year),
      kind: decade ? "decade" : "year",
      label: decade || year % step === 0 ? String(year) : null,
    });
  }
  return ticks;
}

// ---- Packing ---------------------------------------------------------------

export interface PackableFilm {
  id: number;
  releaseDate: string;
  /** TMDB vote_count; with a row cap, the most voted films get the poster cards. */
  voteCount?: number;
}

/** `row` of a film that did not get a poster card. */
export const OVERFLOW_ROW = -1;

export interface PackedFilm<F extends PackableFilm = PackableFilm> {
  film: F;
  /** Centre of the card (or node), in track coordinates. */
  x: number;
  /** Sub-row of the poster card, or OVERFLOW_ROW. */
  row: number;
  /** No poster card (over the row cap): only a node on the lane line. */
  overflow: boolean;
}

/** A vertical connector line that runs through a lane's poster rows: the film it belongs to, and its x. */
export interface Obstacle {
  filmId: number;
  x: number;
}

export interface PackOptions {
  pxPerYear: number;
  axisStartYear: number;
  pad?: number;
  cardWidth?: number;
  gap?: number;
  /**
   * Films whose card is the narrower quiet one (`quietCardWidth`, never wider than `cardWidth`):
   * the films that only one lane shows while another film is shared (see `quietFilmIds`). Two
   * cards are always `gap` apart whatever their widths, so quiet cards pack tighter. These are
   * never priority films.
   */
  quietIds?: ReadonlySet<number>;
  quietCardWidth?: number;
  /**
   * Films placed first, so they claim the lowest rows, and exempt from `maxRows`: the films
   * shown in several lanes (see `sharedAcrossLanes`), which always keep a card in each.
   */
  priorityIds?: ReadonlySet<number>;
  /**
   * Rows of poster cards to allow (default: unlimited). Films are then placed by
   * priority, vote count (high first) and date, each into the lowest row it fits;
   * a film that fits none of the first `maxRows` rows is overflow.
   */
  maxRows?: number;
  /** The priority films count against `maxRows` too (they are still placed first): a frame with room for one row of cards has no row for a second, whoever the film is shared by. */
  capPriority?: boolean;
  /**
   * Soft obstacles: connector lines that run through every row of this lane. A line crosses
   * all the rows at its x, so no row can avoid it; what can be avoided is a card under a
   * line winning a contested slot. With a row cap, a film whose card would sit on a line
   * (and is not that line's own film) is placed after the other films that are not priority,
   * so it keeps its card whenever a row is still free and only gives way when the rows are taken.
   */
  obstacles?: readonly Obstacle[];
}

/** Width of a film's card: the full width, or the narrower one of a quiet film. */
export function cardWidthOf(quiet: boolean): number {
  return quiet ? QUIET_CARD_WIDTH : CARD_WIDTH;
}

/** Whether a card centred at `x` for `filmId` has the connector line of another film running over it. */
export function isCrossed(filmId: number, x: number, obstacles: readonly Obstacle[], cardWidth: number = CARD_WIDTH): boolean {
  return obstacles.some((o) => o.filmId !== filmId && Math.abs(o.x - x) < cardWidth / 2 + LINE_HALO);
}

/**
 * Places each film at the x of its release date and bumps cards that would overlap
 * (closer than cardWidth + gap) into the lowest free sub-row. Output is ordered by
 * x then id, which is also the sensible tab order.
 *
 * Without `maxRows`, films are placed left to right, which makes the greedy first-fit
 * use the fewest rows possible. With it, the most important films are placed first so
 * they are the ones that keep their cards.
 */
export function packFilms<F extends PackableFilm>(films: readonly F[], options: PackOptions): PackedFilm<F>[] {
  const {
    cardWidth = CARD_WIDTH,
    quietCardWidth = QUIET_CARD_WIDTH,
    gap = CARD_GAP,
    pad = TRACK_PAD,
    priorityIds,
    quietIds,
    obstacles = [],
  } = options;
  const maxRows = Math.max(1, options.maxRows ?? Number.POSITIVE_INFINITY);
  const capped = Number.isFinite(maxRows);
  const widthOf = (id: number) => (quietIds?.has(id) ? Math.min(quietCardWidth, cardWidth) : cardWidth);
  const scale = { pxPerYear: options.pxPerYear, axisStartYear: options.axisStartYear, pad };

  const placed = films
    .map((film) => ({ film, x: xForDate(scale, film.releaseDate) }))
    .sort((a, b) => a.x - b.x || a.film.id - b.film.id);

  const priority = (id: number) => priorityIds?.has(id) === true;
  const crossed = (p: { film: F; x: number }) =>
    !priority(p.film.id) && isCrossed(p.film.id, p.x, obstacles, widthOf(p.film.id)) ? 1 : 0;
  const order = capped
    ? [...placed].sort(
        (a, b) =>
          Number(!priority(a.film.id)) - Number(!priority(b.film.id)) ||
          crossed(a) - crossed(b) ||
          (b.film.voteCount ?? 0) - (a.film.voteCount ?? 0) ||
          a.x - b.x ||
          a.film.id - b.film.id,
      )
    : [...placed.filter((p) => priority(p.film.id)), ...placed.filter((p) => !priority(p.film.id))];

  // Centre and width of every card in each row. Two cards are `gap` apart when their centres are
  // half of each width plus the gap apart (cardWidth + gap for two cards of the full width).
  const rows: { x: number; width: number }[][] = [];
  const rowOf = new Map<number, number>();
  for (const { film, x } of order) {
    const limit = priority(film.id) && !options.capPriority ? Number.POSITIVE_INFINITY : maxRows;
    const width = widthOf(film.id);
    let row = rows.findIndex(
      (cards, i) => i < limit && cards.every((other) => Math.abs(other.x - x) >= (other.width + width) / 2 + gap),
    );
    if (row === -1 && rows.length < limit) {
      row = rows.length;
      rows.push([]);
    }
    if (row === -1) {
      rowOf.set(film.id, OVERFLOW_ROW);
      continue;
    }
    rows[row].push({ x, width });
    rowOf.set(film.id, row);
  }

  return placed.map(({ film, x }) => {
    const row = rowOf.get(film.id) ?? 0;
    return { film, x, row, overflow: row === OVERFLOW_ROW };
  });
}

/** Rows of poster cards actually used (at least 1); films without a card take no room. */
export function rowCount(packed: readonly { row: number; overflow?: boolean }[]): number {
  return packed.reduce((max, p) => (p.overflow ? max : Math.max(max, p.row + 1)), 1);
}

/** How many films of a packed lane have no poster card: the ones that are only a node on the line. */
export function overflowCount(packed: readonly { overflow?: boolean }[]): number {
  return packed.reduce((n, p) => (p.overflow ? n + 1 : n), 0);
}

/**
 * Hit-area width per node, by film id: DOT_HIT_SIZE, narrowed (down to DOT_HIT_MIN) so that
 * neighbouring nodes on the line never overlap. Every film of a lane has a node, so pass
 * them all, in x order.
 *
 * `hitScale` is for a track that is drawn smaller than it is laid out (the pair embed, see `PairEmbed`: `1 / fit`): the two sizes are multiplied by it (never under 1), so that a
 * node's hit area is as wide on the screen as it is on the page. It is the sizes that are scaled, not the result, so that the squeeze is the page's own, on the screen: neighbours
 * never overlap where their drawn gap is at least DOT_HIT_MIN, and where it is less the floor holds (and they overlap) as it does on the page.
 */
export function nodeHitWidths(items: readonly { film: { id: number }; x: number }[], hitScale = 1): Map<number, number> {
  const scale = Number.isFinite(hitScale) && hitScale > 1 ? hitScale : 1;
  const widest = DOT_HIT_SIZE * scale;
  const narrowest = DOT_HIT_MIN * scale;
  const widths = new Map<number, number>();
  items.forEach((item, i) => {
    const before = i > 0 ? item.x - items[i - 1].x : Number.POSITIVE_INFINITY;
    const after = i < items.length - 1 ? items[i + 1].x - item.x : Number.POSITIVE_INFINITY;
    widths.set(item.film.id, Math.max(narrowest, Math.min(widest, before, after)));
  });
  return widths;
}

/** A film of a lane, as far as the connection rules go: which film it is and when it comes out. */
export interface ConnectableFilm {
  id: number;
  releaseDate: string;
}

/**
 * Ids of the released films that more than one lane shows (what each of those lanes gives a card
 * first). A film that is not out on `today` is never in it, however many lanes list it.
 */
export function sharedAcrossLanes(lanes: readonly { films: readonly ConnectableFilm[] }[], today: string): Set<number> {
  const seen = new Set<number>();
  const shared = new Set<number>();
  for (const lane of lanes) {
    const released = lane.films.filter((film) => isReleased(film.releaseDate, today));
    for (const id of new Set(released.map((film) => film.id))) {
      if (seen.has(id)) shared.add(id);
      else seen.add(id);
    }
  }
  return shared;
}

/**
 * Ids of the films whose card is "quiet": smaller and fainter, so that the connected films stand
 * out. That is every film that only one lane shows, but only when two or more lanes are on screen
 * and at least one film is shared (by any pair of lanes, with 3+ of them); otherwise there is
 * nothing to stand out from and every card keeps its full size. It is exactly the set of films
 * `buildConnectors` draws no line for, which includes every film that is not out yet: an announced
 * film is quiet like any other unconnected one while something else is connected, and it does not
 * count as a connection, so a pair whose only shared film is unreleased has nothing quiet at all.
 */
export function quietFilmIds(lanes: readonly { films: readonly ConnectableFilm[] }[], today: string): Set<number> {
  const quiet = new Set<number>();
  if (lanes.length < 2) return quiet;
  const shared = sharedAcrossLanes(lanes, today);
  if (shared.size === 0) return quiet;
  for (const lane of lanes) {
    for (const film of lane.films) if (!shared.has(film.id)) quiet.add(film.id);
  }
  return quiet;
}

/**
 * For each lane, the connector lines that run through its poster rows: those of released films
 * shown in two or more lanes. A line goes from node to node, down the page, and each node is at
 * the bottom of its lane: the line leaves the first lane's node below that lane's rows and runs
 * through the rows of every later lane up to the last one, whose rows it crosses on its way to
 * that lane's node. The first lane is never crossed.
 */
export function laneObstacles(
  lanes: readonly { films: readonly PackableFilm[] }[],
  options: Pick<PackOptions, "pxPerYear" | "axisStartYear" | "pad">,
  today: string,
): Obstacle[][] {
  const scale = { pxPerYear: options.pxPerYear, axisStartYear: options.axisStartYear, pad: options.pad ?? TRACK_PAD };
  const shownIn = new Map<number, { first: number; last: number; x: number }>();
  lanes.forEach((lane, index) => {
    for (const film of lane.films) {
      if (!isReleased(film.releaseDate, today)) continue;
      const seen = shownIn.get(film.id);
      if (seen) seen.last = index;
      else shownIn.set(film.id, { first: index, last: index, x: xForDate(scale, film.releaseDate) });
    }
  });
  return lanes.map((_, index) =>
    [...shownIn]
      .filter(([, s]) => s.first < index && index <= s.last)
      .map(([filmId, s]) => ({ filmId, x: s.x }))
      .sort((a, b) => a.x - b.x || a.filmId - b.filmId),
  );
}

/**
 * How the lanes of a track are packed, and what the row cap leaves without a poster. `trackLanes` are the lanes the track draws (the
 * people's, or the one lane of the combined track), `lanes` the people's lanes (what decides which films are quiet), `priorityIds` the
 * films every lane that shows them keeps a card for, and `base` the scale. Returns the pack options of a lane (the one place the options
 * are put together, so a repack without the cap uses exactly the capped pack's) and the lanes packed with `rowCap.rows` rows (`DEFAULT_MAX_ROWS` unless a frame has less room; `strict`: the films shared by several lanes are held to it too),
 * whose overflow is what "Show all films" gives a poster. The timeline and the Depth view's poster cap both come from here.
 */
export function packTrackLanes<F extends PackableFilm>(
  trackLanes: readonly { films: readonly F[] }[],
  lanes: readonly { films: readonly ConnectableFilm[] }[],
  priorityIds: ReadonlySet<number>,
  base: Pick<PackOptions, "pxPerYear" | "axisStartYear" | "pad">,
  today: string,
  rowCap: { rows: number; strict: boolean } = { rows: DEFAULT_MAX_ROWS, strict: false },
): { quietIds: Set<number>; optionsFor: (index: number) => PackOptions; capped: PackedFilm<F>[][] } {
  // While something is connected, the films that are not get a smaller card (and so pack tighter).
  // Always the people's lanes: the combined track is one lane, and cannot tell what is shared.
  const quietIds = quietFilmIds(lanes, today);
  // Connector lines run through the poster rows of the lanes below their first node.
  const obstacles = laneObstacles(trackLanes, base, today);
  const optionsFor = (index: number): PackOptions => ({ ...base, priorityIds, quietIds, obstacles: obstacles[index] });
  const capped = trackLanes.map((lane, index) => packFilms(lane.films, { ...optionsFor(index), maxRows: rowCap.rows, capPriority: rowCap.strict }));
  return { quietIds, optionsFor, capped };
}

// ---- Lane geometry ---------------------------------------------------------

/**
 * Height of a lane with `rows` rows of poster cards (at least one): the first row stands
 * CARD_FROM_BOTTOM above the bottom of the lane, the rows are ROW_GAP apart, and LANE_PAD_TOP is left above the highest.
 */
export function laneHeight(rows: number): number {
  const n = Math.max(1, rows);
  return CARD_FROM_BOTTOM + n * CARD_HEIGHT + (n - 1) * ROW_GAP + LANE_PAD_TOP;
}

/**
 * y of a card's top edge, from the top of its lane, for a lane of `height` (see `laneHeight`). Row 0
 * sits just above the line, its caption ending LINE_TO_CARD short of it, and the other rows stack
 * upward, ROW_GAP apart; the highest row ends LANE_PAD_TOP from the top of the lane.
 */
export function cardTopInLane(row: number, height: number): number {
  return height - CARD_FROM_BOTTOM - CARD_HEIGHT - row * (CARD_HEIGHT + ROW_GAP);
}

/** y of a lane's line (every node's centre), from the top of a lane of `height`. */
export function lineYInLane(height: number): number {
  return height - LINE_FROM_BOTTOM;
}

export interface LaneBox {
  top: number;
  height: number;
  /** Baseline within the lane, when the layout supplies its own padding. */
  lineY?: number;
}

/** The height of the track of a frame in a post with `rows` rows of cards: its one lane and the year axis, at full size (the frame scales it down when it has less room). */
export function embedTrackHeight(rows: number): number {
  return laneHeight(rows) + AXIS_HEIGHT;
}

/** The rows a frame draws with `room` px for the track (under its bar and over its bottom inset): the most, up to `EMBED_MAX_ROWS`, that fit at full size; one when none does (it is then scaled down to fit). */
export function embedRowsFor(room: number): number {
  for (let rows = EMBED_MAX_ROWS; rows > 1; rows--) if (room >= embedTrackHeight(rows)) return rows;
  return 1;
}

/** Lanes stacked top to bottom, from y = 0. */
export function stackLanes(rowCounts: number[]): LaneBox[] {
  let top = 0;
  return rowCounts.map((rows) => {
    const box = { top, height: laneHeight(rows) };
    top += box.height;
    return box;
  });
}

/** y of the line (every node's centre) of the lane in `box`, from the top of the first lane. */
export function nodeY(box: LaneBox): number {
  return box.top + (box.lineY ?? lineYInLane(box.height));
}

export function totalHeight(boxes: LaneBox[]): number {
  const last = boxes[boxes.length - 1];
  return last ? last.top + last.height : 0;
}

// ---- Deck lanes ------------------------------------------------------------
//
// A deck lane has one poster row. Every film keeps a poster; dense clusters overlap like a hand of cards, the best-known
// on top. Up to three lanes share the viewport; further lanes continue below it in the overall timeline scroller.
// A generously padded label can grow the minimum on short screens. A deck card has no caption: the
// film is named by its hover card, and its node on the lane's line is the precise way to reach a film buried in the deck.

/** Matching top/bottom breathing room for each lane, also used by the person label. */
export const DECK_LANE_PADDING = 24;
/** One full-size poster row, with room for the label; short screens scroll rather than compressing the content. */
export const DECK_LANE_HEIGHT = 176;
/** Do not turn surplus viewport height into large empty gaps above every poster row. Labels may still require more room. */
export const DECK_LANE_MAX_HEIGHT = 208;
/** Four or more profiles continue below the viewport instead of shrinking every lane to fit. */
export const DECK_FITTED_LANES = 3;
/** The one poster row stands above the baseline. Spare room stays above the posters. */
export function deckCardTop(height: number): number {
  return height - DECK_LANE_PADDING - LINE_TO_CARD - POSTER_HEIGHT;
}
/** Stacking levels the posters of unconnected films share, under the connector lines (see `deckLevels`). */
export const DECK_LEVELS = 14;

/** Every film stays a poster in the same row, at its exact release position, even when posters overlap. */
export function deckFilms<F extends PackableFilm>(films: readonly F[], options: Pick<PackOptions, "pxPerYear" | "axisStartYear" | "pad">): PackedFilm<F>[] {
  const scale = { pxPerYear: options.pxPerYear, axisStartYear: options.axisStartYear, pad: options.pad ?? TRACK_PAD };
  return films
    .map((film) => ({ film, x: xForDate(scale, film.releaseDate), row: 0, overflow: false }))
    .sort((a, b) => a.x - b.x || a.film.id - b.film.id);
}

/**
 * Which poster is over which in a deck lane, by film id: a level from 1 (the bottom of the deck) to `DECK_LEVELS` (the
 * top), by vote count, so the best-known film of a pile is the one in full view. The levels are few because the posters
 * of unconnected films sit under the connector lines; films with equal levels fall back to their order on the track.
 */
export function deckLevels(items: readonly { film: PackableFilm }[]): Map<number, number> {
  const ranked = [...items].sort((a, b) => (a.film.voteCount ?? 0) - (b.film.voteCount ?? 0) || b.film.id - a.film.id);
  const levels = new Map<number, number>();
  ranked.forEach((item, index) => {
    levels.set(item.film.id, 1 + Math.floor((index * DECK_LEVELS) / Math.max(1, ranked.length)));
  });
  return levels;
}

/** Fit up to three compact lanes, with bounded spare space; extra profiles or shorter screens scroll as one track. */
export function stackDeckLanes(count: number, availableHeight = 0, labelHeight = 0): LaneBox[] {
  const share = availableHeight / Math.max(1, Math.min(count, DECK_FITTED_LANES));
  const height = Math.max(DECK_LANE_HEIGHT, labelHeight, Math.min(DECK_LANE_MAX_HEIGHT, share));
  const lineY = height - DECK_LANE_PADDING;
  return Array.from({ length: count }, (_, index) => ({ top: index * height, height, lineY }));
}

// ---- Connectors ------------------------------------------------------------

export interface ConnectorLane {
  box: LaneBox;
  /** The lane's films, each a node on the lane's line. */
  items: readonly { film: ConnectableFilm; x: number }[];
}

export interface Connector {
  filmId: number;
  x: number;
  /** y of the node in the first lane that shows the film. */
  y1: number;
  /** y of the node in the last lane that shows the film. */
  y2: number;
  fromLane: number;
  toLane: number;
  /** Every lane that shows the film, ascending (the line passes through the nodes of the ones between). */
  lanes: number[];
  /** "all" when every lane has the film, "some" for a subset (3+ lanes only). */
  kind: "all" | "some";
  /** Palette slot of a "some" connector (see `connectionSlot`); null for "all", which is green. */
  slot: number | null;
}

/**
 * For each released film id, the indexes (ascending) of the lanes that show it (every film is a
 * node on its lane's line). Films that are not out on `today` are left out: they belong to no
 * connection, so they have no entry here.
 */
export function filmMembership(
  lanes: readonly { items: readonly { film: ConnectableFilm }[] }[],
  today: string,
): Map<number, number[]> {
  const membership = new Map<number, number[]>();
  lanes.forEach((lane, index) => {
    for (const { film } of lane.items) {
      if (!isReleased(film.releaseDate, today)) continue;
      const list = membership.get(film.id);
      if (list) {
        if (list[list.length - 1] !== index) list.push(index);
      } else membership.set(film.id, [index]);
    }
  });
  return membership;
}

/**
 * One continuous vertical line per released film shown in two or more lanes, from its node in the
 * first of those lanes to its node in the last (so it passes through the nodes of the lanes
 * between). Coordinates are relative to the top of the first lane. A film that is not out on
 * `today` gets no line.
 *
 * Each lane's own poster of the film is above its node, so the line comes down through it. The posters
 * of shared films are drawn over the lines, so the line passes behind its own poster (and behind the
 * poster of any other shared film) and shows again between the caption and the node. It is drawn over
 * the posters of films that are not shared.
 */
export function buildConnectors(lanes: readonly ConnectorLane[], today: string): Connector[] {
  const connectors: Connector[] = [];

  for (const [filmId, laneIndexes] of filmMembership(lanes, today)) {
    if (laneIndexes.length < 2) continue;
    const fromLane = laneIndexes[0];
    const toLane = laneIndexes[laneIndexes.length - 1];

    connectors.push({
      filmId,
      x: lanes[fromLane].items.find((item) => item.film.id === filmId)!.x,
      y1: nodeY(lanes[fromLane].box),
      y2: nodeY(lanes[toLane].box),
      fromLane,
      toLane,
      lanes: laneIndexes,
      kind: laneIndexes.length === lanes.length ? "all" : "some",
      slot: connectionSlot(laneIndexes, lanes.length),
    });
  }

  return connectors.sort((a, b) => a.x - b.x || a.filmId - b.filmId);
}

// ---- Zoom and scroll -------------------------------------------------------

export const ZOOM_STEPS = [24, 32, 40, 56, 72, 96, 128, 160, 200] as const;
export const DEFAULT_ZOOM = 72;
export const MIN_ZOOM = ZOOM_STEPS[0];
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

/** The next zoom step in the given direction; stays put at either end. */
export function nextZoom(current: number, direction: "in" | "out"): number {
  if (direction === "in") return ZOOM_STEPS.find((step) => step > current) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((step) => step < current) ?? MIN_ZOOM;
}

/** How far (0 to 1, in proportion) a pinch has to go towards the next zoom step before the track takes it. */
const PINCH_COMMIT = 0.6;

/**
 * The zoom step a pinch is at: `current` is the step on screen and `target` the zoom the fingers ask for (the step the pinch
 * began on times how far they have spread). The track only has ZOOM_STEPS, so it snaps: it moves on to the next step once the
 * fingers are 60% of the way there (in proportion), as many steps as they have gone, and so goes back only once they are 60% of
 * the way back. Between the two nothing changes, and fingers that waver at a boundary do not flip the track back and forth.
 */
export function pinchZoomStep(current: number, target: number): number {
  let index = ZOOM_STEPS.reduce((best, step, at) => (Math.abs(step - current) < Math.abs(ZOOM_STEPS[best] - current) ? at : best), 0);
  if (!(target > 0)) return ZOOM_STEPS[index];
  const reached = (to: number) => Math.log(target / ZOOM_STEPS[index]) / Math.log(to / ZOOM_STEPS[index]) >= PINCH_COMMIT;
  while (index < ZOOM_STEPS.length - 1 && reached(ZOOM_STEPS[index + 1])) index++;
  while (index > 0 && reached(ZOOM_STEPS[index - 1])) index--;
  return ZOOM_STEPS[index];
}

/**
 * The zoom step a link to a period opens at: the nearest of ZOOM_STEPS (in proportion) to the
 * zoom at which the period's years just fill `viewportTrackWidth`, never one that would spill
 * more than 10% of the period past the right edge, and never below MIN_ZOOM. `to` counts as a
 * whole year, since films of its last month are on the axis too.
 */
export function zoomForPeriod(period: { from: number; to: number }, viewportTrackWidth: number): number {
  const years = Math.max(1, period.to - period.from + 1);
  const ideal = Math.max(1, viewportTrackWidth - 2 * TRACK_PAD) / years;
  const fitting = ZOOM_STEPS.filter((step) => step <= ideal * 1.1);
  if (fitting.length === 0) return MIN_ZOOM;
  const nearest = (a: number, b: number) => Math.abs(Math.log(a / ideal)) - Math.abs(Math.log(b / ideal));
  return [...fitting].sort(nearest)[0];
}

/** The scrollLeft that puts the start of year `from` at the left edge of the visible track, with room for the edge cards. */
export function scrollLeftForYearStart(from: number, scale: Pick<Scale, "pxPerYear" | "axisStartYear" | "pad">): number {
  return Math.max(0, Math.round(xForYear(scale, from) - TRACK_PAD));
}

/**
 * Where the first collaboration is on the track (the x of its card's centre), or null when there is none: the earliest of the films that `sharedIds` names
 * (see `sharedAcrossLanes`; on the combined track, the films everyone made) among the lanes' placed films. It is where the Timeline opens.
 */
export function firstCollaborationX(lanes: readonly (readonly { film: { id: number }; x: number }[])[], sharedIds: ReadonlySet<number>): number | null {
  let first: number | null = null;
  for (const items of lanes) {
    for (const item of items) {
      if (sharedIds.has(item.film.id) && (first === null || item.x < first)) first = item.x;
    }
  }
  return first;
}

/**
 * How far in from the left edge of the visible track the Timeline opens with the first collaboration's card: one card's width, so that a sliver of the films before it
 * shows to the left and the card is not read as the start of the track, flush against the screen's edge.
 */
export const OPENING_BUFFER = CARD_WIDTH;

/**
 * The scrollLeft that opens the Timeline on the card centred on track `x` (the first collaboration's): its left edge is `OPENING_BUFFER` in from the left edge of the
 * visible track. Never before the track's start (0): a first collaboration that is within that of the start (or the start itself) opens at the start, with less than
 * the buffer to its left, since there is nothing further left to show. The browser holds the other end, at the end of the track, when the scroll is set.
 */
export function scrollLeftForCardStart(x: number): number {
  return Math.max(0, Math.round(x - CARD_WIDTH / 2 - OPENING_BUFFER));
}

/** Fractional year under the centre of the visible track area. */
export function centerYear(scrollLeft: number, viewportTrackWidth: number, scale: Scale): number {
  const trackX = scrollLeft + viewportTrackWidth / 2;
  return scale.axisStartYear + (trackX - scale.pad) / scale.pxPerYear;
}

/** Inverse of `centerYear`: the scrollLeft that puts `year` at the centre. May be negative or past the end; the browser clamps it. */
export function scrollLeftForCenter(year: number, viewportTrackWidth: number, scale: Scale): number {
  return xForYear(scale, year) - viewportTrackWidth / 2;
}
