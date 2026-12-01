import type { CollaborationGroup } from "@/lib/collaboration-groups";
import { cn } from "./cn";

/** Native buttons, styled as tabs, that switch the rows of one table without resetting its sort. */
export function CollaborationFilters({ peopleCount, allCount, groups, selected, onChange }: {
  peopleCount: number;
  allCount: number;
  groups: readonly CollaborationGroup[];
  selected: string | null;
  onChange: (key: string | null) => void;
}) {
  const choices = [{ key: null, label: `All ${peopleCount}`, count: allCount }, ...groups];
  return (
    <div role="group" aria-label="Filter collaborations" className="mb-4 flex flex-wrap gap-x-4 gap-y-1 border-b border-border">
      {choices.map(({ key, label, count }) => (
        <button
          key={key ?? "all"}
          type="button"
          aria-pressed={selected === key}
          title={`${count} ${count === 1 ? "film" : "films"}`}
          onClick={() => onChange(key)}
          className={cn(
            "-mb-px inline-flex cursor-pointer items-center gap-2 border-b-2 px-1 py-2.5 text-sm font-medium",
            selected === key ? "border-strong text-strong" : "border-transparent text-muted hover:border-muted hover:text-strong",
          )}
        >
          {label}{" "}<span className="text-xs tabular-nums text-muted">{count}<span className="sr-only"> {count === 1 ? "film" : "films"}</span></span>
        </button>
      ))}
    </div>
  );
}
