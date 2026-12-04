"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import type { PillPerson } from "@/components/depth/people-pill";
import { FilmPanel } from "@/components/film-panel/film-panel";
import { PageHeadline } from "@/components/page-headline";
import { PeopleBar } from "@/components/people-bar";
import { PeopleStagingProvider } from "@/components/people-staging";
import { PersonPaletteProvider, usePersonPalette, usePortraitPersonHexes } from "@/components/person-palette";
import { PersonPanel } from "@/components/person-panel/person-panel";
import { rememberOpener } from "@/components/side-panel/side-panel";
import { FilmsSection } from "@/components/timeline/films-section";
import { CollaborationFilters } from "@/components/timeline/collaboration-filters";
import { useFilmPrefs } from "@/components/timeline/use-film-prefs";
import { useFilmsTable } from "@/components/timeline/use-films-table";
import { useUrlPeriod } from "@/components/timeline/use-period";
import { useViewTab } from "@/components/timeline/use-view-tab";
import { Timeline, type LaneData, type TimelineHandle } from "@/components/timeline/timeline";
import { Together } from "@/components/timeline/together";
import { cardFilms } from "@/lib/card-films";
import type { PairClippings } from "@/lib/clippings";
import { voiceClippings } from "@/lib/clippings-view";
import { toggleHidden } from "@/lib/combined-track";
import { collaborationGroups, selectedCollaborationGroup } from "@/lib/collaboration-groups";
import type { PairCritics } from "@/lib/critics";
import { pageViewHref } from "@/lib/depth-url";
import { faceOff, faceOffOrder, sharedPair } from "@/lib/face-off";
import { effectiveTrackMode } from "@/lib/film-prefs";
import { personRows, sharedRows } from "@/lib/film-rows";
import { TABLE_GROUP_PARAM, carryView, hasClippingsTab, quoteIdsOf, showingMessage, type PageView } from "@/lib/films-view";
import { laneSummary } from "@/lib/lanes";
import { periodLabel, resolvePeriod, spanOfYears } from "@/lib/period";
import { personColorCss } from "@/lib/person-colors";
import { montagePosters } from "@/lib/portrait-treatment";
import { MINOR_TOGGLE_LABEL } from "@/lib/roles";
import type { ShareInput } from "@/lib/share";
import { sharedFilms, sharedFilmsPairwise, upcomingSharedFilms, type PairShared } from "@/lib/shared";
import { filmNeighbours, orderedFilmNeighbours } from "@/lib/film-sequence";
import { filmIdOf, openFilm, openPerson, personIdOf, type PanelTarget, type PersonPanelAccess } from "@/lib/side-panel";
import type { PersonTimeline, SharedFilm } from "@/lib/types";

interface Props {
  timelines: PersonTimeline[];
  /** Films all people share, non-minor credits only. */
  shared: SharedFilm[];
  /** Per-pair shared films; empty unless there are 3 or more people. */
  pairwise: PairShared[];
  /**
   * yyyy-mm-dd (UTC), computed once on the server. Only films released on or before it are shared
   * or connected; the rest are upcoming. Passed down instead of read from the clock here so the
   * server and the browser lay the timeline out identically.
   */
  today: string;
  /** The quotes the two people of a pair have about each other; null for one person, 3 or more, or a pair without any. */
  clippings: PairClippings | null;
  /** What critics and scholars have written about the collaboration of the two people of a pair (the Clippings tab's critics' quotes and "More reading"); null for one person, 3 or more, or a pair without any. */
  critics: PairCritics | null;
}

/** The flat page keeps the view the visitor is on (Timeline, Table; Films is another page) in the address that staged changes to the people lead to: read from the address bar when they are applied. */
const carryCurrentView = (href: string) => carryView(href, window.location.search);

