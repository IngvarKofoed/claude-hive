// The activity line that moves (docs/specs/2026-12-01-a-thinking-line-that-moves.md). jsdom can't run CSS animations, so
// the motion itself is checked through the module's and the tokens' source.
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityLine } from "./ActivityLine";
import { HIVE_CELLS, HiveMark } from "./HiveMark";

const REDUCED = "(prefers-reduced-motion: reduce)";
const LIGHT = ":root";
const DARK = ':root[data-theme="dark"]';
const raw = (files: Record<string, string>) => Object.values(files)[0]!;
const tokens = raw(import.meta.glob<string>("../styles/tokens.css", { query: "?raw", import: "default", eager: true }));
const css = raw(import.meta.glob<string>("./ActivityLine.module.css", { query: "?raw", import: "default", eager: true }));

function tokenValues(selector: string, name: string): string[] {
  const withoutComments = tokens.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.trim() === selector)
    .flatMap((m) => [...m[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)])
    .filter((d) => d[1] === name)
    .map((d) => d[2]!.trim());
}

/** A token's value in a theme, following var() references (dark falls back to light). */
function resolve(theme: "light" | "dark", name: string): string {
  const own = theme === "dark" ? tokenValues(DARK, name) : [];
  const value = (own.length ? own : tokenValues(LIGHT, name)).at(-1)!;
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  return ref ? resolve(theme, ref[1]!) : value;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function fakeMotion(reduced: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const query = {
    matches: reduced,
    media: REDUCED,
    addEventListener: (_t: string, l: (event: MediaQueryListEvent) => void) => listeners.add(l),
    removeEventListener: (_t: string, l: (event: MediaQueryListEvent) => void) => listeners.delete(l),
  };
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: vi.fn(() => query) });
  return {
    set(next: boolean) {
      query.matches = next;
      act(() => listeners.forEach((l) => l({ matches: next, media: REDUCED } as MediaQueryListEvent)));
    },
  };
}

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
  localStorage.clear();
});

describe("ActivityLine", () => {
  it("working: one hidden logo of the hive's three cells, then the words in one span", () => {
    const { container } = render(<ActivityLine text="Thinking…" working />);
    const p = container.querySelector("p")!;
    expect(p.hasAttribute("data-working")).toBe(true);
    expect(p.hasAttribute("data-still")).toBe(false);
    const svgs = p.querySelectorAll("svg");
    expect(svgs).toHaveLength(1);
    expect(svgs[0]!.getAttribute("aria-hidden")).toBe("true");
    expect(svgs[0]!.getAttribute("focusable")).toBe("false");
    const polygons = [...svgs[0]!.querySelectorAll("polygon")];
    expect(polygons.map((x) => x.getAttribute("points"))).toEqual(HIVE_CELLS.map((c) => c.points));
    expect(polygons[0]!.getAttribute("class")).toMatch(/top/);
    expect(polygons[1]!.getAttribute("class")).toMatch(/left/);
    expect(polygons[2]!.getAttribute("class")).toMatch(/right/);
    expect(p.querySelectorAll("span")).toHaveLength(1);
    expect(p.lastElementChild!.tagName).toBe("SPAN");
  });

  it("keeps the same elements while its words change, so the band doesn't restart", () => {
    const { container, rerender } = render(<ActivityLine text="Thinking…" working />);
    const p = container.querySelector("p");
    const svg = container.querySelector("svg");
    const span = container.querySelector("span");
    for (const text of ["reading src/x.ts…", "Thinking…"]) {
      rerender(<ActivityLine text={text} working />);
      expect(container.querySelector("p")).toBe(p);
      expect(container.querySelector("svg")).toBe(svg);
      expect(container.querySelector("span")).toBe(span);
      expect(span!.textContent).toBe(text);
    }
  });

  it("not working: only the words, with no logo and no data-working", () => {
    const { container } = render(<ActivityLine text="Waiting for the limit · resets 15:50" working={false} />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("p")!.hasAttribute("data-working")).toBe(false);
    expect(screen.getByText("Waiting for the limit · resets 15:50")).toBeTruthy();
  });

  it("reads as its words only", () => {
    const { container } = render(<ActivityLine text="Thinking…" working />);
    expect(container.querySelector("p")!.textContent).toBe("Thinking…");
    expect(screen.getByText("Thinking…").tagName).toBe("SPAN");
  });

  it("under Reduce motion it carries data-still and keeps its logo, flipping live without remounting", () => {
    const motion = fakeMotion(true);
    const { container } = render(<ActivityLine text="Thinking…" working />);
    const p = container.querySelector("p")!;
    expect(p.hasAttribute("data-still")).toBe(true);
    expect(container.querySelector("svg")).not.toBeNull();
    motion.set(false);
    expect(p.hasAttribute("data-still")).toBe(false);
    motion.set(true);
    expect(p.hasAttribute("data-still")).toBe(true);
    expect(container.querySelector("p")).toBe(p);
  });

  it("ignores Settings' Animation switch", () => {
    localStorage.setItem("hive.animation", "off");
    const { container } = render(<ActivityLine text="Thinking…" working />);
    const p = container.querySelector("p")!;
    expect(p.hasAttribute("data-working")).toBe(true);
    expect(p.hasAttribute("data-still")).toBe(false);
  });

  it("draws HiveMark's own cells", () => {
    const { container } = render(<HiveMark />);
    expect([...container.querySelectorAll("polygon")].map((x) => x.getAttribute("points"))).toEqual(
      HIVE_CELLS.map((c) => c.points),
    );
  });
});

