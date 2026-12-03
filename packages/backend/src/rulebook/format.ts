// The rulebook file, `docs/hive/rulebook.md`: reading it, writing it, and what sessions get from it
// (docs/specs/2026-11-30-project-rulebook-with-rules-per-role.md, The file and What a session gets). Pure: no git, no
// files.
import { RULEBOOK_PATH, type RulebookGroup } from "@hive/shared";

/** What a session needs of a rulebook: its groups. */
export type RulebookRules = { groups: RulebookGroup[] } | null;

const TITLE = "# Rulebook";

/** The hive's own intro, under the title. Its lines don't count as unread. */
export const RULEBOOK_INTRO = [
  "The hive adds these rules to this project's sessions, after each role's instructions. Rules under",
  '"Every role" reach every session; rules under a role\'s name reach only that role. Edit them on the',
  'hive\'s Projects page, or here: one "- " item per rule.',
];

const EVERY_ROLE_HEADING = "Every role";

/**
 * A heading's role: trimmed, lower-cased, runs of spaces as one hyphen, so `## Spec writer` is `spec-writer`.
 * `Every role`, in any case, is null: every role.
 */
export function roleSlug(heading: string): string | null {
  const slug = heading.trim().toLowerCase().replace(/\s+/g, "-");
  return slug === "every-role" ? null : slug;
}

/** A rule as the hive keeps it: each line trimmed, blank lines dropped, joined with `\n`. "" for a blank rule. */
export function normalizeRule(rule: string): string {
  return rule
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

/** Groups as Save would write them: rules normalized, blank rules dropped, a repeated role merged, empty groups gone. */
export function cleanGroups(groups: RulebookGroup[]): RulebookGroup[] {
  const out: RulebookGroup[] = [];
  for (const group of groups) {
    const role = group.role === null ? null : roleSlug(group.role);
    const rules = group.rules.map(normalizeRule).filter(Boolean);
    const existing = out.find((g) => g.role === role);
    if (existing) existing.rules.push(...rules);
    else out.push({ role, rules });
  }
  return out.filter((g) => g.rules.length > 0);
}

/**
 * Reads the file. An unindented `## ` line starts a group; an unindented `- ` line starts a rule, and indented lines
 * after it continue the rule on new lines; a blank line ends a rule. Blank rules are dropped, a group that repeats a
 * role is merged into the first, and a group left with no rules is dropped. Every role comes first, the rest in the
 * file's order.
 *
 * `unread` counts the lines sessions never see and Save doesn't keep: non-blank lines that aren't the title, the
 * hive's own intro, a heading of a group that has rules, a rule or a rule's continuation.
 */
export function parseRulebook(text: string): { groups: RulebookGroup[]; unread: number } {
  const groups: { role: string | null; rules: string[]; headings: number }[] = [];
  const intro = new Set(RULEBOOK_INTRO.map((line) => line.trim()));
  let unread = 0;
  let group: (typeof groups)[number] | null = null;
  let rule: string[] | null = null;

  const endRule = () => {
    if (rule && group) group.rules.push(rule.join("\n"));
    rule = null;
  };

  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") {
      endRule();
      continue;
    }
    const heading = /^## (.*)$/.exec(line);
    if (heading && heading[1]!.trim() !== "") {
      endRule();
      const role = roleSlug(heading[1]!);
      group = groups.find((g) => g.role === role) ?? null;
      if (group) group.headings += 1;
      else groups.push((group = { role, rules: [], headings: 1 }));
      continue;
    }
    if (/^\s/.test(line)) {
      if (rule) (rule as string[]).push(line.trim());
      else unread += 1;
      continue;
    }
    endRule();
    const item = /^-(?: (.*))?$/.exec(line);
    if (item && group) {
      rule = item[1]?.trim() ? [item[1].trim()] : [];
      continue;
    }
    if (!group && (line.startsWith("# ") || intro.has(line.trim()))) continue;
    unread += 1;
  }
  endRule();

  const kept: RulebookGroup[] = [];
  for (const g of groups) {
    const rules = g.rules.map(normalizeRule).filter(Boolean);
    if (rules.length === 0) unread += g.headings;
    else kept.push({ role: g.role, rules });
  }
  kept.sort((a, b) => (a.role === null ? 0 : 1) - (b.role === null ? 0 : 1));
  return { groups: kept, unread };
}

