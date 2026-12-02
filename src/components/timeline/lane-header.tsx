import Link from "next/link";
import { TreatedPortrait } from "@/components/treated-portrait";
import { tmdbImage } from "@/lib/images";
import { initials } from "@/lib/person-labels";
import { personColor } from "@/lib/person-colors";
import type { PersonSummary } from "@/lib/types";
import type { OpenPerson } from "@/lib/side-panel";
interface LaneHeaderProps {
  person: PersonSummary;
  /** Union of the person's roles across the films shown, e.g. "Director, Writer". */
  roles: string;
  /** "Born 1962 · first film 1992 · latest 2026". */
  facts: string;
  /** Compact "1992–2026" for the narrow header. */
  span: string;
  /** Page without this person; `/` when they are the last one. */
  removeHref: string;
  /**
   * Draws the line under the lane. The header and the track each draw their own half of it
   * (rather than the lane's section drawing one border), so that the timeline's SVG, which runs
   * under the sticky header, cannot show through the one-pixel row between two lanes.
   */
  divider: boolean;
  /** A name or portrait was pressed: open the person's details in the slide-out panel. */
  onOpenPerson: OpenPerson;
  /**
   * Where the header's content sticks while the track scrolls down (a CSS length from the top of the scroller): the page bar's bottom edge, less the room the
   * header has above its content. The header is as tall as its lane, and the track opens scrolled to its baseline, so without this the top of the header, the
   * person's name, is above the screen, and what is left of it is under the page bar. Without it the content is the lane's height and scrolls with it.
   */
  pinTop?: string;
  /**
   * A deck lane's label: a larger treated portrait, full name, career years and collaboration counts, left-aligned within equal padding on every side.
   * Roles/removal stay in the top people control. Summaries wrap rather than truncate, including on phones.
   */
  summary?: readonly { text: string; color?: string }[];
  /** Three or more profiles use a shorter portrait beside the text on desktop, keeping all three lanes compact. */
  dense?: boolean;
  /** The person's original URL slot, not their reordered/visible lane index. */
  slot?: number;
  /** Their own best-known posters for the treated portrait's montage. */
  posters?: readonly string[];
}

function Avatar({ person }: { person: PersonSummary }) {
  const src = tmdbImage(person.profilePath, "w92");
  return src ? (
    <img
      src={src}
      alt=""
      width={48}
      height={48}
      loading="lazy"
      decoding="async"
      className="size-9 shrink-0 rounded-full border border-strong/20 object-cover sm:size-12"
    />
  ) : (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-xs font-semibold text-body sm:size-12 sm:text-sm"
    >
      {initials(person.name)}
    </span>
  );
}

export function LaneHeader({
  person,
  roles,
  facts,
  span,
  removeHref,
  divider,
  onOpenPerson,
  pinTop,
  summary,
  dense = false,
  slot = 0,
  posters,
}: LaneHeaderProps) {
  const compact = summary !== undefined;
  const details = [roles, facts].filter(Boolean).join(". ");

  return (
    <div
      data-lane-head
      title={details ? `${person.name}. ${details}` : person.name}
      className={`sticky left-0 z-20 w-[var(--lane-head)] shrink-0 border-r border-border bg-canvas ${compact ? "" : "pb-3"} ${divider ? "border-b" : ""}`}
    >
      {/* Everything the header says is one block that stays under the page bar while the track scrolls down (see `pinTop`); the header itself is the lane's height, and draws its borders. */}
      <div data-lane-head-pin className={`sticky flex flex-col ${compact ? "p-6" : "px-1.5 pt-7 sm:px-3 sm:pt-4"} ${pinTop === undefined ? "h-full" : ""}`} style={{ top: pinTop }}>
        <div data-lane-label>
          {!compact && (
            <Link
              href={removeHref}
              prefetch={false}
              aria-label={`Remove ${person.name}`}
              title={`Remove ${person.name}`}
              className="absolute right-0.5 top-0.5 inline-flex size-7 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-strong sm:right-1.5 sm:top-1.5"
            >
              <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
              </svg>
            </Link>
          )}

          <div className={`flex shrink-0 flex-col ${compact ? `items-start gap-3 text-left ${dense ? "sm:flex-row sm:gap-4" : ""}` : "items-center gap-1.5 text-center sm:flex-row sm:items-start sm:gap-3 sm:text-left"}`}>
            {compact ? (
              <button
                type="button"
                data-lane-portrait={person.id}
                aria-label={`Details for ${person.name}`}
                aria-haspopup="dialog"
                onClick={(event) => onOpenPerson(person.id, event.currentTarget)}
                className="inline-flex cursor-pointer rounded-sm"
              >
                <TreatedPortrait
                  personId={person.id}
                  name={person.name}
                  profilePath={person.profilePath}
                  slot={slot}
                  ringColor={personColor(slot)}
                  filmPosters={posters}
                  className={dense ? "h-[90px] w-[60px] text-base" : "h-[120px] w-[80px] text-lg"}
                />
              </button>
            ) : <Avatar person={person} />}
            <div className={`min-w-0 ${compact ? `w-full ${dense ? "sm:w-auto sm:flex-1" : ""}` : "sm:pr-5"}`}>
              <h2
                id={`person-${person.id}`}
                className={`break-words font-semibold leading-tight text-strong ${compact ? "text-sm sm:text-[15px]" : "text-[11px] sm:text-base"}`}
              >
                <button type="button" aria-haspopup="dialog" onClick={(event) => onOpenPerson(person.id, event.currentTarget)} className="cursor-pointer text-inherit [text-align:inherit] hover:underline">
                  {person.name}
                </button>
              </h2>
              {compact && span && <p data-lane-span className="mt-1.5 text-xs tabular-nums leading-snug text-muted">{span}</p>}
              {roles && !compact && <p className="mt-0.5 hidden text-xs leading-snug text-body sm:line-clamp-2">{roles}</p>}
              {compact && summary.length > 0 && (
                <ul data-lane-summary className="m-0 mt-2 list-none space-y-1 p-0 text-xs leading-snug text-muted">
                  {summary.map((line) => (
                    <li key={line.text} className="flex items-start gap-1.5">
                      {line.color && <span aria-hidden className="mt-1 size-1.5 shrink-0 rounded-full" style={{ backgroundColor: line.color }} />}
                      <span className="min-w-0 break-words">{line.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {facts && !compact && <p className="mt-2 hidden shrink-0 text-xs leading-snug text-muted sm:block">{facts}</p>}
          {span && !compact && <p className="mt-1 shrink-0 text-center text-[10px] tabular-nums text-muted sm:hidden">{span}</p>}
        </div>
      </div>
    </div>
  );
}