export function PeopleView(props: Props) {
  // A different set of people is a different page: start over (zoom, selection, scroll, and the people staged while a panel was open).
  const key = props.timelines.map((t) => t.person.id).join("+");
  const people = useMemo(() => props.timelines.map((t) => ({ id: t.person.id, name: t.person.name })), [props.timelines]);
  // Two to four people take the page's colours (`portraitPersonHexes`: a pair, the landing page's); one person keeps the palette as it is (null).
  const paletteHexes = usePortraitPersonHexes(props.timelines.map((t) => t.person.id));
  return (
    <PersonPaletteProvider hexes={paletteHexes}>
      <PeopleStagingProvider key={key} people={people} carry={carryCurrentView}>
        <PeopleViewInner key={key} {...props} />
      </PeopleStagingProvider>
    </PersonPaletteProvider>
  );
}

function PeopleViewInner({ timelines, shared, pairwise, today, clippings, critics }: Props) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  // The display preferences are shared with the Depth view (`?view=depth`), which a visitor moves to and from: see `useFilmPrefs`.
  const [{ includeMinor, showAll, trackMode }, setPrefs] = useFilmPrefs(timelines.map((t) => t.person.id).join("+"));
  // The one slide-out panel: a film's details or a person's, never both.
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  const timelineRef = useRef<TimelineHandle>(null);
  const clippingsTab = hasClippingsTab(clippings, critics);
  const quoteIds = useMemo(() => quoteIdsOf(clippings, critics), [clippings, critics]);
  const [view, setView] = useViewTab(clippingsTab, quoteIds);
  /** Counts up each time the visitor chooses a view: the films section brings the page back to its top (see `FilmsSection`). */
  const [revealTick, setRevealTick] = useState(0);
  const [urlPeriod, setPeriod] = useUrlPeriod();
  // The people whose eye (in the people pill) is off: their films are not on the timeline. Everyone is shown to begin with.
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<number>>(() => new Set());

  const people = useMemo(() => timelines.map((t) => ({ id: t.person.id, name: t.person.name })), [timelines]);
  const multi = timelines.length > 1;
  const paletteHexes = usePersonPalette();
  // The posters of each person's own best-known films, all of them (not the ones the toggles leave on the timeline), as the embeds' are (`montagePosters`): the montage behind a portrait that has no cut.
  const posters = useMemo(() => timelines.map(({ films }) => montagePosters(films)), [timelines]);
  // The Clippings tab draws each speaker in the colour and with the headshot the page gives them, resolved by TMDB id, and on the montage of their films where they have no cut.
  const voicedClippings = useMemo(
    () => (clippings ? voiceClippings(clippings, timelines.map(({ person }, index) => ({ id: person.id, profilePath: person.profilePath, posters: posters[index] }))) : null),
    [clippings, timelines, posters],
  );
  // The flat timeline of several people is one lane each, unless the lanes are parked (see `LANES_ENABLED`) or the combined track is held.
  const shownTrackMode = effectiveTrackMode(trackMode);
  const combined = multi && shownTrackMode === "combined";

  // The server sends the default (non-minor) lists; recompute only when the toggle is on.
  const sharedNow = useMemo(
    () => (includeMinor ? sharedFilms(timelines, { includeMinor: true, today }) : shared),
    [includeMinor, shared, timelines, today],
  );
  const pairwiseNow = useMemo(
    () => (includeMinor ? sharedFilmsPairwise(timelines, { includeMinor: true, today }) : pairwise),
    [includeMinor, pairwise, timelines, today],
  );
  // One canonical shared list for the pair; pairwise lists for 3+ people. Counts and hub detection use these too.
  const collaborations = useMemo(() => people.length === 2
    ? [{ a: people[0].id, b: people[1].id, films: sharedNow }]
    : pairwiseNow, [people, sharedNow, pairwiseNow]);
  const minorExtra = useMemo(
    () =>
      multi && !includeMinor && shared.length === 0 ? sharedFilms(timelines, { includeMinor: true, today }).length : 0,
    [multi, includeMinor, shared.length, timelines, today],
  );
  // Films they share that are not out yet: not counted, so with nothing else shared the empty state says so.
  const upcomingExtra = useMemo(
    () => (multi && sharedNow.length === 0 ? upcomingSharedFilms(timelines, { includeMinor, today }).length : 0),
    [multi, sharedNow.length, timelines, includeMinor, today],
  );
  // One person: their own films, as the lane lists them (minor credits hidden unless the toggle is on).
  const soloRows = useMemo(() => (multi ? [] : personRows(timelines[0], includeMinor)), [multi, timelines, includeMinor]);
  // Films whose every credit is minor: what the toggle would add to an otherwise empty list.
  const soloMinorExtra = !multi && !includeMinor && soloRows.length === 0 ? timelines[0].films.length : 0;
  // "All" is the intersection shared by everyone, not the union of their collaborations. Pair buttons choose their own shared lists below.
  const rows = useMemo(() => (multi ? sharedRows(sharedNow, people) : soloRows), [multi, sharedNow, people, soloRows]);

  const lanes: LaneData[] = useMemo(
    () =>
      timelines.map(({ person, films }) => {
        const visible = includeMinor ? films : films.filter((film) => !film.minor);
        return {
          person,
          films: visible,
          hiddenMinorIds: includeMinor ? [] : films.filter((film) => film.minor).map((film) => film.id),
        };
      }),
    [timelines, includeMinor],
  );

  const groups = useMemo(() => collaborationGroups(lanes, collaborations), [lanes, collaborations]);
  const selectedGroup = selectedCollaborationGroup(groups, rows.length, new URLSearchParams(search).get(TABLE_GROUP_PARAM));
  const setChosenGroup = useCallback((key: string | null) => {
    const url = new URL(window.location.href);
    url.searchParams.set(TABLE_GROUP_PARAM, key ?? "all");
    window.history.replaceState(null, "", url);
  }, []);
  const tablePeople = useMemo(() => selectedGroup ? people.filter((person) => selectedGroup.personIds.includes(person.id)) : people, [people, selectedGroup]);
  const tableRows = useMemo(() => {
    const pair = selectedGroup ? sharedPair(collaborations, ...selectedGroup.personIds) : undefined;
    return pair ? sharedRows(pair.films, tablePeople) : rows;
  }, [collaborations, tablePeople, rows, selectedGroup]);
  const table = useFilmsTable(tableRows, today);

  // Combined: the people whose eye is on.
  const shownLanes = useMemo(() => lanes.filter((lane) => !hiddenIds.has(lane.person.id)), [lanes, hiddenIds]);
  // Three people in lanes, one of whom worked with each of the other two: a face-off, that person's lane between the others' (see `lib/face-off`).
  const face = useMemo(() => (combined ? null : faceOff(shownLanes, collaborations)), [combined, shownLanes, collaborations]);
  const visibleLanes = useMemo(() => faceOffOrder(shownLanes, face), [shownLanes, face]);
  // The people pill's rows. A person's palette slot is their lane's position (the URL order, see `personSlots`).
  const pillPeople: PillPerson[] = useMemo(
    () =>
      lanes.map(({ person, films }, index) => ({
        person,
        slot: index,
        roles: laneSummary(films, person, includeMinor).roles,
        filmCount: films.length,
        posters: posters[index],
        visible: !hiddenIds.has(person.id),
      })),
    [lanes, includeMinor, hiddenIds, posters],
  );

  // Hiding someone changes the axis (it spans the films shown): keep the year in the middle where it is.
  const handleToggleVisible = useCallback(
    (personId: number) => {
      timelineRef.current?.rememberCenter();
      setHiddenIds((prev) => toggleHidden(prev, personId, people.map((p) => p.id)));
    },
    [people, setHiddenIds],
  );
  // Filtering can change the axis; keep the year in the middle before updating either view.
  const handleIncludeMinorChange = useCallback((next: boolean) => {
    timelineRef.current?.rememberCenter();
    setPrefs({ includeMinor: next });
  }, [setPrefs]);
  const handleShowAllChange = useCallback((next: boolean) => setPrefs({ showAll: next }), [setPrefs]);

  // The film's card, node or row that was pressed is the opener the panel hands focus back to (see `rememberOpener`): the track is a scroller that takes focus
  // in Safari, which does not focus a pressed button.
  const handleSelect = useCallback((id: number, trigger?: HTMLElement) => {
    rememberOpener(trigger ?? null);
    setPanel(openFilm(id));
  }, [setPanel]);

  // The panel's Previous and Next (and a swipe on a phone): the films either side of the open one, of those the page shows. The opener stays the control that
  // opened the panel, so closing it hands focus back there.
  const handleStepFilm = useCallback((id: number) => setPanel(openFilm(id)), [setPanel]);
  const openFilmId = filmIdOf(panel);
  const neighbours = useMemo(() => {
    if (openFilmId === null) return undefined;
    // Table navigation follows the selected collaboration in the exact order currently shown (and exported).
    if (view === "table") {
      return orderedFilmNeighbours(table.rows, openFilmId);
    }
    // A trio's connectors include pairwise work, not just the all-person intersection.
    const sharedIds = new Set(multi ? collaborations.flatMap((pair) => pair.films.map((film) => film.id)) : []);
    return filmNeighbours(
      visibleLanes.flatMap((lane) => lane.films.map((film) => ({ id: film.id, releaseDate: film.releaseDate, shared: sharedIds.has(film.id) }))),
      openFilmId,
    );
  }, [openFilmId, multi, collaborations, visibleLanes, view, table.rows]);

  const handleOpenPerson = useCallback((id: number, trigger?: Element | null) => {
    rememberOpener(trigger ?? null);
    setPanel(openPerson(id));
  }, [setPanel]);

  // The names in the Clippings tab, the hero and the people pill's rows open the same person panel, with the same roles.
  const personPanel: PersonPanelAccess = useMemo(
    () => ({
      entries: pillPeople.map(({ person, roles, posters }) => ({ person, roles, posters })),
      open: handleOpenPerson,
    }),
    [pillPeople, handleOpenPerson],
  );

  // The shell hands focus back to the opener itself (see SidePanel); this only closes.
  const handleClose = useCallback(() => setPanel(null), [setPanel]);

  // The years of the films a shared link is about (the ones its preview card shows): the Share menu's Period
  // choices, and what the page's own `?from=&to=` is resolved against, so the server and the browser agree.
  const filmYears = useMemo(() => cardFilms(timelines, today).films.map((film) => film.year), [timelines, today]);
  const periodSpan = useMemo(() => spanOfYears(filmYears), [filmYears]);
  const period = useMemo(() => resolvePeriod(urlPeriod, periodSpan), [urlPeriod, periodSpan]);

  // The link opens the default view, so the share text counts the non-minor films, not what the toggle shows.
  const soloFilmCount = timelines[0].films.filter((film) => !film.minor).length;
  const share = useMemo<ShareInput>(
    () => ({ people, count: multi ? shared.length : soloFilmCount, years: filmYears }),
    [people, multi, shared.length, soloFilmCount, filmYears],
  );

  // The page bar's views are links to this page's addresses (the period kept): the Timeline, Table and Clippings are panels of this page, which the
  // bar chooses in place with a plain click; Focus (the same page on `?view=depth`) is another render of it, so a link that navigates.
  const hrefFor = useCallback((next: PageView) => pageViewHref(pathname, search, next), [pathname, search]);
  const selectView = useCallback(
    (next: PageView) => {
      if (next === view || next === "depth") return;
      setRevealTick((tick) => tick + 1);
      setView(next);
    },
    [view, setView, setRevealTick],
  );

  const exportList = useMemo(
    () => ({ films: table.rows, today, names: tablePeople.map((person) => person.name) }),
    [table.rows, today, tablePeople],
  );

  // The note over the panels: it says what the page is showing and takes the period away. Its line is kept (see `FilmsSection`),
  // so that choosing a period with the brush does not push the timeline down.
  const periodNote = period && (
    <p>
      Showing <span className="font-semibold text-strong">{periodLabel(period)}</span>
      <span aria-hidden="true" className="mx-2 text-muted">
        &middot;
      </span>
      <button
        type="button"
        onClick={() => setPeriod(null)}
        className="cursor-pointer rounded text-strong underline-offset-2 hover:underline"
      >
        Show full career
      </button>
    </p>
  );

  const timeline = (
    <Timeline
      ref={timelineRef}
      active={view === "timeline"}
      lanes={visibleLanes}
      collaborations={collaborations}
      combined={combined}
      hubId={face?.hubId ?? null}
      showAll={showAll}
      people={people}
      includeMinor={includeMinor}
      today={today}
      selectedId={filmIdOf(panel)}
      onSelect={handleSelect}
      onOpenPerson={handleOpenPerson}
      period={period}
      periodSpan={periodSpan}
      periodYears={filmYears}
      onPeriodChange={setPeriod}
    />
  );

  return (
    <>
      {/*
        The page bar, the same on every view of the page, and the Depth view's too (see `PeopleBar`): fixed to the top of the screen, over the page, whose
        top the page's content clears (`pt-[4.5rem]`). The site's header is hidden on these pages (globals.css). It is before the page's content, so first in the tab order.
      */}
      <PeopleBar
        people={pillPeople}
        onOpenPerson={handleOpenPerson}
        // The eyes are the pill's, where the films they show and hide are: the Timeline of several people (the Table and Clippings list films the
        // eyes do not change, and Focus draws them all).
        onToggleVisible={multi && view === "timeline" ? handleToggleVisible : undefined}
        // The expanded banner belongs to Films alone. Every flat view opens with the compact people/navigation bar.
        hero={{ subtitle: "", collapsed: true, body: null }}
        clippings={clippingsTab}
        view={view}
        hrefFor={hrefFor}
        onSelect={selectView}
        showAll={showAll}
        onShowAllChange={handleShowAllChange}
        includeMinor={includeMinor}
        onIncludeMinorChange={handleIncludeMinorChange}
        settingsMessage={showingMessage(view === "table" ? tableRows.length : rows.length, multi)}
        share={share}
        exportList={exportList}
        backdrop
      />
      {/*
        The headline, for screen readers and search engines only (sr-only): the names and the film count the table lists (it follows the checkbox, like
        the table does; the server renders the default, the checkbox off, so the first client render matches). The page's content starts under the bar
        (about 4rem tall, over the top of the page).
      */}
      <PageHeadline people={people} count={rows.length} />
      {/* As wide as the page, with the bar's own gutter (12px): the Timeline spans it, and the Table and Quotes keep a reading column (see `FilmsSection`). Its top is under the bar (4.5rem), or under the title of the expanded hero when that wraps to more lines (see `PeopleBar`). */}
      <div className="w-full min-w-0 px-3 pb-8 pt-[max(4.5rem,var(--people-bar-top,0px))]">
        {/* The combined timeline's colours, as custom properties (src/lib/person-colors.ts): the hover card is in a portal. */}
        {multi && <style>{personColorCss(paletteHexes)}</style>}

        {multi ? (
          <Together
            people={people}
            tablePeople={tablePeople}
            timelineEmpty={people.length > 2 ? groups.length === 0 && rows.length === 0 : rows.length === 0}
            rows={tableRows}
            table={table}
            revealTick={revealTick}
            tableControls={people.length > 2 ? (
              <CollaborationFilters
                peopleCount={people.length}
                allCount={rows.length}
                groups={groups}
                selected={selectedGroup?.key ?? null}
                onChange={setChosenGroup}
              />
            ) : undefined}
            minorExtra={minorExtra}
            upcomingExtra={upcomingExtra}
            note={periodNote}
            timeline={timeline}
            onSelect={handleSelect}
            clippings={voicedClippings}
            critics={critics}
            personPanel={personPanel}
          />
        ) : (
          <FilmsSection
            headingId="films"
            together={false}
            rows={rows}
            caption={`Films ${people[0].name} worked on`}
            table={table}
            revealTick={revealTick}
            note={periodNote}
            empty={
              <>
                No films found on TMDB.
                {soloMinorExtra > 0 && ` Turning on "${MINOR_TOGGLE_LABEL}" would add ${soloMinorExtra}.`}
              </>
            }
            timeline={timeline}
            onSelect={handleSelect}
          />
        )}
      </div>
      <FilmPanel filmId={filmIdOf(panel)} peopleInView={people} onClose={handleClose} neighbours={neighbours} onStep={handleStepFilm} />
      <PersonPanel
        entry={personPanel.entries.find((entry) => entry.person.id === personIdOf(panel)) ?? null}
        peopleInView={people}
        onClose={handleClose}
      />
    </>
  );
}
