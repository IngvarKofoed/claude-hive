// The comb on Home (docs/specs/2026-11-30-empty-home-animation.md): when it shows, how it leaves under an entry that
// arrives, how it grows back, Reduce motion, and the switch turned off in another tab. Home's list is driven directly
// through a mocked useForYou; the header and the In progress column are left out, since they load on their own.
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ForYouItem } from "@hive/shared";
import type { ForYouValue } from "../components/forYou";

let value: ForYouValue;

vi.mock("../components/forYou", () => ({
  useForYou: () => value,
  ForYouProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("../components/Header", () => ({ Header: () => null }));
vi.mock("../components/InProgressColumn", () => ({ InProgressColumn: () => null }));

import { ANIMATION_KEY, storeAnimation } from "../components/animation";
import { ThemeProvider } from "../components/theme";
import { ForYou } from "./ForYou";

const LINE = "Nothing is waiting for you. Everything is running on its own.";

const item: ForYouItem = {
  card: { id: "a", projectId: "p", title: "Title a", lane: "build", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null },
  projectName: "flux",
  projectColor: "blue",
  since: new Date().toISOString(),
  kind: "stuck",
  text: "It stopped",
  pending: null,
  actions: [],
  app: null,
  mockup: null,
  whatYouGet: null,
};

const state = (patch: Partial<ForYouValue>): ForYouValue => ({
  items: [],
  loaded: true,
  error: null,
  reload: async () => {},
  ...patch,
});

function page() {
  return (
    <ThemeProvider>
      <MemoryRouter>
        <ForYou />
      </MemoryRouter>
    </ThemeProvider>
  );
}

function show(patch: Partial<ForYouValue> = {}) {
  value = state(patch);
  const view = render(page());
  const list = () => view.container.querySelector("main > div:last-child")!;
  const slot = () => list().querySelector("[data-moving]")?.parentElement ?? null;
  const update = (next: Partial<ForYouValue>) => {
    value = state(next);
    view.rerender(page());
  };
  return { ...view, list, slot, update };
}

/** macOS's Reduce motion, on or off; every other query reads as not matching. */
function reduceMotion(on: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (media: string) =>
      ({
        media,
        matches: on && media === "(prefers-reduced-motion: reduce)",
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  // The token the unmount timer reads; jsdom loads no stylesheet.
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element) => {
    const style = real(element);
    return {
      getPropertyValue: (name: string) => (name === "--comb-leave" ? "300ms" : style.getPropertyValue(name)),
    } as CSSStyleDeclaration;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // A write storage takes forgets a choice a test's blocked storage refused.
  storeAnimation(true);
  localStorage.clear();
});

describe("the comb on Home", () => {
  it("shows when the list is loaded, empty and error-free, with the switch on", () => {
    const { slot, list } = show();
    expect(slot()).not.toBeNull();
    expect(slot()!.querySelectorAll("canvas")).toHaveLength(2);
    expect(slot()!.hasAttribute("data-leaving")).toBe(false);
    // The line stays first and stays the only text.
    expect(list().firstElementChild!.textContent).toBe(LINE);
    expect(list().textContent).toBe(LINE);
  });

  it("isn't there while loading, on a load error, with items, or with the switch off", () => {
    expect(show({ loaded: false }).slot()).toBeNull();
    expect(show({ error: "Could not load." }).slot()).toBeNull();
    expect(show({ items: [item] }).slot()).toBeNull();
    localStorage.setItem(ANIMATION_KEY, "off");
    const off = show();
    expect(off.slot()).toBeNull();
    expect(screen.getAllByText(LINE).at(-1)).toBeTruthy();
  });

  it("leaves under an entry that arrives: the entry is first at once, and the comb goes after --comb-leave", () => {
    const { slot, list, update } = show();
    update({ items: [item] });
    const entry = screen.getByRole("link", { name: "Title a" });
    expect(list().firstElementChild!.contains(entry)).toBe(true);
    const leaving = slot()!;
    expect(leaving.hasAttribute("data-leaving")).toBe(true);
    const copy = leaving.firstElementChild!;
    expect(copy.tagName).toBe("P");
    expect(copy.textContent).toBe(LINE);
    expect(copy.getAttribute("aria-hidden")).toBe("true");
    act(() => vi.advanceTimersByTime(299));
    expect(slot()).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(slot()).toBeNull();
  });

  it("keeps the same comb while it leaves, so it never restarts", () => {
    const { slot, update } = show();
    const canvas = slot()!.querySelector("canvas");
    update({ items: [item] });
    expect(slot()!.querySelector("canvas")).toBe(canvas);
  });

  it("grows back as a new comb when the list empties again", () => {
    const { slot, update } = show();
    const first = slot()!.querySelector("canvas");
    update({ items: [item] });
    act(() => vi.advanceTimersByTime(300));
    expect(slot()).toBeNull();
    update({ items: [] });
    expect(slot()).not.toBeNull();
    expect(slot()!.hasAttribute("data-leaving")).toBe(false);
    expect(slot()!.querySelector("canvas")).not.toBe(first);
  });

  it("starts a new comb when the list empties while the old one is still leaving", () => {
    const { slot, update } = show();
    const first = slot()!.querySelector("canvas");
    update({ items: [item] });
    update({ items: [] });
    expect(slot()!.hasAttribute("data-leaving")).toBe(false);
    expect(slot()!.querySelector("canvas")).not.toBe(first);
    act(() => vi.advanceTimersByTime(1000));
    expect(slot()).not.toBeNull();
  });

  it("leaves at once, without a fade, under Reduce motion", () => {
    reduceMotion(true);
    const { slot, update } = show();
    expect(slot()!.querySelector("[data-moving]")!.getAttribute("data-moving")).toBe("false");
    update({ items: [item] });
    expect(slot()).toBeNull();
  });

  it("leaves when another tab turns the switch off, and the line stays", () => {
    const { slot, list } = show();
    act(() => {
      localStorage.setItem(ANIMATION_KEY, "off");
      window.dispatchEvent(new StorageEvent("storage", { key: ANIMATION_KEY }));
    });
    expect(slot()!.hasAttribute("data-leaving")).toBe(true);
    act(() => vi.advanceTimersByTime(300));
    expect(slot()).toBeNull();
    expect(list().textContent).toBe(LINE);
  });

  it("stays off on Home when Settings turned it off in a browser whose storage refuses", () => {
    for (const method of ["getItem", "setItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    }
    // What Settings' switch does: the write is refused, and the choice holds for the visit.
    storeAnimation(false);
    const { slot, list } = show();
    expect(slot()).toBeNull();
    expect(list().textContent).toBe(LINE);
  });

  it("leaves when a load fails, under the error line", () => {
    const { slot, list, update } = show();
    update({ error: "Could not load." });
    expect(list().firstElementChild!.getAttribute("role")).toBe("alert");
    expect(slot()!.hasAttribute("data-leaving")).toBe(true);
  });
});
