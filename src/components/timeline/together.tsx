"use client";

import type { ReactNode } from "react";
import type { VoicedClippings } from "@/lib/clippings";
import type { PairCritics } from "@/lib/critics";
import type { TableRow } from "@/lib/film-rows";
import { MINOR_TOGGLE_LABEL } from "@/lib/roles";
import type { PersonRef } from "@/lib/lanes";
import { FilmsSection } from "./films-section";
import type { PersonPanelAccess } from "@/lib/side-panel";
import type { FilmsTableModel } from "./use-films-table";

interface TogetherProps {
  people: PersonRef[];
  /** The people in the selected Table group; defaults to everyone. */
  tablePeople?: PersonRef[];
  /** The Table's films: the all-person intersection or the selected pair's shared work. */
  rows: TableRow[];
  /** The table's state, held by the page (see `FilmsSection`). */
  table: FilmsTableModel;
  /** Counts up each time the visitor chooses a view (see `FilmsSection`). */
  revealTick: number;
  /** Buttons selecting the all-person intersection or one pair's films. */
  tableControls?: ReactNode;
  /** Films that would be added by turning minor credits on; 0 when already on. */
  minorExtra: number;
  /** Films they share that are not out yet (and so not counted); only set when no film is shared yet. */
  upcomingExtra: number;
  /** The note over the section's panels (see `FilmsSection`). */
  note?: ReactNode;
  /** The Timeline panel of the section. */
  timeline: ReactNode;
  timelineEmpty?: boolean;
  onSelect: (id: number, trigger: HTMLElement) => void;
  /** The quotes the two people of the page have about each other, when it has any (see `FilmsSection`). */
  clippings?: VoicedClippings | null;
  /** What the critics have written about the collaboration, when there is any: the Clippings tab's critics' quotes and "More reading" (see `FilmsSection`). */
  critics?: PairCritics | null;
  /** The page's people and the opener for them, for the names in the Clippings tab (see `FilmsSection`). */
  personPanel?: PersonPanelAccess;
}

const joinNames = (names: string[]) => new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(names);

export function Together({
  people,
  tablePeople = people,
  rows,
  table,
  revealTick,
  tableControls,
  minorExtra,
  upcomingExtra,
  note,
  timeline,
  timelineEmpty,
  onSelect,
  clippings,
  critics,
  personPanel,
}: TogetherProps) {
  const names = tablePeople.map((p) => p.name);

  return (
    <FilmsSection
      headingId="together"
      together
      rows={rows}
      caption={`Films ${joinNames(names)} made together`}
      table={table}
      tableControls={tableControls}
      revealTick={revealTick}
      note={note}
      timeline={timeline}
      timelineEmpty={timelineEmpty}
      empty={
        <>
          No films together found on TMDB. Try adding a collaborator in a nearby role, such as the cinematographer,
          editor or a co-star.
          {minorExtra > 0 && ` Turning on "${MINOR_TOGGLE_LABEL}" would add ${minorExtra}.`}
          {upcomingExtra > 0 &&
            ` ${upcomingExtra} announced ${upcomingExtra === 1 ? "film they share is" : "films they share are"} not out yet and will count once ${upcomingExtra === 1 ? "it is" : "they are"} released.`}
        </>
      }
      onSelect={onSelect}
      clippings={clippings}
      critics={critics}
      personPanel={personPanel}
    />
  );
}
