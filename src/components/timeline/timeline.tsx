"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";
import { usePersonPalette } from "@/components/person-palette";
import { combineLanes, combinedMinimapFilms, describeCombined } from "@/lib/combined-track";
import { connectionKey, connectionLegend, slotColor } from "@/lib/connections";
import { filmsTogether, togetherSummary } from "@/lib/face-off";
import { filmCardContent } from "@/lib/film-credits";
import { filmCountLabel, joinNames } from "@/lib/format";
import { tmdbImage } from "@/lib/images";
import { outsidePeriodIds, type Period, type YearSpan } from "@/lib/period";
import { laneSummary, peopleHref, removePersonHref, type PersonRef } from "@/lib/lanes";
import { laneScrollTop, mostVisibleLane } from "@/lib/lane-dock";
import { separateMinimapFilms } from "@/lib/minimap-films";
import { personColor, personGlow, personSlots, type PersonTint } from "@/lib/person-colors";
import { isReleased } from "@/lib/released";
import { MINOR_TOGGLE_LABEL } from "@/lib/roles";
import { nodeOnlyIds, rovingIndex, tabStopId } from "@/lib/roving";
import { shortName } from "@/lib/short-name";
import {
  AXIS_HEIGHT,
  CARD_WIDTH,
  DECK_CARD_TOP,
  DEFAULT_ZOOM,
  POSTER_HEIGHT,
  deckFilms,
  deckLevels,
  quietFilmIds,
  stackDeckLanes,
  LANE_PAD_TOP,
  DOT_HIT_SIZE,
  MAX_ZOOM,
  MIN_ZOOM,
  axisRange,
  axisTicks,
  buildConnectors,
  cardTopInLane,
  cardWidthOf,
  centerYear,
  filmMembership,
  lineYInLane,
  makeScale,
  nextZoom,
  nodeHitWidths,
  nodeY,
  overflowCount,
  packFilms,
  packTrackLanes,
  rowCount,
  firstCollaborationX,
  scrollLeftForCardStart,
  scrollLeftForCenter,
  scrollLeftForYearStart,
  sharedAcrossLanes,
  stackLanes,
  totalHeight,
  trackWidth,
  xForYear,
  zoomForPeriod,
  type PackedFilm,
} from "@/lib/timeline-layout";
import type { Film, PersonSummary } from "@/lib/types";
import { cn } from "./cn";
import { ConnectionLegend } from "./connection-legend";
import { FilmCard, type CardTone } from "./film-card";
import { FilmDot, LIT_GLOW, MADE_TOGETHER_WHITE } from "./film-dot";
import { FilmNode } from "./film-node";
import { FilmPopover, useFilmPopover, type PopoverTarget } from "./film-popover";
import { LaneAvatars } from "./lane-avatars";
import { LaneHeader } from "./lane-header";
import { MinimapBar } from "./minimap";
import type { OpenPerson } from "@/lib/side-panel";
import { isSenderPeriod } from "./use-period";
import { scrollBehavior } from "./scroll-behavior";
import { useDragPan } from "./use-drag-pan";
import { YearTick } from "./year-tick";

export interface LaneData {
  person: PersonSummary;
  /** Films to show, already filtered for the minor toggle. */
  films: Film[];
  /** Ids of the films left out because they are minor (empty while the toggle is on). */
  hiddenMinorIds: readonly number[];
}

/** What the page can ask of the timeline from outside. */
export interface TimelineHandle {
  /**
   * Call before the people or credit preferences change the axis: the year in the middle
   * of the view stays in the middle.
   */
  rememberCenter: () => void;
  /** The track's scroller (null until it is mounted): what the pair hero watches to collapse, and what a wheel over its band is passed on to. */
  getScroller: () => HTMLElement | null;
  /**
   * Scrolls the track so that the film is in the middle (smoothly unless the visitor asked for less motion), and returns its card, or its node when
   * it has no card, for the caller to focus; null when the film is not on the track (its person's eye is off) and nothing moved.
   */
  revealFilm: (filmId: number) => HTMLElement | null;
}

interface TimelineProps {
  /**
   * Whether the timeline is on screen (its tab is selected). A hidden timeline has no size, so
   * it cannot place its scroll position: it does so when it is first shown, and puts it back
   * (the browser forgets it of a hidden element) every time it is shown again.
   */
  active: boolean;
  ref?: Ref<TimelineHandle>;
  /** One lane per person to draw (the visible people). */
  lanes: LaneData[];
  /** Draw the lanes as one track instead of one lane each. */
  combined?: boolean;
  /**
   * A face-off (see `lib/face-off`): the id of the person who worked with each of the other two, whose lane the caller has put between theirs (`faceOffOrder`).
   * The films the hub made with a side are then in that side's colour, on the lines, the nodes, the posters' rings and the legend, each side's header says what
   * it made with the hub, and the hub's line carries the years of each collaboration. Null (the default) for any other page.
   */
  hubId?: number | null;
  /** Shared with both layouts and the table's settings gear: give every film a poster. */
  showAll: boolean;
  /**
   * Everyone on the page, in URL order: the remove links, and their palette slots (see
   * `personSlots`), which colour the combined track and, in the separate layout, each lane's films
   * and the minimap. A one-person page has no colours to tell apart.
   */
  people: PersonRef[];
  includeMinor: boolean;
  /**
   * yyyy-mm-dd (UTC), the one date the page computed on the server: a film released after it is
   * upcoming (see `isReleased`) and never connects. It is a prop, never read from the clock here,
   * because it changes the layout and the server and the browser must draw the same one.
   */
  today: string;
  selectedId: number | null;
  onSelect: (id: number, trigger: HTMLElement) => void;
  /** A lane header's More button was pressed (a page without the people column): open the person's details. */
  onOpenPerson: OpenPerson;
  /**
   * The period in the page's URL (`?from=1978&to=1993`), already resolved against the films: the years of a link
   * someone shared, or the ones chosen in the Share menu's Period selects. Films outside it are dimmed. A period that
   * came with the link is also opened on: once the timeline is on screen it zooms to the nearest step that fits it and
   * scrolls to its first year (a period that appears later, as the address bar is read after hydration, is applied the
   * same way). One chosen in the Share menu is not scrolled to: it only dims, and the view stays where it is. Null
   * shows the usual start.
   */
  period?: Period | null;
  /** First and last year of the films a period is cut from. Only the minimap's brush uses it (parked, see `MINIMAP_BRUSH_ENABLED`). Null: no brush. */
  periodSpan?: YearSpan | null;
  /** The year of each film the preview card shows, for the brush's live film count (parked, see `MINIMAP_BRUSH_ENABLED`). */
  periodYears?: readonly number[];
  /** Writes the period the minimap's brush ends on (null: none). The brush is parked behind `MINIMAP_BRUSH_ENABLED`, so nothing calls it for now; see `useUrlPeriod`. */
  onPeriodChange?: (next: Period | null) => void;
  /**
   * The timeline as a frame in a post on X draws it (the pair embed, see `PairEmbed`): the same track, cards, nodes and hover card, without what a small
   * frame has no room or use for: no lane headers (the frame's bar names the people), no connection legend, no minimap bar with the zoom, and no film
   * panel to open. A pressed film shows its hover card (a touch screen has no hover) instead of opening the panel, and that card asks for no metrics: a
   * frame is sandboxed and makes no request. The caller sets `--bar-h` (the room above the track, 0 under a bar of its own).
   *
   * A frame never scrolls up or down (that gesture belongs to the feed that holds it): the track is `embedRows` rows of cards over the year axis, `embedTrackHeight(embedRows)`
   * tall, and the caller scales the whole of it to the room it has; the scroller pans sideways only (drag, a sideways wheel or a swipe;
   * an up or down wheel or swipe is left for the page), and has no scrollbar.
   */
  embed?: boolean;
  /** An `embed`'s rows of poster cards, however many films there are (the films past them are nodes): one, unless the caller has room for more (`embedRowsFor`). */
  embedRows?: number;
  /**
   * An `embed`'s node hit areas, as a multiple of the page's (`DOT_HIT_SIZE`, `DOT_HIT_MIN`; see `nodeHitWidths`): the caller draws the whole track smaller to fit its frame, which
   * shrinks a node's hit area with it, so it passes `1 / fit` and a node keeps its size on the screen. Never under 1; 1 where the track is drawn at its own size. Not used outside an `embed`.
   */
  hitScale?: number;
}

