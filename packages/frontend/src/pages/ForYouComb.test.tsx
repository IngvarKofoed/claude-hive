// The comb on Home (docs/specs/2026-11-30-empty-home-animation.md, docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md,
// docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md): where its box sits, when it shows, how it leaves
// under an entry that arrives while the header fills back in, how it grows back, the clicks it hears from <main>,
// Reduce motion, the choice changed in another tab, and Always, where one comb carries on behind the entries while
// the header follows the list. Home's list is driven directly through a mocked useForYou; the header is a bare
// <header> that shows the clear prop it was given, and the In progress column is left out, since both load on their
// own.
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ForYouChat, ForYouItem } from "@hive/shared";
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

import { ownBackend } from "../api/backend";
import { ANIMATION_KEY, storeAnimation, type AnimationChoice } from "../components/animation";
import { bareBackground } from "../components/Comb";
import { ThemeProvider } from "../components/theme";
import { ForYou } from "./ForYou";

const item: ForYouItem = {
  card: { id: "a", projectId: "p", title: "Title a", lane: "build", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
  projectName: "flux",
  projectColor: "blue",
  projectIcon: null,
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

const chat: ForYouChat = {
  chat: { id: "ch", projectId: "p", title: "Explain the board" },
  projectName: "flux",
  projectColor: "blue",
  projectIcon: null,
  since: new Date().toISOString(),
  text: "Which part?",
  pending: { id: "q", kind: "question", questions: [] },
};

const state = (patch: Partial<ForYouValue>): ForYouValue => ({
  items: [],
  chats: [],
  entries: [
    ...(patch.items ?? []).map((one) => ({ kind: "card" as const, item: one, backend: ownBackend() })),
    ...(patch.chats ?? []).map((one) => ({ kind: "chat" as const, chat: one, backend: ownBackend() })),
  ],
  count: (patch.items ?? []).length + (patch.chats ?? []).length,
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

/** Another tab picks a choice: stored there, then this tab's storage event. */
function otherTab(choice: AnimationChoice) {
  act(() => {
    localStorage.setItem(ANIMATION_KEY, choice);
    window.dispatchEvent(new StorageEvent("storage", { key: ANIMATION_KEY }));
  });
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
  storeAnimation("empty");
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
    // The list is empty: no line, no canvas, no hidden copy.
    expect(list().children).toHaveLength(0);
    expect(list().querySelector("canvas")).toBeNull();
  });

  it("isn't there while loading, on a load error, with items, or with Off, and the header is solid", () => {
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
    expect(off.list().children).toHaveLength(0);
    expect(screen.queryByText(/Nothing is waiting/)).toBeNull();
  });

  // docs/specs/2026-12-23-waiting-project-chats-on-home-and-in-the.md: a waiting chat is an entry like a card.
  it("isn't there when the only entry is a waiting chat, which the list shows, under a solid header", () => {
    const view = show({ chats: [chat] });
    expect(view.box()).toBeNull();
    expect(view.clear()).toBe("false");
    expect(screen.getByRole("link", { name: "Explain the board" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the chat" })).toBeTruthy();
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

  it("leaves when another tab picks Off, the header fills back, and the list stays empty", () => {
    const { box, list, clear } = show();
    act(() => {
      localStorage.setItem(ANIMATION_KEY, "off");
      window.dispatchEvent(new StorageEvent("storage", { key: ANIMATION_KEY }));
    });
    expect(box()!.hasAttribute("data-leaving")).toBe(true);
    expect(clear()).toBe("false");
    act(() => vi.advanceTimersByTime(300));
    expect(box()).toBeNull();
    expect(list().children).toHaveLength(0);
  });

  it("stays off on Home when Settings turned it off in a browser whose storage refuses", () => {
    for (const method of ["getItem", "setItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    }
    // What Settings' Off does: the write is refused, and the choice holds for the visit.
    storeAnimation("off");
    const { box, list, clear } = show();
    expect(box()).toBeNull();
    expect(clear()).toBe("false");
    expect(list().children).toHaveLength(0);
  });

  it("leaves when a load fails, under the error line, with the header filling back", () => {
    const { box, list, clear, update } = show();
    update({ error: "Could not load." });
    expect(list().firstElementChild!.getAttribute("role")).toBe("alert");
    expect(box()!.hasAttribute("data-leaving")).toBe(true);
    expect(clear()).toBe("false");
  });
});

describe("When nothing waits for you is today's On", () => {
  it("reads the old switch's on as When nothing waits for you: the comb with nothing waiting, leaving under an entry", () => {
    localStorage.setItem(ANIMATION_KEY, "on");
    const { box, clear, update } = show();
    expect(box()).not.toBeNull();
    expect(clear()).toBe("true");
    update({ items: [item] });
    expect(box()!.hasAttribute("data-leaving")).toBe(true);
    expect(clear()).toBe("false");
    act(() => vi.advanceTimersByTime(300));
    expect(box()).toBeNull();
  });

  it("shows no comb with Off stored, or refused for the visit, with or without entries", () => {
    localStorage.setItem(ANIMATION_KEY, "off");
    for (const patch of [{}, { items: [item] }]) {
      const view = show(patch);
      expect(view.box()).toBeNull();
      view.unmount();
    }
    localStorage.clear();
    for (const method of ["getItem", "setItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    }
    storeAnimation("off");
    for (const patch of [{}, { items: [item] }]) {
      const view = show(patch);
      expect(view.box()).toBeNull();
      view.unmount();
    }
  });
});

describe("the comb on Home under Always", () => {
  beforeEach(() => {
    localStorage.setItem(ANIMATION_KEY, "always");
  });

  it("plays behind the entries, not leaving, under a solid header", () => {
    const { box, clear } = show({ items: [item] });
    expect(box()).not.toBeNull();
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    expect(box()!.querySelectorAll("canvas")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Title a" })).toBeTruthy();
    expect(clear()).toBe("false");
  });

  it("is there while the list loads and behind a failed load's error line, under a solid header", () => {
    for (const patch of [{ loaded: false }, { error: "Could not load." }]) {
      const view = show(patch);
      expect(view.box()).not.toBeNull();
      expect(view.box()!.hasAttribute("data-leaving")).toBe(false);
      expect(view.clear()).toBe("false");
      view.unmount();
    }
  });

  it("keeps the same comb as the list empties and fills, while the header follows the list", () => {
    const { box, list, clear, update } = show({ items: [item] });
    const canvas = box()!.querySelector("canvas");
    update({ items: [] });
    expect(box()!.querySelector("canvas")).toBe(canvas);
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    expect(clear()).toBe("true");
    update({ items: [item] });
    expect(box()!.querySelector("canvas")).toBe(canvas);
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    expect(list().firstElementChild!.contains(screen.getByRole("link", { name: "Title a" }))).toBe(true);
    expect(clear()).toBe("false");
    act(() => vi.advanceTimersByTime(1000));
    expect(box()).not.toBeNull();
    expect(box()!.querySelector("canvas")).toBe(canvas);
  });

  it("is a still comb behind the entries under Reduce motion", () => {
    reduceMotion(true);
    const { box, clear } = show({ items: [item] });
    expect(box()!.querySelector("[data-moving]")!.getAttribute("data-moving")).toBe("false");
    expect(clear()).toBe("false");
  });

  it("hears no click on an entry's text or its panel, and hears one in the list's own gaps", () => {
    const { list } = show({ items: [item] });
    const entry = list().querySelector("article")!;
    const text = screen.getByText("It stopped");
    expect(entry.contains(text)).toBe(true);
    const collapsed = { isCollapsed: true } as Selection;
    expect(bareBackground(text, collapsed)).toBe(false);
    expect(bareBackground(entry, collapsed)).toBe(false);
    expect(bareBackground(list(), collapsed)).toBe(true);
  });
});

describe("the choice changed in another tab", () => {
  it("mounts a comb under a solid header when When nothing waits for you becomes Always with entries listed", () => {
    const { box, clear } = show({ items: [item] });
    expect(box()).toBeNull();
    otherTab("always");
    expect(box()).not.toBeNull();
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    expect(clear()).toBe("false");
  });

  it("fades the comb out behind entries when Always becomes When nothing waits for you, or Off", () => {
    for (const next of ["empty", "off"] as const) {
      localStorage.setItem(ANIMATION_KEY, "always");
      const view = show({ items: [item] });
      expect(view.box()).not.toBeNull();
      otherTab(next);
      expect(view.box()!.hasAttribute("data-leaving")).toBe(true);
      expect(view.clear()).toBe("false");
      act(() => vi.advanceTimersByTime(300));
      expect(view.box()).toBeNull();
      view.unmount();
    }
  });

  it("keeps the same comb on an empty Home between Always and When nothing waits for you", () => {
    localStorage.setItem(ANIMATION_KEY, "always");
    const { box, clear } = show();
    const canvas = box()!.querySelector("canvas");
    expect(clear()).toBe("true");
    otherTab("empty");
    expect(box()!.querySelector("canvas")).toBe(canvas);
    expect(box()!.hasAttribute("data-leaving")).toBe(false);
    otherTab("always");
    expect(box()!.querySelector("canvas")).toBe(canvas);
    expect(clear()).toBe("true");
  });
});
