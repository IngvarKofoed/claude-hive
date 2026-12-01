import type { CardSummary } from "@hive/shared";
import { inProgress } from "./cardBadge";

/** What a project's row in the Projects selector counts (docs/specs/2026-12-01-ideas-and-in-progress-counts-in-the-proj.md). */
export interface ProjectCounts {
  /** Cards in Ideas. */
  ideas: number;
  /** Cards from Refine through Ship, whatever their state. */
  inProgress: number;
}

export type CountBucket = "ideas" | "progress" | null;

export interface CountRecord {
  projectId: string;
  bucket: CountBucket;
}

const NONE: ProjectCounts = { ideas: 0, inProgress: 0 };

/** Which number a card counts in: Ideas, in progress, or neither (Done). */
export function bucketOf(card: CardSummary): CountBucket {
  if (card.lane === "ideas") return "ideas";
  return inProgress(card) ? "progress" : null;
}

/** "2 ideas, 3 in progress" · "1 idea, 0 in progress" */
export function countsWords({ ideas, inProgress: progress }: ProjectCounts): string {
  return `${ideas} ${ideas === 1 ? "idea" : "ideas"}, ${progress} in progress`;
}

export function tallyCounts(records: Iterable<CountRecord>): ReadonlyMap<string, ProjectCounts> {
  const map = new Map<string, ProjectCounts>();
  for (const { projectId, bucket } of records) {
    if (bucket === null) continue;
    const entry = map.get(projectId) ?? { ideas: 0, inProgress: 0 };
    if (bucket === "ideas") entry.ideas++;
    else entry.inProgress++;
    map.set(projectId, entry);
  }
  return map;
}

export function countsOf(map: ReadonlyMap<string, ProjectCounts>, projectId: string): ProjectCounts {
  return map.get(projectId) ?? NONE;
}