describe("ActivityLine's style", () => {
  it("colors the cells like the header's mark", () => {
    expect(css).toMatch(/\.top\s*\{[^}]*fill:\s*var\(--color-logo-accent\)[^}]*stroke:\s*var\(--color-logo-accent\)/);
    expect(css).toMatch(/\.left,\s*\.right\s*\{[^}]*fill:\s*var\(--color-logo\)[^}]*stroke:\s*var\(--color-logo\)/);
  });

  it("has two keyframes, on opacity and on background-position", () => {
    const frames = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\n\})/g)];
    expect(frames).toHaveLength(2);
    expect(frames[0]![2]).toMatch(/opacity/);
    expect(frames[0]![2]).not.toMatch(/background-position/);
    expect(frames[1]![2]).toMatch(/background-position/);
    expect(frames[1]![2]).not.toMatch(/opacity/);
  });

  it("offsets right and left by negative thirds of a turn", () => {
    expect(css).toMatch(/\.right\s*\{\s*animation-delay:\s*calc\(var\(--activity-logo-turn\) \* -2 \/ 3\)/);
    expect(css).toMatch(/\.left\s*\{\s*animation-delay:\s*calc\(var\(--activity-logo-turn\) \/ -3\)/);
  });

  it("paints the words with a muted gradient and the band, clipped to the text", () => {
    expect(css).toMatch(/linear-gradient[\s\S]*var\(--color-text-muted\)[\s\S]*var\(--color-activity-band\)[\s\S]*var\(--color-text-muted\)/);
    expect(css).toMatch(/background-clip:\s*text/);
    expect(css).toMatch(/-webkit-background-clip:\s*text/);
  });

  it("stills both animations and drops the gradient for plain muted words under data-still", () => {
    expect(css).toMatch(/\[data-still\] \.top,[\s\S]*\[data-still\] \.right\s*\{\s*animation:\s*none/);
    expect(css).toMatch(/\[data-still\] \.words\s*\{\s*animation:\s*none;\s*background:\s*none;\s*color:\s*var\(--color-text-muted\)/);
  });
});

describe("ActivityLine's tokens", () => {
  it("light holds the five, dark only the band", () => {
    expect(tokenValues(LIGHT, "--color-activity-band")).toEqual(["#c4c3bb"]);
    expect(tokenValues(LIGHT, "--activity-logo-size")).toEqual(["18px"]);
    expect(tokenValues(LIGHT, "--activity-logo-dim")).toEqual(["0.3"]);
    expect(tokenValues(LIGHT, "--activity-logo-turn")).toEqual(["2400ms"]);
    expect(tokenValues(LIGHT, "--activity-sweep")).toEqual(["2600ms"]);
    expect(tokenValues(DARK, "--color-activity-band")).toEqual(["#f2f2f2"]);
    for (const name of ["--activity-logo-size", "--activity-logo-dim", "--activity-logo-turn", "--activity-sweep"]) {
      expect(tokenValues(DARK, name)).toEqual([]);
    }
  });

  it("the band is lighter than the muted words in both themes", () => {
    for (const theme of ["light", "dark"] as const) {
      expect(luminance(resolve(theme, "--color-activity-band"))).toBeGreaterThan(
        luminance(resolve(theme, "--color-text-muted")),
      );
    }
  });
});