/** How long the lane a top-bar avatar jumped to keeps its highlight ring. */
const HIGHLIGHT_MS = 1000;
/** Quiet time after the last scroll event before an avatar jump counts as finished. */
const SETTLE_MS = 160;

const buttonClass =
  "inline-flex size-9 items-center justify-center rounded-md border border-border bg-surface text-strong hover:border-muted disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border";

/** Stands for the one track of the combined timeline where a lane's person goes. */
const COMBINED_PERSON: PersonSummary = {
  id: 0,
  name: "Everyone",
  profilePath: null,
  knownFor: null,
  birthday: null,
  deathday: null,
  biography: null,
};

/** Opacity of the connections the legend is not pointing at. */
const DIMMED = 0.2;

/** The ring and the faint tint over the lane just jumped to, in its person's colour (`color`, a CSS colour): what `bg-lit/5 ring-2 ring-inset ring-lit` is in green. */
function highlightLaneStyle(color: string) {
  return { backgroundColor: `color-mix(in srgb, ${color} 5%, transparent)`, boxShadow: `inset 0 0 0 2px ${color}` };
}

/** The element of a delegated pointer or focus event that stands for a film (a card or a node), if any. */
function filmElement(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>("[data-film]") : null;
}

function popoverTargetOf(element: HTMLElement): PopoverTarget {
  return {
    trigger: element,
    filmId: Number(element.dataset.film),
    laneIndex: Number(element.dataset.lane),
  };
}

/** Whether the browser would draw a focus ring on the element: keyboard focus, not a mouse click. */
function focusIsVisible(element: HTMLElement): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}

/** Row 1 starts clear of the page bar, with a little room: the bar's bottom edge and 10px, less the lane's own 18px. The lane header's content sticks there too. */
const TRACK_TOP = `calc(0.75rem + var(--bar-h) + 0.625rem - ${LANE_PAD_TOP}px)`;

/**
 * The poster of the film a deck lane's visitor is pointing at (or has focused, or opened), drawn in full over the deck. It is not the card itself, and takes no
 * pointer: the card stays where it is in the pile, so moving the pointer across a pile reaches each card's visible edge in turn, each one rising as it is passed.
 */
function DeckLift({ film, x, ring }: { film: Film; x: number; ring: string }) {
  const src = tmdbImage(film.posterPath, "w185");
  return (
    <div
      aria-hidden
      data-deck-lift={film.id}
      className="pointer-events-none absolute z-[18] overflow-hidden rounded-[4px] bg-surface motion-safe:transition-transform"
      style={{
        left: x - CARD_WIDTH / 2,
        top: DECK_CARD_TOP,
        width: CARD_WIDTH,
        height: POSTER_HEIGHT,
        transform: "translateY(-6px) scale(1.06)",
        transformOrigin: "bottom center",
        boxShadow: `0 0 0 2px ${ring}, 0 8px 20px rgb(0 0 0 / 0.6)`,
      }}
    >
      {src ? (
        <img src={src} alt="" width={CARD_WIDTH} height={POSTER_HEIGHT} draggable={false} className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center p-1.5 text-center text-[10px] font-medium leading-tight text-muted">
          <span className="line-clamp-5 break-words">{film.title}</span>
        </span>
      )}
    </div>
  );
}

