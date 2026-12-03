import { howToVerify, whatYouGet } from "@hive/shared";
import type { CheckRound } from "@hive/shared";

export interface GuideBullet {
  text: string;
  /** The tester's evidence for a bullet it failed or couldn't verify; null when it has no matching result. */
  reason: string | null;
}

export interface Guide {
  whatYouGet: string | null;
  /** The bullets left for you: everything the tester didn't pass. */
  yours: GuideBullet[];
  /** The bullets the tester passed. */
  passed: string[];
  /** The Check round the tester's results come from; null when there's no tester's result to cite. */
  round: number | null;
  /** Why the tester's results are missing, when they are. */
  why: string | null;
}

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/** Pairs the spec's How-to-verify bullets with the last Check round's tester results, by text. */
export function testGuide(specText: string | null, check: CheckRound | null): Guide {
  const bullets = howToVerify(specText);
  const base = { whatYouGet: whatYouGet(specText) };
  const tester = check?.tester ?? null;
  if (!check || !tester || tester.outcome !== "checked") {
    const why = !check
      ? "No Check round is kept."
      : !tester
        ? "Check ran no tester in this round."
        : tester.reason;
    return { ...base, yours: bullets.map((text) => ({ text, reason: null })), passed: [], round: null, why };
  }
  const results = new Map(tester.bullets.map((b) => [collapse(b.text), b]));
  const yours: GuideBullet[] = [];
  const passed: string[] = [];
  for (const text of bullets) {
    const found = results.get(collapse(text));
    if (found?.result === "pass") passed.push(text);
    else yours.push({ text, reason: found ? found.evidence : null });
  }
  return { ...base, yours, passed, round: check.round, why: null };
}