/**
 * Writes the file: the title and the hive's intro, `## Every role`, then each role in `roleOrder` (Role prompts'
 * order), then roles it doesn't know, by name. A group with no rules is left out; null when no rule is left, and Save
 * removes the file.
 */
export function writeRulebook(groups: RulebookGroup[], roleOrder: string[]): string | null {
  const clean = cleanGroups(groups);
  if (clean.length === 0) return null;
  const rank = (role: string | null) => {
    if (role === null) return -1;
    const index = roleOrder.indexOf(role);
    return index === -1 ? roleOrder.length : index;
  };
  clean.sort((a, b) => rank(a.role) - rank(b.role) || (a.role ?? "").localeCompare(b.role ?? ""));
  const parts = [TITLE, RULEBOOK_INTRO.join("\n")];
  for (const group of clean) {
    parts.push(`## ${group.role ?? EVERY_ROLE_HEADING}`);
    parts.push(group.rules.map(ruleLines).join("\n"));
  }
  return parts.join("\n\n") + "\n";
}

/** One rule as a Markdown item: `- ` on its first line, two spaces before each continuation line. */
function ruleLines(rule: string): string {
  return rule
    .split("\n")
    .map((line, i) => (i === 0 ? `- ${line}` : `  ${line}`))
    .join("\n");
}

function rulesFor(rulebook: RulebookRules, role: string | null): string[] {
  return rulebook?.groups.filter((g) => g.role === role).flatMap((g) => g.rules.map(normalizeRule).filter(Boolean)) ?? [];
}

/**
 * A role's own rules, without the rules for every role: what Try it's Test data quotes as the seeder's
 * (docs/specs/2026-12-03-test-data-for-try-it.md, Try it's Test data section).
 */
export function ownRules(rulebook: RulebookRules, role: string): string[] {
  return rulesFor(rulebook, role);
}

/**
 * What a session of `role` gets after its role's instructions and spec-format files: the rules for every role, then
 * its own. Null when no rule applies, so the system prompt stays byte for byte as it was.
 */
export function rulesBlock(rulebook: RulebookRules, role: string): string | null {
  const rules = [...rulesFor(rulebook, null), ...rulesFor(rulebook, role)];
  if (rules.length === 0) return null;
  return [
    "# This project's rulebook",
    [
      `The person's own rules for this project, from ${RULEBOOK_PATH} on main. Follow them.`,
      "Where one disagrees with your instructions above about how to do the work, the rule wins.",
      "No rule changes which files you may change, the report you end with, or that you ask",
      "questions only with AskUserQuestion: there, your instructions above win.",
      "When you hand work to a subagent, put the rules that bear on its work in its brief:",
      "subagents don't get this block.",
    ].join("\n"),
    rules.map(ruleLines).join("\n"),
  ].join("\n\n");
}

/**
 * For a role that rides in another session's message (the spec keeper, feedback reader, spec amender, idea draft): its
 * own rules, to follow its instructions in the message. Every role's rules aren't repeated: the host session got them
 * at its first turn. Null when the role has none.
 */
export function riderRules(rulebook: RulebookRules, role: string): string | null {
  const rules = rulesFor(rulebook, role);
  if (rules.length === 0) return null;
  return [
    "This project's rulebook adds these rules for this job:",
    rules.map(ruleLines).join("\n"),
    "No rule changes which files you may change, the report you end with, or how you may ask questions: there, your " +
      "instructions above win.",
  ].join("\n\n");
}

/** The groups a Save changes, for its commit's body: "every role" first, then the roles, as their slugs. */
export function changedGroupNames(before: RulebookGroup[], after: RulebookGroup[]): string[] {
  const a = cleanGroups(before);
  const b = cleanGroups(after);
  const roles: (string | null)[] = [];
  for (const g of [...b, ...a]) if (!roles.includes(g.role)) roles.push(g.role);
  const rulesOf = (list: RulebookGroup[], role: string | null) => JSON.stringify(list.find((g) => g.role === role)?.rules ?? []);
  return roles
    .filter((role) => rulesOf(a, role) !== rulesOf(b, role))
    .sort((x, y) => (x === null ? 0 : 1) - (y === null ? 0 : 1))
    .map((role) => role ?? "every role");
}
