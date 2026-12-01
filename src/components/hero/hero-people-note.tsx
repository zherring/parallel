import type { HeroPeopleNote } from "@/lib/pair-hero";
import type { OpenPerson } from "@/lib/side-panel";

/** One compact, factual introduction per person, filling the hero only when it has no authored note. */
export function HeroPeopleNoteBlock({ note, onOpenPerson }: { note: HeroPeopleNote; onOpenPerson: OpenPerson }) {
  return (
    <ul data-hero-note="people" className="m-0 min-w-0 max-w-xl list-none space-y-2 p-0 text-sm leading-relaxed text-body">
      {note.people.map((person) => (
        <li key={person.id}>
          <button
            type="button"
            className="cursor-pointer rounded-sm font-medium text-strong underline-offset-2 hover:underline"
            onClick={(event) => onOpenPerson(person.id, event.currentTarget)}
          >
            {person.name}
          </button>
          {person.role && <span className="text-muted">, {person.role.toLowerCase()}</span>}
          {person.films.length > 0 && (
            <span className="text-muted">
              {" · "}
              <span className="sr-only">Notable films: </span>
              {person.films.map((film, index) => (
                <span key={film.id}>
                  {index > 0 && ", "}<i>{film.title}</i>
                </span>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
