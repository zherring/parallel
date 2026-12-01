"use client";

import type { ReactNode } from "react";
import type { OpenPerson } from "@/lib/side-panel";
import type { PersonSummary } from "@/lib/types";
import { cn } from "./cn";

interface PersonBioProps {
  person: PersonSummary;
  onOpen: OpenPerson;
  /** Use the person's name as the opener, without a teaser. Works even when no biography is available. */
  nameTrigger?: boolean;
  /** With `nameTrigger`: what the opener says in place of the full name ("Spielberg"); the panel still opens on the full name. */
  label?: string;
  /**
   * Just a "More" button, to set after a biography the caller shows itself (the masthead of a page of one person, which sets the start of it whole): it opens the same
   * panel, whose full biography is the rest. It says "More" and is named "More about <name>"; works even when no biography is available, and sits in the line of text.
   */
  moreTrigger?: boolean;
  /**
   * The person's portrait (a `PersonAvatar`) as the opener, for a row that shows one beside the name: it opens the same panel. It is a button
   * of its own that is out of the Tab order, since the name beside it (`nameTrigger`) is the keyboard's way in; it takes the mouse and the touch.
   */
  portrait?: ReactNode;
  /** With `portrait`: classes for the portrait's button, after its own, so that its corners (and its focus ring's) are the portrait's: round by default. */
  portraitClassName?: string;
}

/** Name, portrait or inline More trigger for the shared person-details panel; no lane teaser. */
export function PersonBio({ person, onOpen, nameTrigger = false, label, moreTrigger = false, portrait, portraitClassName }: PersonBioProps) {

  if (portrait) {
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Details for ${person.name}`}
        title={`Details for ${person.name}`}
        tabIndex={-1}
        onClick={(event) => onOpen(person.id, event.currentTarget)}
        className={cn("inline-flex cursor-pointer", portraitClassName ?? "rounded-full")}
      >
        {portrait}
      </button>
    );
  }

  if (moreTrigger) {
    return (
      <button
        type="button"
        data-person-more
        aria-haspopup="dialog"
        onClick={(event) => onOpen(person.id, event.currentTarget)}
        className="inline-flex cursor-pointer rounded font-medium text-strong underline-offset-2 hover:underline"
      >
        More<span className="sr-only"> about {person.name}</span>
      </button>
    );
  }

  if (nameTrigger) {
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        // A title, not an aria-label: the button is the content of its row's heading and of a lane
        // region's name, and a label would name both "Details for ...". The title is only a description.
        title={`Details for ${person.name}`}
        onClick={(event) => onOpen(person.id, event.currentTarget)}
        className="cursor-pointer rounded text-left text-strong underline-offset-2 hover:underline"
      >
        {label ?? person.name}
      </button>
    );
  }

  return null;
}
