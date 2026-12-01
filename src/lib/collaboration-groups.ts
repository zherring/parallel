import { faceOff, type FaceOffLane } from "@/lib/face-off";
import type { PersonRef } from "@/lib/lanes";
import type { PairShared } from "@/lib/shared";
import { headingNames } from "@/lib/short-name";

export interface CollaborationGroup {
  key: string;
  label: string;
  personIds: [number, number];
  count: number;
}

/** A face-off compares the hub's two collaborations; other pages offer each non-empty pair. Timeline visibility never changes these groups. */
export function collaborationGroups(lanes: readonly (FaceOffLane & { person: PersonRef })[], pairs: readonly PairShared[]): CollaborationGroup[] {
  const hubId = faceOff(lanes, pairs)?.hubId;
  const names = headingNames(lanes.map((lane) => lane.person), true);
  const nameById = new Map(lanes.map((lane, index) => [lane.person.id, names[index]]));
  return pairs
    .filter(({ a, b, films }) => films.length > 0 && (hubId === undefined || a === hubId || b === hubId))
    .map(({ a, b, films }) => ({
      key: [a, b].sort((x, y) => x - y).join("+"),
      label: `${nameById.get(a)} & ${nameById.get(b)}`,
      personIds: [a, b],
      count: films.length,
    }));
}

/** Missing/invalid selections prefer a non-empty pair only when All is empty. Explicit All stays empty. */
export function selectedCollaborationGroup(groups: readonly CollaborationGroup[], allCount: number, value: string | null): CollaborationGroup | null {
  if (value === "all") return null;
  return groups.find((group) => group.key === value) ?? (allCount === 0 ? groups[0] ?? null : null);
}
