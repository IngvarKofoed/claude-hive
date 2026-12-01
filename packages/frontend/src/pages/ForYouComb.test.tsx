// The comb on Home (docs/specs/2026-11-30-empty-home-animation.md, docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md):
// where its box sits, when it shows, how it leaves under an entry that arrives while the header fills back in, how it
// grows back, the clicks it hears from <main>, Reduce motion, and the switch turned off in another tab. Home's list is
// driven directly through a mocked useForYou; the header is a bare <header> that shows the clear prop it was given, and
// the In progress column is left out, since both load on their own.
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
vi.mock("../components/Header", () => ({
  Header: ({ clear }: { clear?: boolean }) => <header data-clear={clear === undefined ? undefined : String(clear)} />,
}));
vi.mock("../components/InProgressColumn", () => ({ InProgressColumn: () => null }));

import { ANIMATION_KEY, storeAnimation } from "../components/animation";
import { ThemeProvider } from "../components/theme";
import { ForYou } from "./ForYou";

const LINE = "Nothing is waiting for you. Everything is running on its own.";

const item: ForYouItem = {
  card: { id: "a", projectId: "p", title: "Title a", lane: "build", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, waitsFor: null },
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
  idea: null,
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
  const root = () => view.container.firstElementChild!;
  const main = () => view.container.querySelector("main")!;
  const list = () => view.container.querySelector("main > div:last-child")!;
  /** The comb's box: the moving or still host's parent. */
  const box = () => view.container.querySelector("[data-moving]")?.parentElement ?? null;
  const clear = () => view.container.querySelector("header")!.getAttribute("data-clear");
  const update = (next: Partial<ForYouValue>) => {
    value = state(next);
    view.rerender(page());
  };
  return { ...view, root, main, list, box, clear, update };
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
  it("sits in a box that is the page's first child, before the header and outside <main>, with the header clear", () => {
    const { root, main, box, list, clear } = show();
    expect(box()).not.toBeNull();
    expect(root().firstElementChild).toBe(box());
    expect(box()!.nextElementSibling!.tagName).toBe("HEADER");
    expect(main().contains(box())).toBe(false);
    expect(box()!.querySelectorAll("canvas")).toHaveLength(2);
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    expect(clear()).toBe("true");
    // The list holds only the line: no canvas, no hidden copy.
    expect(list().children).toHaveLength(1);
    expect(list().firstElementChild!.textContent).toBe(LINE);
    expect(list().querySelector("canvas")).toBeNull();
  });

  it("isn't there while loading, on a load error, with items, or with the switch off, and the header is solid", () => {
    for (const patch of [{ loaded: false }, { error: "Could not load." }, { items: [item] }]) {
      const view = show(patch);
      expect(view.box()).toBeNull();
      expect(view.clear()).toBe("false");
      view.unmount();
    }
    localStorage.setItem(ANIMATION_KEY, "off");
    const off = show();
    expect(off.box()).toBeNull();
    expect(off.clear()).toBe("false");
    expect(screen.getByText(LINE)).toBeTruthy();
  });

  it("hears clicks from <main> while it moves, and stops once the leaving comb unmounts", () => {
    const listeners: [EventTarget, string, unknown][] = [];
    const removed: [EventTarget, string, unknown][] = [];
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(function (this: EventTarget, type, listener, opts) {
      listeners.push([this, type, listener]);
      return add.call(this, type, listener, opts);
    });
    vi.spyOn(EventTarget.prototype, "removeEventListener").mockImplementation(function (this: EventTarget, type, listener, opts) {
      removed.push([this, type, listener]);
      return remove.call(this, type, listener, opts);
    });
    const { main, box, update } = show();
    const onMain = listeners.filter(([target, type]) => target === main() && type === "click");
    expect(onMain).toHaveLength(1);
    update({ items: [item] });
    expect(box()).not.toBeNull();
    const [, , listener] = onMain[0]!;
    expect(removed.some(([t, ty, l]) => t === main() && ty === "click" && l === listener)).toBe(false);
    act(() => vi.advanceTimersByTime(300));
    expect(box()).toBeNull();
    expect(removed.some(([t, ty, l]) => t === main() && ty === "click" && l === listener)).toBe(true);
  });

  it("leaves under an entry that arrives: the entry is first at once, the header fills back, and the comb goes after --comb-leave", () => {
    const { box, list, clear, update } = show();
    update({ items: [item] });
    const entry = screen.getByRole("link", { name: "Title a" });
    expect(list().firstElementChild!.contains(entry)).toBe(true);
    expect(box()!.hasAttribute("data-leaving")).toBe(true);
    expect(clear()).toBe("false");
    act(() => vi.advanceTimersByTime(299));
    expect(box()).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(box()).toBeNull();
    expect(clear()).toBe("false");
  });

  it("keeps the same comb while it leaves, so it never restarts", () => {
    const { box, update } = show();
    const canvas = box()!.querySelector("canvas");
    update({ items: [item] });
    expect(box()!.querySelector("canvas")).toBe(canvas);
  });

  it("grows back as a new comb when the list empties again, with the header clear", () => {
    const { box, clear, update } = show();
    const first = box()!.querySelector("canvas");
    update({ items: [item] });
    act(() => vi.advanceTimersByTime(300));
    expect(box()).toBeNull();
    update({ items: [] });
    expect(box()).not.toBeNull();
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    expect(box()!.querySelector("canvas")).not.toBe(first);
    expect(clear()).toBe("true");
  });

  it("starts a new comb when the list empties while the old one is still leaving", () => {
    const { box, clear, update } = show();
    const first = box()!.querySelector("canvas");
    update({ items: [item] });
    update({ items: [] });
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    expect(box()!.querySelector("canvas")).not.toBe(first);
    expect(clear()).toBe("true");
    act(() => vi.advanceTimersByTime(1000));
    expect(box()).not.toBeNull();
  });

  it("leaves at once, without a fade, under Reduce motion", () => {
    reduceMotion(true);
    const { box, clear, update } = show();
    expect(box()!.querySelector("[data-moving]")!.getAttribute("data-moving")).toBe("false");
    expect(clear()).toBe("true");
    update({ items: [item] });
    expect(box()).toBeNull();
    expect(clear()).toBe("false");
  });

  it("leaves when another tab turns the switch off, the header fills back, and the line stays", () => {
    const { box, list, clear } = show();
    act(() => {
      localStorage.setItem(ANIMATION_KEY, "off");
      window.dispatchEvent(new StorageEvent("storage", { key: ANIMATION_KEY }));
    });
    expect(box()!.hasAttribute("data-leaving")).toBe(true);
    expect(clear()).toBe("false");
    act(() => vi.advanceTimersByTime(300));
    expect(box()).toBeNull();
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
    const { box, list, clear } = show();
    expect(box()).toBeNull();
    expect(clear()).toBe("false");
    expect(list().textContent).toBe(LINE);
  });

  it("leaves when a load fails, under the error line, with the header filling back", () => {
    const { box, list, clear, update } = show();
    update({ error: "Could not load." });
    expect(list().firstElementChild!.getAttribute("role")).toBe("alert");
    expect(box()!.hasAttribute("data-leaving")).toBe(true);
    expect(clear()).toBe("false");
  });
});