export function Timeline({
  active,
  ref,
  lanes,
  combined = false,
  hubId = null,
  showAll,
  people,
  includeMinor,
  today,
  selectedId,
  onSelect,
  onOpenPerson,
  period = null,
  periodSpan = null,
  periodYears = [],
  onPeriodChange,
  embed = false,
  embedRows = 1,
  hitScale = 1,
}: TimelineProps) {
  const [pxPerYear, setPxPerYear] = useState(DEFAULT_ZOOM);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [edges, setEdges] = useState({ left: false, right: true });
  // The one card-less node per lane (by lane index) that is a tab stop: the one last focused.
  const [tabStops, setTabStops] = useState<Readonly<Record<number, number>>>({});
  // The kind of connection (a legend chip's key) the lines emphasise: hovered or focused, or pressed to keep.
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  // Lane most in view (green ring on its top-bar avatar) and the lane just jumped to (ring on the lane).
  const [activeLane, setActiveLane] = useState(0);
  const [highlightLane, setHighlightLane] = useState<number | null>(null);

  const scrollerId = useId();
  const popoverId = useId();
  const { target: popoverTarget, show: showPopover, hide: hidePopover } = useFilmPopover();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const cornerRef = useRef<HTMLDivElement>(null);
  // Click-and-drag on the empty surface pans the scroller; starting one closes the hover card.
  const { isPanning } = useDragPan(scrollerRef, hidePopover, embed ? { axis: "x" } : undefined);
  const pendingCenter = useRef<number | null>(null);
  /** A period link's first year and the zoom it needs: scrolled to once that zoom is the one on screen. */
  const pendingStart = useRef<{ from: number; zoom: number } | null>(null);
  /** The period (as "from-to") the timeline last opened on, so each one is applied once. */
  const appliedPeriod = useRef<string | null>(null);
  const didInitialScroll = useRef(false);
  const wasActive = useRef(false);
  /** Where the scroller was last seen on screen: a hidden scroller reads (and forgets) zero. */
  const lastSeen = useRef<{ left: number; top: number; viewport: number } | null>(null);
  const scrollFrame = useRef(0);
  const highlightTimer = useRef<number | undefined>(undefined);
  const settleTimer = useRef<number | undefined>(undefined);
  const hoverElement = useRef<HTMLElement | null>(null);
  /**
   * An avatar jump keeps its lane "active" even if the scroller cannot scroll far enough to make
   * it the most visible one (the last lanes), until the visitor scrolls somewhere else.
   */
  const jump = useRef<{ lane: number; settledTop: number | null } | null>(null);

  // Combined: every visible person's films merged into the one lane the track draws; `lanes` stays
  // the people (the hover card has a row for each of them).
  const isCombined = combined;
  const slots = useMemo(() => personSlots(people), [people]);
  const entries = useMemo(
    () => (isCombined ? combineLanes(lanes, slots, today) : []),
    [isCombined, lanes, slots, today],
  );
  const trackLanes: LaneData[] = useMemo(
    () =>
      isCombined
        ? [
            {
              person: COMBINED_PERSON,
              films: entries.map((entry) => entry.film),
              // The same film is hidden once, however many of the people list it.
              hiddenMinorIds: [...new Set(lanes.flatMap((lane) => lane.hiddenMinorIds))],
            },
          ]
        : lanes,
    [entries, isCombined, lanes],
  );

  // Several people, each in a lane of their own: deck lanes, one poster high (see `deckFilms`). One person's page keeps its rows of captioned cards.
  const deck = !isCombined && !embed && people.length > 1;
  const multi = lanes.length > 1;
  /** The page is about one person (even with only one lane shown): their lane header is pinned under the page bar and leaves the biography to the masthead, see `LaneHeader`. */
  const soloPage = people.length === 1;
  // Person colours: on a page of several people, whatever number of them is visible.
  const colored = people.length > 1;
  const palette = usePersonPalette() !== null;
  // Films outside the period the page was opened on or the brush chose: shared or not, their cards, connectors and nodes fade.
  const outsideIds = useMemo(() => outsidePeriodIds(lanes.flatMap((lane) => lane.films), period), [lanes, period]);

  const layout = useMemo(() => {
    const years = trackLanes.flatMap((lane) => lane.films.map((film) => film.year));
    const range = axisRange(years, Number(today.slice(0, 4)));
    const scale = makeScale(range, pxPerYear);
    const base = { pxPerYear, axisStartYear: scale.axisStartYear };
    const common = { scale, ticks: axisTicks(scale), width: trackWidth(scale) };

    // A film shown in two or more lanes gets its own poster in each of them, placed first (ahead
    // of the row cap) so it keeps a card, on the lowest row it can have, in every lane that has it.
    // Only released films connect: an announced film both lanes list is an ordinary upcoming poster in each.
    // On the combined track the films everyone visible made are the ones placed first.
    const priorityIds = isCombined
      ? new Set(entries.filter((entry) => entry.shared).map((entry) => entry.film.id))
      : sharedAcrossLanes(trackLanes, today);
    // The row cap's packing (the Depth view's poster cap is the same function, at this default zoom), and the options to repack without it.
    // A deck lane has one row and a poster for every film in it, so there is nothing to pack or to cap: "Show all films" changes nothing there.
    const { quietIds, optionsFor, capped } = deck
      ? { quietIds: quietFilmIds(lanes, today), optionsFor: null, capped: trackLanes.map((lane) => deckFilms(lane.films, base)) }
      : packTrackLanes(trackLanes, lanes, priorityIds, base, today, embed ? { rows: embedRows, strict: true } : undefined);
    const overflow = capped.map(overflowCount);
    const items = trackLanes.map((lane, index) =>
      optionsFor && showAll && overflow[index] > 0 ? packFilms(lane.films, optionsFor(index)) : capped[index],
    );

    const stack = deck ? stackDeckLanes(items.length) : stackLanes(items.map(rowCount));
    const connectorLanes = items.map((laneItems, index) => ({ box: stack[index], items: laneItems }));
    const connectors = buildConnectors(connectorLanes, today);
    const membership = filmMembership(connectorLanes, today);
    // The kind of connection, the colour and the screen-reader note of each film shown in more than one lane.
    const names = trackLanes.map((lane) => shortName(lane.person.name, lane.person.id));
    const keys = new Map<number, string>();
    const accents = new Map<number, string>();
    const notes = new Map<number, string>();
    // A face-off: the hub's lane, and the colour of each of its two collaborations, which is its side's person's.
    const hubLane = deck && trackLanes.length === 3 && hubId !== null ? trackLanes.findIndex((lane) => lane.person.id === hubId) : -1;
    const sideColor = (lane: number) => personColor(slots.get(trackLanes[lane].person.id) ?? 0);
    const legendColors = new Map<string, string>();
    for (const connector of connectors) {
      const key = connectionKey(connector.slot);
      keys.set(connector.filmId, key);
      if (connector.slot === null) {
        notes.set(connector.filmId, "Made together");
      } else {
        const withHub = hubLane >= 0 && connector.lanes.length === 2 && connector.lanes.includes(hubLane);
        const color = withHub ? sideColor(connector.lanes.find((lane) => lane !== hubLane)!) : slotColor(connector.slot);
        if (withHub) legendColors.set(key, color);
        accents.set(connector.filmId, color);
        notes.set(connector.filmId, `Shared by ${joinNames(connector.lanes.map((lane) => names[lane]))}`);
      }
    }
    // The years of each collaboration, on the hub's line: from its first film to its last, the upper side's over the line and the lower side's under it.
    const eras =
      hubLane < 0
        ? []
        : [0, 1, 2]
            .filter((lane) => lane !== hubLane)
            .flatMap((lane) => {
              const xs = connectors.filter((c) => c.lanes.includes(lane) && c.lanes.includes(hubLane)).map((c) => c.x);
              return xs.length === 0 ? [] : [{ lane, from: Math.min(...xs), to: Math.max(...xs), y: nodeY(stack[hubLane]) + (lane < hubLane ? -5 : 5), color: sideColor(lane) }];
            });

    return {
      ...common,
      items,
      priorityIds,
      quietIds,
      // Per lane, the films that are only a node while the rows are capped: the ones "Show all films" gives a poster.
      uncappedIds: capped.map((laneItems) => new Set(laneItems.filter((item) => item.overflow).map((item) => item.film.id))),
      // Per deck lane, which poster is over which (see `deckLevels`); none for lanes with rows.
      levels: deck ? items.map(deckLevels) : [],
      hubLane,
      eras,
      legendColors,
      boxes: stack,
      height: totalHeight(stack),
      membership,
      connectors,
      legend: connectionLegend(connectors, trackLanes.length),
      names,
      keys,
      accents,
      notes,
    };
  }, [deck, embed, embedRows, entries, hubId, showAll, isCombined, lanes, pxPerYear, slots, today, trackLanes]);

  const { scale, width, boxes } = layout;
  /** Where the first collaboration's card is on the track, or null on a page without one: where the timeline opens. */
  const firstSharedX = useMemo(() => firstCollaborationX(layout.items, layout.priorityIds), [layout.items, layout.priorityIds]);

  // A node's hit area, per lane: its own size on the page, and in a frame whose track is drawn smaller than it is laid out (`hitScale`) the size it has on the screen. Apart from the
  // layout, so that a frame that is resized (the fit changes with it) does not pack the cards again.
  const hit = embed ? Math.max(1, hitScale) : 1;
  const hitWidths = useMemo(() => layout.items.map((laneItems) => nodeHitWidths(laneItems, hit)), [layout.items, hit]);

  // What the combined track tells about each film: the colour of its node, of its card's ring and
  // dots, and what a screen reader hears (who made it, and what each of them did).
  const combinedInfo = useMemo(
    () => (isCombined ? describeCombined(entries, lanes, includeMinor) : null),
    [entries, includeMinor, isCombined, lanes],
  );

  // What the minimap marks: green nodes for films every lane shares, and a tick for every other
  // film, in the colour it has on the track (its person's, or its connection's), or muted when the
  // page has only one person.
  const { membership, accents } = layout;
  const minimapFilms = useMemo(
    () =>
      isCombined
        ? combinedMinimapFilms(entries, today)
        : separateMinimapFilms(lanes, membership, accents, slots, colored),
    [accents, colored, entries, isCombined, lanes, membership, slots, today],
  );

  // What each lane header says of its person; the combined lane stands for no one, so it has none.
  const laneInfo = useMemo(
    () => (isCombined ? [] : trackLanes.map((lane) => laneSummary(lane.films, lane.person, includeMinor))),
    [isCombined, trackLanes, includeMinor],
  );

  // What a deck lane's header says under the person's roles. In a face-off a side says what it made with the hub and the hub what it made with each side, in the
  // side's colour (the colour of that collaboration's lines); any other lane, how many films it shows and their years.
  const laneSummaries = useMemo(() => {
    if (!deck) return [];
    const { hubLane, names } = layout;
    const colorOf = (lane: number) => personColor(slots.get(trackLanes[lane].person.id) ?? 0);
    return trackLanes.map((lane, index) => {
      if (hubLane < 0) return [{ text: [filmCountLabel(lane.films.length), laneInfo[index]?.span].filter(Boolean).join(" · ") }];
      const sides = index === hubLane ? trackLanes.map((_, side) => side).filter((side) => side !== hubLane) : [index];
      return sides.map((side) => {
        const films = filmsTogether(trackLanes[side], trackLanes[hubLane], today);
        return { text: togetherSummary(films.length, films.map((film) => film.year), names[index === hubLane ? side : hubLane]), color: colorOf(side) };
      });
    });
  }, [deck, laneInfo, layout, slots, today, trackLanes]);

  // ---- scrolling ----------------------------------------------------------

  const viewportTrackWidth = () => {
    const scroller = scrollerRef.current;
    const corner = cornerRef.current;
    return scroller && corner ? scroller.clientWidth - corner.offsetWidth : 0;
  };

  /**
   * Notes where the scroller is, but only while it is on screen: a hidden (display: none) element
   * reads zero and, once shown again, starts from zero too, so the last real position is what a
   * tab switch has to put back.
   */
  const remember = useCallback(() => {
    const scroller = scrollerRef.current;
    const corner = cornerRef.current;
    if (!scroller || !corner || scroller.clientWidth === 0) return;
    lastSeen.current = {
      left: scroller.scrollLeft,
      top: scroller.scrollTop,
      viewport: scroller.clientWidth - corner.offsetWidth,
    };
  }, []);

  const updateEdges = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const left = scroller.scrollLeft > 2;
    const right = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const armSettle = useCallback(() => {
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      const scroller = scrollerRef.current;
      if (jump.current && scroller) jump.current.settledTop = scroller.scrollTop;
    }, SETTLE_MS);
  }, []);

  const updateActiveLane = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const current = jump.current;
    if (current) {
      if (current.settledTop !== null && Math.abs(scroller.scrollTop - current.settledTop) > 4) {
        jump.current = null; // the visitor scrolled on their own
      } else {
        if (current.settledTop === null) armSettle(); // still moving: wait for it to stop
        setActiveLane(current.lane);
        return;
      }
    }
    const index = mostVisibleLane(boxes, scroller.scrollTop, scroller.clientHeight);
    setActiveLane(index < 0 ? 0 : index);
  }, [armSettle, boxes]);

  // Scroll events can arrive faster than frames; do the (cheap, usually no-op) state checks once per frame.
  const handleScroll = useCallback(() => {
    remember(); // not throttled: a tab switch can come right after the last scroll event
    if (scrollFrame.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = 0;
      updateEdges();
      updateActiveLane();
    });
  }, [remember, updateActiveLane, updateEdges]);

  useEffect(
    () => () => {
      cancelAnimationFrame(scrollFrame.current);
      window.clearTimeout(highlightTimer.current);
      window.clearTimeout(settleTimer.current);
    },
    [],
  );

  // Lane heights change with "Show all" and the minor toggle.
  useLayoutEffect(() => {
    updateActiveLane();
  }, [updateActiveLane]);

  // Only the track changes layout: keep the panel mounted and its lowest poster rows in view.
  // A tall expanded lane starts at its line, not at potentially empty rows far above the matches.
  const previousCombined = useRef(isCombined);
  const previousShowAll = useRef(showAll);
  const previousIncludeMinor = useRef(includeMinor);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const changed = previousCombined.current !== isCombined;
    const rowsChanged = previousShowAll.current !== showAll;
    const creditsChanged = previousIncludeMinor.current !== includeMinor;
    previousCombined.current = isCombined;
    previousShowAll.current = showAll;
    previousIncludeMinor.current = includeMinor;
    if (changed) {
      hidePopover();
      hoverElement.current = null;
      jump.current = null;
    }
    if (scroller && rowsChanged && showAll) {
      // The old icon could appear to do nothing: the posters it adds often sit above the
      // viewport. Reveal a new poster in the current year window without changing the years.
      const left = scroller.scrollLeft;
      const right = left + scroller.clientWidth - (cornerRef.current?.offsetWidth ?? 0);
      const laneOrder = isCombined ? [0] : [activeLane, ...layout.items.map((_, index) => index).filter((index) => index !== activeLane)];
      for (const laneIndex of laneOrder) {
        const box = boxes[laneIndex];
        const candidates = layout.items[laneIndex]?.filter((item) =>
          layout.uncappedIds[laneIndex].has(item.film.id) && item.x >= left && item.x <= right,
        ) ?? [];
        const revealed = candidates.reduce<PackedFilm<Film> | null>((nearest, item) =>
          nearest === null || item.row < nearest.row ? item : nearest, null,
        );
        if (box && revealed) {
          scroller.scrollTop = Math.max(0, box.top + cardTopInLane(revealed.row, box.height) - 18);
          return;
        }
      }
    }
    if (!isCombined && scroller && (changed || rowsChanged || creditsChanged)) {
      const box = boxes[changed ? 0 : activeLane] ?? boxes[0];
      if (box) scroller.scrollTop = Math.max(box.top, box.top + box.height + AXIS_HEIGHT - scroller.clientHeight);
    }
    // The combined track's lowest rows are the ones next to its line. Only a change of layout or of
    // rows puts them back in view: a zoom or a credits toggle leaves the visitor where they scrolled.
    if (isCombined && scroller && (changed || rowsChanged)) scroller.scrollTop = scroller.scrollHeight;
  }, [activeLane, boxes, hidePopover, includeMinor, isCombined, layout.items, layout.uncappedIds, showAll]);

  const jumpToLane = useCallback(
    (index: number) => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      jump.current = { lane: index, settledTop: null };
      armSettle();
      setActiveLane(index);
      scroller.scrollTo({ top: laneScrollTop(boxes, index), behavior: scrollBehavior() });
      window.clearTimeout(highlightTimer.current);
      setHighlightLane(index);
      highlightTimer.current = window.setTimeout(() => setHighlightLane(null), HIGHLIGHT_MS);
    },
    [armSettle, boxes],
  );

  // Edge fades follow the content size (zoom, minor toggle) and the container size.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    return () => observer.disconnect();
  }, [updateEdges]);

  // When the timeline is first shown it starts on the first collaboration: the earliest film that two or more lanes share, its card `OPENING_BUFFER` (a card's width) in from the
  // left edge, so a sliver of the films before it shows (a first collaboration that is nearer the start than that opens at the start; a page with none, one person's or
  // people who share nothing, and a frame in a post, start fully left, on the earliest year),
  // and, where the track scrolls vertically too (more rows than fit), at the bottom, on its baseline. A linked period, applied after this, wins. Every later time it is shown (its tab was hidden: display none forgets the scroll position) it is put back where it was; see
  // `lastSeen`. A year queued by `rememberCenter` while it was hidden wins over the pixel position, because the axis may have moved meanwhile.
  useLayoutEffect(() => {
    const shown = active && !wasActive.current;
    wasActive.current = active;
    if (!shown) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;

    if (!didInitialScroll.current) {
      didInitialScroll.current = true;
      scroller.scrollLeft = firstSharedX === null || embed ? 0 : scrollLeftForCardStart(firstSharedX);
      scroller.scrollTop = scroller.scrollHeight;
    } else if (lastSeen.current) {
      if (pendingCenter.current === null) scroller.scrollLeft = lastSeen.current.left;
      scroller.scrollTop = lastSeen.current.top;
    }
    remember();
    updateEdges();
    updateActiveLane();
  }, [active, embed, firstSharedX, remember, updateActiveLane, updateEdges]);

  // Zoom and the minor toggle can move the axis; keep whatever year was centred in place. While the
  // timeline is hidden the year comes from where it was last seen, and is placed once it is shown.
  const rememberCenter = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (active) pendingCenter.current = centerYear(scroller.scrollLeft, viewportTrackWidth(), scale);
    else if (lastSeen.current) pendingCenter.current = centerYear(lastSeen.current.left, lastSeen.current.viewport, scale);
  };
  const getScroller = () => scrollerRef.current;
  const revealFilm = (filmId: number): HTMLElement | null => {
    const scroller = scrollerRef.current;
    if (!scroller || !active) return null;
    // A film's card comes before its decorative node in the document, so the first one found is the one that is reached.
    const target = scroller.querySelector<HTMLElement>(`[data-film="${filmId}"]`);
    if (!target) return null;
    target.scrollIntoView({ behavior: scrollBehavior(), block: "center", inline: "center" });
    return target;
  };
  useImperativeHandle(ref, () => ({ rememberCenter, getScroller, revealFilm }));

  useLayoutEffect(() => {
    if (!active) return; // a hidden scroller has no width: the queued year waits until it is shown
    const year = pendingCenter.current;
    const scroller = scrollerRef.current;
    if (year === null || !scroller) return;
    pendingCenter.current = null;
    scroller.scrollLeft = scrollLeftForCenter(year, scroller.clientWidth - (cornerRef.current?.offsetWidth ?? 0), scale);
    remember();
  });

  // A link to a period: zoom to the years and show them from their first one. Applied once per
  // period, when the timeline is on screen (a hidden scroller has no width to fit them to).
  const periodKey = period ? `${period.from}-${period.to}` : null;
  const openOnPeriod = useCallback(
    (target: Period) => {
      // One the visitor chose here, with the brush or the Share menu, is not a link to open on: stay where we are.
      if (isSenderPeriod(target)) {
        appliedPeriod.current = `${target.from}-${target.to}`;
        return;
      }
      const width = viewportTrackWidth();
      if (width <= 0) return;
      appliedPeriod.current = `${target.from}-${target.to}`;
      const zoomStep = zoomForPeriod(target, width);
      pendingStart.current = { from: target.from, zoom: zoomStep };
      setPxPerYear(zoomStep);
    },
    // viewportTrackWidth only reads refs.
    [],
  );
  useLayoutEffect(() => {
    if (active && period && periodKey !== appliedPeriod.current) openOnPeriod(period);
  }, [active, period, periodKey, openOnPeriod]);

  useLayoutEffect(() => {
    const pending = pendingStart.current;
    const scroller = scrollerRef.current;
    if (!active || !pending || !scroller || pending.zoom !== pxPerYear) return;
    pendingStart.current = null;
    scroller.scrollLeft = scrollLeftForYearStart(pending.from, scale);
    // Fitting a linked period can add rows after the first placement. This is a deliberate
    // programmatic navigation, not a manual zoom, so finish it at the Combined baseline too.
    if (isCombined) scroller.scrollTop = scroller.scrollHeight;
    remember();
    updateEdges();
  });

  const zoom = (direction: "in" | "out") => {
    const next = nextZoom(pxPerYear, direction);
    if (next === pxPerYear) return;
    rememberCenter();
    setPxPerYear(next);
  };

  // ---- hover, focus and keyboard ------------------------------------------
  //
  // One set of handlers on the scroller instead of per card and node: a lane can have a hundred
  // nodes. Cards and nodes carry `data-film` (and `data-lane`) for these to read.

  const handlePointerOver = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || isPanning()) return;
    const element = filmElement(event.target);
    if (!element || element === hoverElement.current) return;
    hoverElement.current = element;
    setHoveredId(Number(element.dataset.film));
    showPopover(popoverTargetOf(element), "hover");
  };

  const handlePointerOut = (event: PointerEvent<HTMLElement>) => {
    const element = filmElement(event.target);
    if (!element || element !== hoverElement.current) return;
    if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;
    hoverElement.current = null;
    setHoveredId(null);
    hidePopover(element);
  };

  const handleFocus = (event: FocusEvent<HTMLElement>) => {
    const element = filmElement(event.target);
    if (!element) return;
    setHoveredId(Number(element.dataset.film));
    if (focusIsVisible(element)) showPopover(popoverTargetOf(element), "focus");
    // The focused node becomes its lane's tab stop, so Shift+Tab and Tab return to it.
    if (element.hasAttribute("data-film-node")) {
      const lane = Number(element.dataset.lane);
      const film = Number(element.dataset.film);
      setTabStops((prev) => (prev[lane] === film ? prev : { ...prev, [lane]: film }));
    }
  };

  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    const element = filmElement(event.target);
    if (!element) return;
    setHoveredId(null);
    hidePopover(element);
  };

  // The hover card keeps clear of the control bar pinned to the bottom of the viewport.
  const barTop = useCallback(
    () => rootRef.current?.querySelector("[data-minimap-bar]")?.getBoundingClientRect().top ?? window.innerHeight,
    [],
  );

  // Opening the film panel closes the hover card, whether it was a click or Enter.
  const handleSelect = useCallback(
    (id: number, trigger: HTMLElement) => {
      if (embed) {
        // A frame has no panel to open: the press shows the film's card, as hovering does (a touch screen cannot hover). The next press anywhere closes it.
        showPopover(popoverTargetOf(trigger), "focus");
        return;
      }
      hidePopover();
      onSelect(id, trigger);
    },
    [embed, hidePopover, onSelect, showPopover],
  );

  const popoverContent = useMemo(
    () =>
      popoverTarget
        ? filmCardContent(popoverTarget.filmId, lanes, {
            includeMinor,
            firstPersonId: isCombined ? null : (lanes[popoverTarget.laneIndex]?.person.id ?? null),
          })
        : null,
    [popoverTarget, lanes, includeMinor, isCombined],
  );
  const describedByFor = (filmId: number, laneIndex: number | null) =>
    popoverTarget && popoverContent && popoverTarget.filmId === filmId && popoverTarget.laneIndex === laneIndex
      ? popoverId
      : undefined;

  // Left/Right/Home/End move between the nodes of a lane; Enter and Space press the button as usual.
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.hasAttribute("data-film-node")) return;
    const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>(`[data-film-node][data-lane="${target.dataset.lane}"]`)];
    const next = rovingIndex(event.key, nodes.indexOf(target), nodes.length);
    if (next === null) return;
    event.preventDefault();
    nodes[next]?.focus();
  };

  // ---- render -------------------------------------------------------------

  // Green for a film every lane shows, the colour of its pair for one only some lanes show, its
  // person's colour (through the tint) for one lane only.
  // On the combined track, green for a film every visible person made and plain for the rest.
  const toneFor = (id: number): CardTone => {
    if (isCombined) return layout.priorityIds.has(id) ? "lit" : "plain";
    const lanesShowing = layout.membership.get(id)?.length ?? 0;
    if (lanesShowing < 2) return "plain";
    return lanesShowing === trackLanes.length ? "lit" : "some";
  };

  // The kind of connection the lines emphasise now; ignored when the toggles left nothing of that kind.
  const wanted = previewKey ?? pinnedKey;
  const activeKey = wanted !== null && layout.legend.some((entry) => entry.key === wanted) ? wanted : null;

  const firstDecade = Math.ceil(scale.axisStartYear / 10) * 10;
  const gridStyle = {
    backgroundImage:
      "linear-gradient(to right, color-mix(in srgb, var(--border) 70%, transparent) 1px, transparent 1px)",
    backgroundSize: `${10 * pxPerYear}px 100%`,
    backgroundPosition: `${xForYear(scale, firstDecade)}px 0`,
  };

  const zoomPercent = Math.round((pxPerYear / DEFAULT_ZOOM) * 100);

  // The colour ring of a "plain" film: its one contributor's colour, on both layouts. On the
  // combined track that comes from the merged entries; on a separate lane from the lane's person.
  const tintFor = (filmId: number, laneIndex: number): PersonTint | null => {
    if (!colored) return null;
    if (isCombined) return combinedInfo?.get(filmId)?.tint ?? null;
    if (toneFor(filmId) !== "plain") return null;
    const slot = slots.get(trackLanes[laneIndex].person.id);
    return slot === undefined ? null : { color: personColor(slot), glow: personGlow(slot) };
  };

  const cardFor = (
    { film, x }: PackedFilm<Film>,
    laneIndex: number,
    top: number,
    roles: string,
  ) => {
    const tone = toneFor(film.id);
    const quiet = layout.quietIds.has(film.id);
    const tint = tintFor(film.id, laneIndex);
    return (
      <FilmCard
        key={film.id}
        id={film.id}
        title={film.title}
        year={film.year}
        posterPath={film.posterPath}
        roles={roles}
        left={x - cardWidthOf(quiet) / 2}
        top={top}
        deck={layout.levels[laneIndex]?.get(film.id)}
        tone={tone}
        quiet={quiet}
        accent={layout.accents.get(film.id) ?? null}
        note={combinedInfo?.get(film.id)?.note ?? layout.notes.get(film.id) ?? ""}
        tint={tint}
        dots={combinedInfo?.get(film.id)?.dots}
        laneIndex={laneIndex}
        upcoming={!isReleased(film.releaseDate, today)}
        // A deck card never rises itself: the lift over the deck is the hovered film's (see `DeckLift`).
        emphasized={!deck && hoveredId === film.id}
        dimmed={tone !== "plain" && activeKey !== null && layout.keys.get(film.id) !== activeKey}
        outside={outsideIds.has(film.id)}
        selected={selectedId === film.id}
        describedBy={describedByFor(film.id, laneIndex)}
        onSelect={handleSelect}
      />
    );
  };

  return (
    // The whole of its panel, which is the screen (see `FilmsSection`): the track, which takes what is left, and the pinned bar under it.
    <div ref={rootRef} className="flex h-full flex-col">
      {/*
        The track's left spacer (--lane-head) is the width of the lane headers, which the timeline has where a lane has a person to
        name (one person's page, and the separate lanes that are parked). The combined track is everyone's and has none. The same width tells
        the scroll/zoom and minimap math how much of the viewport is unobstructed.
      */}
      <div
        className={cn(
          "relative isolate flex min-h-0 flex-1 flex-col",
          isCombined || embed ? "[--lane-head:0px]" : "[--lane-head:84px] sm:[--lane-head:224px]",
        )}
      >
        {layout.legend.length > 0 && !embed && (
          // The legend belongs to the track, not to the lane headers' width, and starts under the page bar, which is over the top of the screen.
          <div className="relative z-[65] shrink-0 px-3 pt-[calc(0.75rem+var(--bar-h)+0.5rem)]">
            <ConnectionLegend
              entries={layout.legend}
              names={layout.names}
              laneCount={trackLanes.length}
              activeKey={activeKey}
              pinnedKey={pinnedKey}
              onPreview={setPreviewKey}
              onTogglePin={(key) => setPinnedKey((prev) => (prev === key ? null : key))}
              colors={layout.legendColors}
            />
          </div>
        )}
        {/*
          The empty surface (lane tracks and the year axis) can be dragged to pan, see useDragPan: `grab` over it, `grabbing` and no
          text selection on everything while a drag runs (data-panning). Films, buttons and links keep their cursor, the lane
          headers (data-lane-head) are not part of the surface.
        */}
        <div
          ref={scrollerRef}
          id={scrollerId}
          role="region"
          aria-label="Film timeline. Scroll sideways to see more years."
          tabIndex={0}
          onScroll={handleScroll}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          // The screen's, edge to edge: no box, no border. The scroller is focusable (arrow keys scroll it): its ring is for the keyboard only
          // (`focus-visible`), drawn inside its edge (the `!`s: the page's own `:focus-visible` rule is unlayered CSS and would win), not the page's usual ring round the outside.
          className={cn(
            "min-h-0 flex-1 cursor-grab bg-canvas outline-none [scroll-padding-left:var(--lane-head)] [scroll-padding-bottom:44px] focus-visible:outline-solid! focus-visible:outline-2! focus-visible:-outline-offset-2! focus-visible:outline-focus/60! data-[panning]:select-none [&[data-panning]_*]:cursor-grabbing! [&_[data-lane-head]]:cursor-auto",
            // A frame in a post pans sideways only, and has no scrollbar. An up or down wheel or swipe over it is not the track's (nothing here takes
            // it, and `overscroll-behavior-y: auto` lets it chain on): it is the feed's. `touch-action` is `manipulation` (a pan either way, and pinch-zoom; it
            // only gives up the double-tap zoom, which nothing here needs): never `pan-x` alone, which would refuse the page's own vertical pan to a finger that
            // starts on the frame, nor `pan-x pan-y`, which names no `pinch-zoom` and so takes the pinch from a visitor who zooms in on a small frame.
            embed
              ? "overflow-x-auto overflow-y-hidden [overscroll-behavior-x:contain] [overscroll-behavior-y:auto] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [touch-action:manipulation]"
              : "overflow-auto overscroll-contain [scrollbar-color:var(--text-muted)_transparent] [scrollbar-width:thin]",
          )}
        >
          {/* Row 1 starts clear of the page bar, with a little room: the top padding is the bar's bottom edge and 10px, less the lane's own 18px. */}
          <div
            className="relative flex min-h-full min-w-full flex-col"
            style={{ width: `calc(var(--lane-head) + ${width}px)`, paddingTop: embed ? 0 : TRACK_TOP }}
          >
            {/* Keep the films and their SVG together above the bottom-aligned year axis when the box is taller than they are. */}
            <div className="relative mt-auto shrink-0">
            {/*
              Lane lines, connectors and nodes: pure geometry from the layout, drawn over the poster
              cards of films that are in one lane only (but under the lane headers and under the
              posters of shared films). A connector is one line from a film's node in the first lane
              that shows it to its node in the last. It runs behind the shared posters in its way,
              its own included (so it is hidden behind its poster and shows again between the caption
              and the node), and over every other poster, 2px wide on a thin dark halo so it stays
              legible over the poster art. Each lane's line is at the bottom of its lane, with the posters above it.
            */}
            <svg
              aria-hidden
              className="pointer-events-none absolute top-0 z-[15]"
              style={{ left: "var(--lane-head)" }}
              width={width}
              height={layout.height}
            >
              {layout.items.map((items, laneIndex) => {
                const y = nodeY(boxes[laneIndex]);
                const first = items[0]?.x ?? width;
                const last = items[items.length - 1]?.x ?? width;
                return (
                  <g key={trackLanes[laneIndex].person.id}>
                    <line x1={0} x2={first} y1={y} y2={y} strokeDasharray="3 5" className="stroke-muted/40" />
                    {items.length > 0 && <line x1={first} x2={last} y1={y} y2={y} className="stroke-muted/70" />}
                    <line x1={last} x2={width} y1={y} y2={y} strokeDasharray="3 5" className="stroke-muted/40" />
                  </g>
                );
              })}
              {/* Every halo first, so that no film's halo dims the coloured line of a film released days from it. */}
              {layout.connectors.map((c) => {
                const key = connectionKey(c.slot);
                const strokeWidth = (c.kind === "all" ? 3 : 2) + (hoveredId === c.filmId || activeKey === key ? 1 : 0);
                return (
                  <line
                    key={c.filmId}
                    x1={c.x}
                    x2={c.x}
                    y1={c.y1}
                    y2={c.y2}
                    strokeWidth={strokeWidth + 3}
                    opacity={(activeKey !== null && activeKey !== key) || outsideIds.has(c.filmId) ? DIMMED : 1}
                    className="stroke-black/70"
                  />
                );
              })}
              {layout.connectors.map((c) => {
                const key = connectionKey(c.slot);
                const strokeWidth = (c.kind === "all" ? 3 : 2) + (hoveredId === c.filmId || activeKey === key ? 1 : 0);
                return (
                  <line
                    key={c.filmId}
                    data-connector={c.filmId}
                    data-connection={key}
                    x1={c.x}
                    x2={c.x}
                    y1={c.y1}
                    y2={c.y2}
                    strokeWidth={strokeWidth}
                    opacity={(activeKey !== null && activeKey !== key) || outsideIds.has(c.filmId) ? DIMMED : 1}
                    style={{
                      stroke: c.kind === "all" ? (palette ? MADE_TOGETHER_WHITE : "var(--lit)") : (layout.accents.get(c.filmId) ?? slotColor(c.slot ?? 0)),
                      ...(c.kind === "all" && !palette ? LIT_GLOW : undefined),
                    }}
                  />
                );
              })}
              {layout.eras.map((era) => (
                <line key={era.lane} data-era={trackLanes[era.lane].person.id} x1={era.from} x2={era.to} y1={era.y} y2={era.y} strokeWidth={3} strokeLinecap="round" opacity={0.55} style={{ stroke: era.color }} />
              ))}
              {layout.items.map((items, laneIndex) => {
                const y = nodeY(boxes[laneIndex]);
                return (
                  <g key={trackLanes[laneIndex].person.id}>
                    {items.map(({ film, x }) => {
                      const tone = toneFor(film.id);
                      const dimmed = activeKey !== null && tone !== "plain" && layout.keys.get(film.id) !== activeKey;
                      const tint = tintFor(film.id, laneIndex);
                      return (
                        <FilmDot
                          key={film.id}
                          x={x}
                          y={y}
                          tone={tone}
                          colored={colored}
                          palette={palette}
                          glow={deck}
                          fill={layout.accents.get(film.id) ?? tint?.color ?? "var(--text-muted)"}
                          opacity={dimmed || outsideIds.has(film.id) ? DIMMED : 1}
                        />
                      );
                    })}
                  </g>
                );
              })}
            </svg>

            {trackLanes.map((lane, laneIndex) => {
              const { person } = lane;
              const items = layout.items[laneIndex];
              // Undefined on the combined track: its one lane has no person to sum up.
              const info: (typeof laneInfo)[number] | undefined = laneInfo[laneIndex];
              // A film with a poster card in this lane is reached through the card; the films that
              // are only a node share the lane's one roving tab stop.
              const tabStop = tabStopId(nodeOnlyIds(items), tabStops[laneIndex]);
              const rolesOf = (filmId: number) =>
                combinedInfo?.get(filmId)?.roles ?? info?.rolesByFilm.get(filmId) ?? "";
              const nodeFor = (item: PackedFilm<Film>, decorative: boolean) => (
                <FilmNode
                  key={item.film.id}
                  id={item.film.id}
                  title={item.film.title}
                  year={item.film.year}
                  roles={rolesOf(item.film.id)}
                  note={combinedInfo?.get(item.film.id)?.note ?? layout.notes.get(item.film.id) ?? ""}
                  x={item.x}
                  lineY={lineYInLane(boxes[laneIndex].height)}
                  hitWidth={hitWidths[laneIndex].get(item.film.id) ?? DOT_HIT_SIZE * hit}
                  tone={toneFor(item.film.id)}
                  laneIndex={laneIndex}
                  decorative={decorative}
                  tabbable={item.film.id === tabStop}
                  selected={selectedId === item.film.id}
                  describedBy={describedByFor(item.film.id, laneIndex)}
                  onSelect={handleSelect}
                />
              );
              return (
                <Fragment key={person.id}>
                  <section
                    // The lane header names a lane with a person; the combined track's one lane is everyone's, and is labelled as that.
                    aria-labelledby={isCombined || embed ? undefined : `person-${person.id}`}
                    aria-label={isCombined ? "Films of everyone shown" : embed ? `Films of ${person.name}` : undefined}
                    className="flex"
                    style={{ height: boxes[laneIndex].height }}
                  >
                    {!isCombined && !embed && info && (
                      <LaneHeader
                        person={person}
                        roles={info.roles}
                        facts={info.facts}
                        span={info.span}
                        soloHref={multi ? peopleHref([person]) : null}
                        removeHref={removePersonHref(people, person.id)}
                        divider={laneIndex < trackLanes.length - 1}
                        onOpenPerson={onOpenPerson}
                        // One person: the header stays under the page bar (the track opens scrolled to its baseline, and the header is as tall as the lane), and has no
                        // biography teaser: their masthead, over the track, says the start of it and opens the panel.
                        pinTop={soloPage ? TRACK_TOP : undefined}
                        bio={!soloPage && !deck}
                        summary={deck ? laneSummaries[laneIndex] : undefined}
                      />
                    )}
                    <div
                      className={cn(
                        "relative shrink-0",
                        laneIndex < trackLanes.length - 1 && "border-b border-border",
                        // The empty-lane note sits right above the line.
                        items.length === 0 && "flex flex-col justify-end",
                      )}
                      style={{ width, ...gridStyle }}
                    >
                      {items.length > 0 ? (
                        <>
                          <ol className="m-0 list-none p-0">
                            {items.map((item) =>
                              item.overflow
                                ? nodeFor(item, false)
                                : cardFor(item, laneIndex, deck ? DECK_CARD_TOP : cardTopInLane(item.row, boxes[laneIndex].height), rolesOf(item.film.id)),
                            )}
                          </ol>
                          {/* The hovered, focused or open film's poster, in full and over the deck, in every lane that has the film. */}
                          {deck &&
                            [...new Set([hoveredId, selectedId])].map((id) => {
                              const item = id === null ? undefined : items.find((candidate) => candidate.film.id === id);
                              if (!item) return null;
                              const tone = toneFor(item.film.id);
                              return (
                                <DeckLift
                                  key={item.film.id}
                                  film={item.film}
                                  x={item.x}
                                  ring={tone === "lit" ? (palette ? MADE_TOGETHER_WHITE : "var(--lit)") : (layout.accents.get(item.film.id) ?? "var(--text-strong)")}
                                />
                              );
                            })}
                          {/* Mouse targets on the nodes of films that have a card: not part of the list or the tab order. */}
                          {items.filter((item) => !item.overflow).map((item) => nodeFor(item, true))}
                        </>
                      ) : (
                        <p className="sticky left-[var(--lane-head)] w-max max-w-xs px-4 text-sm text-muted pb-9">
                          {lane.hiddenMinorIds.length > 0
                            ? `No major credits found on TMDB. Turn on "${MINOR_TOGGLE_LABEL}" to see ${lane.hiddenMinorIds.length} more.`
                            : "No films found on TMDB."}
                        </p>
                      )}
                    </div>
                  </section>

                </Fragment>
              );
            })}

            {highlightLane !== null && boxes[highlightLane] && (
              <div
                aria-hidden
                // On a pair's page (its palette) the lane's ring and tint are its person's colour, not the green.
                className={cn("pointer-events-none absolute inset-x-0 z-[35]", !palette && "bg-lit/5 ring-2 ring-inset ring-lit")}
                style={{
                  top: boxes[highlightLane].top,
                  height: boxes[highlightLane].height,
                  ...(palette ? highlightLaneStyle(personColor(slots.get(trackLanes[highlightLane].person.id) ?? 0)) : undefined),
                }}
              />
            )}

            </div>

            {/* The year axis closes the lanes and stays at the bottom edge of the scroller while the lanes scroll. */}
            <div
              data-axis
              className="sticky bottom-0 z-40 flex shrink-0 border-t border-border bg-canvas"
              style={{ height: AXIS_HEIGHT }}
            >
              <div
                ref={cornerRef}
                className={cn("w-[var(--lane-head)] shrink-0", !isCombined && "sticky left-0 z-50 border-r border-border bg-canvas")}
              />
              <div aria-hidden className="relative shrink-0" style={{ width }}>
                {layout.ticks.map((tick) => (
                  <YearTick key={tick.year} tick={tick} x={tick.x} />
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 z-[60] w-10 bg-linear-to-r from-canvas to-transparent transition-opacity duration-150 motion-reduce:transition-none",
            "left-[var(--lane-head)]",
            edges.left ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          aria-hidden
          className={cn(
            // To the screen's right edge (the scroller's own scrollbar is thin, and over the fade the posters do not end in a hard line).
            "pointer-events-none absolute inset-y-0 right-0 z-[60] w-12 bg-linear-to-l from-canvas to-transparent transition-opacity duration-150 motion-reduce:transition-none",
            edges.right ? "opacity-100" : "opacity-0",
          )}
        />
      </div>

      {/* After the timeline, so that the pinned bar follows the lanes in reading and tab order. It is the last of the screen, under the track. */}
      {!embed && (
        <MinimapBar
          pinned
          scrollerRef={scrollerRef}
          cornerRef={cornerRef}
          scrollerId={scrollerId}
          scale={scale}
          sharedFilms={minimapFilms.shared}
          filmTicks={minimapFilms.ticks}
          brush={onPeriodChange ? { span: periodSpan, period, years: periodYears, onChange: onPeriodChange } : undefined}
          leading={
            multi && !isCombined ? (
              <LaneAvatars
                people={lanes.map((lane) => lane.person)}
                activeIndex={activeLane}
                onJump={jumpToLane}
                ringColors={palette ? lanes.map((lane) => personColor(slots.get(lane.person.id) ?? 0)) : undefined}
              />
            ) : null
          }
        >
          <div role="group" aria-label="Zoom" className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className={buttonClass}
              aria-label="Zoom out"
              disabled={pxPerYear <= MIN_ZOOM}
              onClick={() => zoom("out")}
            >
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <path d="M3.5 8h9" />
              </svg>
            </button>
            <span aria-live="polite" className="w-12 text-center text-xs tabular-nums text-muted max-sm:sr-only">
              <span className="sr-only">Zoom </span>
              {zoomPercent}%
            </span>
            <button
              type="button"
              className={buttonClass}
              aria-label="Zoom in"
              disabled={pxPerYear >= MAX_ZOOM}
              onClick={() => zoom("in")}
            >
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <path d="M3.5 8h9M8 3.5v9" />
              </svg>
            </button>
          </div>
        </MinimapBar>
      )}

      {popoverTarget && popoverContent && (
        <FilmPopover
          id={popoverId}
          target={popoverTarget}
          content={popoverContent}
          lit={toneFor(popoverTarget.filmId) === "lit"}
          colorOf={colored ? (personId) => personColor(slots.get(personId) ?? 0) : undefined}
          today={today}
          bottomEdge={barTop}
          onDismiss={hidePopover}
          embed={embed}
        />
      )}
    </div>
  );
}
