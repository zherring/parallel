import { bestKnownChips, mainRoleLabels, type HeroPeopleNote } from "@/lib/pair-hero";
import { departmentLabel } from "@/lib/person-labels";
import { isReleased } from "@/lib/released";
import type { PersonTimeline } from "@/lib/types";

/**
 * The search results' name / role / known-for pattern, using filmographies already loaded for the page.
 * Only a final fallback for several people: one person's existing biography fallback stays unchanged.
 * Roles come from major released credits (then TMDB's department); notable titles are their two most-voted
 * major released films, not just this pairing's shared films. No requests or generated biography copy.
 */
export function heroPeopleNote(timelines: readonly PersonTimeline[], today: string): HeroPeopleNote | null {
  if (timelines.length < 2) return null;
  const released = timelines.map((timeline) => ({
    ...timeline,
    films: timeline.films.filter((film) => !film.minor && isReleased(film.releaseDate, today)),
  }));
  const roles = mainRoleLabels(released, null, false);
  return {
    kind: "people",
    people: released.map(({ person, films }, index) => {
      const seen = new Set<number>();
      const notable = bestKnownChips(films).filter((film) => {
        if (!film.title.trim() || seen.has(film.id)) return false;
        seen.add(film.id);
        return true;
      }).slice(0, 2);
      return {
        id: person.id,
        name: person.name,
        role: roles[index] || departmentLabel(person.knownFor),
        films: notable.map(({ id, title }) => ({ id, title })),
      };
    }),
  };
}
