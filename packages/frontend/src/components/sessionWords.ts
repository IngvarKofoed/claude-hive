import { LANES, type SessionSummary } from "@hive/shared";

const ROLE_NAMES: Record<string, string> = {
  "product-owner": "Product owner",
  setup: "Setup",
  seeder: "Seeder",
  designer: "Designer",
  "spec-writer": "Spec writer",
  "spec-reviewer": "Spec reviewer",
  planner: "Planner",
  developer: "Developer",
  reviewer: "Reviewer",
  tester: "Tester",
  committer: "Committer",
};

/** A role's slug as words: "spec-writer" is "Spec writer". An unknown slug has its dashes turned to spaces. */
export function roleName(slug: string): string {
  const known = ROLE_NAMES[slug];
  if (known) return known;
  const words = slug.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const laneName = (lane: string) => LANES.find((l) => l.id === lane)?.name ?? lane;

/** `<Role> · <Lane> · <label>`, the label left out when there is none. */
export function sessionName(session: Pick<SessionSummary, "role" | "lane" | "label">): string {
  return [roleName(session.role), laneName(session.lane), session.label].filter(Boolean).join(" · ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An ISO time in the viewer's own time zone, as "27 Nov 09:12". */
export function startedText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** "1 turn" or "4 turns". */
export function turnsText(n: number): string {
  return `${n} ${n === 1 ? "turn" : "turns"}`;
}

/** "1 spec keeper turn", "2 spec amender turns". */
export function ridesText(rides: SessionSummary["rides"]): string[] {
  return rides.map((r) => `${r.count} ${r.who} ${r.count === 1 ? "turn" : "turns"}`);
}

/** The turns, with the rides after them; null for a session from before turns were recorded. */
export function turnsLine(session: Pick<SessionSummary, "turns" | "rides">): string | null {
  if (session.turns === null) return null;
  return [turnsText(session.turns), ...ridesText(session.rides)].join(", ");
}

/** A model id's family, capitalized ("claude-opus-5-5" is "Opus"); the raw id when it names none. */
export function modelName(model: string | null): string | null {
  if (!model) return null;
  const family = /opus|sonnet|haiku|fable/i.exec(model)?.[0];
  return family ? family.charAt(0).toUpperCase() + family.slice(1).toLowerCase() : model;
}

/** "22 s", "6 min 40 s", "38 min", "1 h 5 min". */
export function durationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 10) {
    const seconds = total % 60;
    return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
  }
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
}

export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** "Conversation session", "Work session", "One-off session". */
export function kindText(kind: string): string {
  const k = kind.charAt(0).toUpperCase() + kind.slice(1);
  return `${k} session`;
}

/** A word as the shell reads it: left bare when it's only safe characters, else single-quoted. */
export function shellQuote(word: string): string {
  return /^[A-Za-z0-9_\/.+@%:,-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
}

/** The command that opens a copy of the session in a terminal, from the folder Claude Code files it under. */
export function resumeCommand(cwd: string | null, sessionId: string): string {
  return `${cwd ? `cd ${shellQuote(cwd)} && ` : ""}claude --resume ${shellQuote(sessionId)} --fork-session`;
}
