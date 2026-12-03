// The card's route frame (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md): one band and one live
// card read for the lane view, History, Sessions and Tokens. The real useCardLive runs here, on a mocked event stream.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, CardSummary, HiveEvent, VisitEntry } from "@hive/shared";

const listeners = vi.hoisted(() => new Set<(event: HiveEvent) => void>());
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  const subscribe = (l: (event: HiveEvent) => void) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  };
  return {
    subscribe,
    onStreamOpen: () => () => {},
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => subscribe((event) => ref.current(event)), []);
    },
    useStreamOpen: () => {},
  };
});
vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { cardDetail } from "../components/cardFixtures";
import { ForYouProvider } from "../components/forYou";
import { FROM_FOR_YOU } from "../components/fromForYou";
import { feedOf, summary } from "../components/sessionFixtures";
import { cardRoutes } from "./cardRoutes";

const emit = (event: HiveEvent) =>
  act(async () => {
    for (const l of [...listeners]) l(event);
  });

const at = (h: number) => new Date(2026, 10, 30, h, 0).toISOString();
const visit = (over: Partial<VisitEntry>): VisitEntry => ({
  id: "v1", lane: "plan", n: 1, times: { kind: "recorded", enteredAt: at(9), leftAt: at(10) }, amendment: null,
  current: false, cause: null, sessions: [], chat: [], artifact: null, ...over,
});
const visits = [
  visit({ id: "v1", lane: "plan" }),
  visit({ id: "v2", lane: "build", current: true, times: { kind: "recorded", enteredAt: at(10), leftAt: null } }),
];

/** A Build card that needs you, with sessions to list and a spec to look back at. */
const build = (over: Partial<CardDetail> = {}) =>
  cardDetail({
    lane: "build",
    state: "needs-you",
    sessionCount: 2,
    branch: "hive/t-c1",
    worktreePath: "/repo/.claude/worktrees/t-c1",
    spec: { path: "docs/specs/x.md", text: "# The spec", review: "fresh", signoffAfterReview: false, signoffAfterAnswers: false },
    specPath: "docs/specs/x.md",
    ...over,
  });

let observed: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
let bandHeight = 87;
class FakeResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {
    observed.push({ callback, targets: [] });
  }
  observe(target: Element) {
    observed.find((o) => o.callback === this.callback)!.targets.push(target);
    // A browser reports the size once on observe.
    this.callback([{ target, borderBoxSize: [{ blockSize: bandHeight, inlineSize: 1000 }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}
const where = () => screen.getByTestId("where").textContent;

let cardRead: ReturnType<typeof vi.spyOn>;

function mount(url: string, opts: { state?: unknown; detail?: CardDetail } = {}) {
  cardRead = vi.spyOn(api, "card").mockResolvedValue(opts.detail ?? build());
  const [pathname, search = ""] = url.split("?");
  return render(
    <MemoryRouter initialEntries={[{ pathname, search: search ? `?${search}` : "", state: opts.state ?? null }]}>
      <ForYouProvider>
        <Where />
        <Routes>
          {cardRoutes}
          <Route path="/" element={<p>Home page</p>} />
          <Route path="/board" element={<p>The board</p>} />
        </Routes>
      </ForYouProvider>
    </MemoryRouter>,
  );
}

const frameRoot = (container: HTMLElement) => container.querySelector<HTMLElement>("[data-page]")!;
/** The band's wrapper: main's first child once the card is read, holding the lane strip. */
const band = (container: HTMLElement) => {
  const el = frameRoot(container).querySelector("main")!.firstElementChild as HTMLElement;
  expect(el).toContainElement(screen.getByRole("list", { name: "Lanes" }));
  return el;
};
const openMenu = () => userEvent.click(screen.getByRole("button", { name: "Card menu" }));
const menuItem = async (name: RegExp) => {
  await openMenu();
  await userEvent.click(screen.getByRole("link", { name }));
};
const lanePage = () => screen.findByRole("heading", { name: "Checklist" });

beforeEach(() => {
  listeners.clear();
  observed = [];
  bandHeight = 87;
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true, writable: true });
  vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
  vi.spyOn(api, "visits").mockResolvedValue({ visits });
  vi.spyOn(api, "tokens").mockResolvedValue({ lanes: [] });
  vi.spyOn(api, "sessions").mockResolvedValue([
    summary({ id: "s-plan", role: "planner", lane: "plan", startedAt: "2026-11-30T09:00:00" }),
    summary({ id: "s-dev", role: "developer", lane: "build", startedAt: "2026-11-30T10:00:00" }),
  ]);
  vi.spyOn(api, "sessionFeed").mockResolvedValue(feedOf([]));
  vi.spyOn(api, "shipPlan").mockResolvedValue({
    base: "origin/main", uncommitted: [], unpushed: 0, tests: "npm test", noTestsReason: null, checkoutBlocks: false, wouldQueue: null,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the card frame (How to verify 1)", () => {
  it("keeps one band, read once, from the card page through History, Sessions and Tokens and back", async () => {
    const { container } = mount("/cards/c1");
    await lanePage();
    const first = band(container);

    await menuItem(/^History/);
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    expect(band(container)).toBe(first);

    await menuItem(/^Sessions/);
    await waitFor(() => expect(where()).toBe("/cards/c1/sessions/s-dev"));
    expect(band(container)).toBe(first);

    await menuItem(/^Tokens/);
    await waitFor(() => expect(where()).toBe("/cards/c1/tokens"));
    expect(band(container)).toBe(first);

    await userEvent.click(screen.getByRole("link", { name: "T" }));
    await lanePage();
    expect(where()).toBe("/cards/c1");
    expect(band(container)).toBe(first);
    expect(cardRead).toHaveBeenCalledTimes(1);
  });

  it("turns the band's badge ▶ working on History when a turn starts, without reading the card again", async () => {
    mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    const titleGroup = () => screen.getByRole("heading", { level: 1 }).closest("div")!.parentElement!;
    expect(within(titleGroup()).getByText("● needs you")).toBeInTheDocument();
    const card: CardSummary = {
      id: "c1", projectId: "p1", title: "T", lane: "build", state: "working", moveError: null, queuePlace: null,
      waiting: null, turnStatus: null, parkCount: 0, waitsFor: null,
    };
    await emit({ type: "card.updated", card });
    expect(within(titleGroup()).getByText("▶ working")).toBeInTheDocument();
    expect(within(titleGroup()).queryByText("● needs you")).toBeNull();
    expect(cardRead).toHaveBeenCalledTimes(1);
  });
});

describe("the band's links (How to verify 2)", () => {
  it("opens the card on Build from Sessions' title", async () => {
    mount("/cards/c1/sessions");
    await waitFor(() => expect(where()).toBe("/cards/c1/sessions/s-dev"));
    const title = screen.getByRole("link", { name: "T" });
    expect(title).toHaveAttribute("href", "/cards/c1");
    await userEvent.click(title);
    await lanePage();
    expect(where()).toBe("/cards/c1");
  });

  it("opens Build again from a look-back at Spec", async () => {
    mount("/cards/c1?lane=spec");
    expect(await screen.findByText(/Looking back at Spec/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "T" }));
    await lanePage();
    expect(where()).toBe("/cards/c1");
    expect(screen.queryByText(/Looking back at/)).toBeNull();
  });

  it("opens the Spec look-back from ✓ Spec on Tokens", async () => {
    mount("/cards/c1/tokens");
    const spec = await screen.findByRole("link", { name: "✓ Spec" });
    expect(spec).toHaveAttribute("href", "/cards/c1?lane=spec");
    await userEvent.click(spec);
    expect(await screen.findByText(/Looking back at Spec/)).toBeInTheDocument();
    expect(where()).toBe("/cards/c1?lane=spec");
  });

  it("opens the card page from ● Build on History", async () => {
    mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    const current = screen.getByRole("link", { name: "● Build" });
    expect(current).toHaveAttribute("href", "/cards/c1");
    await userEvent.click(current);
    await lanePage();
    expect(where()).toBe("/cards/c1");
  });

  it("leaves ● Build unlinked on the lane view itself", async () => {
    mount("/cards/c1");
    await lanePage();
    expect(screen.queryByRole("link", { name: "● Build" })).toBeNull();
  });
});

describe("the ☰ on History (How to verify 4)", () => {
  it("marks History, and only History, and pressing it closes the list without leaving the visit", async () => {
    mount("/cards/c1/history/v1");
    expect(await screen.findByRole("list", { name: "Lanes" })).toBeInTheDocument();
    await openMenu();
    const links = within(screen.getByRole("button", { name: "Card menu" }).parentElement!).getAllByRole("link");
    expect(links.filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual([
      expect.stringMatching(/^History/),
    ]);
    const button = screen.getByRole("button", { name: "Card menu" });
    expect(button).not.toHaveAttribute("aria-current");
    expect(button).not.toHaveAttribute("data-current");
    await userEvent.click(screen.getByRole("link", { name: /^History/ }));
    expect(screen.queryByRole("link", { name: /^Sessions/ })).toBeNull();
    expect(where()).toBe("/cards/c1/history/v1");
  });
});

describe("the sticky band (How to verify 4)", () => {
  it.each([
    ["History", "/cards/c1/history/v1"],
    ["Sessions", "/cards/c1/sessions/s-dev"],
    ["Tokens", "/cards/c1/tokens"],
  ])("sticks on %s, tells CSS its height, and draws its line only while the window is scrolled", async (_page, url) => {
    const { container } = mount(url);
    await screen.findByRole("list", { name: "Lanes" });
    const root = frameRoot(container);
    expect(root.style.getPropertyValue("--card-band-height")).toBe("87px");
    const wrapper = band(container);
    expect(wrapper).toHaveAttribute("data-sticky");
    expect(wrapper).not.toHaveAttribute("data-stuck");
    expect(observed.flatMap((o) => o.targets)).toContain(wrapper);

    await act(async () => {
      window.scrollY = 120;
      fireEvent.scroll(window);
    });
    expect(wrapper).toHaveAttribute("data-stuck");
    await act(async () => {
      window.scrollY = 0;
      fireEvent.scroll(window);
    });
    expect(wrapper).not.toHaveAttribute("data-stuck");
  });

  it("follows the band's height as it wraps", async () => {
    const { container } = mount("/cards/c1/tokens");
    await screen.findByRole("list", { name: "Lanes" });
    const { callback, targets } = observed.at(-1)!;
    act(() =>
      callback([{ target: targets[0], borderBoxSize: [{ blockSize: 131, inlineSize: 600 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver),
    );
    expect(frameRoot(container).style.getPropertyValue("--card-band-height")).toBe("131px");
  });

  it("neither sticks nor sets the height on the lane view, and drops them on the way back", async () => {
    const { container } = mount("/cards/c1/tokens");
    await screen.findByRole("list", { name: "Lanes" });
    expect(frameRoot(container).style.getPropertyValue("--card-band-height")).toBe("87px");
    await act(async () => {
      window.scrollY = 50;
      fireEvent.scroll(window);
    });
    await userEvent.click(screen.getByRole("link", { name: "T" }));
    await lanePage();
    const root = frameRoot(container);
    expect(root).toHaveAttribute("data-page", "lane");
    expect(root.style.getPropertyValue("--card-band-height")).toBe("");
    expect(band(container)).not.toHaveAttribute("data-sticky");
    expect(band(container)).not.toHaveAttribute("data-stuck");
  });

  it("names the page on the frame's root", async () => {
    const { container } = mount("/cards/c1/sessions/s-dev");
    await screen.findByRole("list", { name: "Lanes" });
    expect(frameRoot(container)).toHaveAttribute("data-page", "sessions");
  });
});

// docs/specs/2026-11-28-back-to-for-you-after-a-lane-action.md, kept by the frame across History, Sessions and Tokens.
describe("the frame remembers the card was opened from Home", () => {
  const refine = () =>
    build({ lane: "refine", chat: [{ kind: "message", id: "p1", at: "t", from: "product-owner", text: "Ready when you are." }] });

  async function detour() {
    await screen.findByRole("heading", { name: "Product owner" });
    await menuItem(/^History/);
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await userEvent.click(screen.getByRole("link", { name: "T" }));
    await screen.findByRole("heading", { name: "Product owner" });
    expect(where()).toBe("/cards/c1");
    vi.spyOn(api, "good").mockResolvedValue({} as never);
    const bar = within(screen.getByRole("group", { name: "Lane actions" }));
    await act(async () => fireEvent.click(bar.getByRole("button", { name: "Good · on to Mockup" })));
  }

  it("goes back to Home after Good, after a detour through History", async () => {
    mount("/cards/c1", { state: FROM_FOR_YOU, detail: refine() });
    await detour();
    await waitFor(() => expect(where()).toBe("/"));
    expect(screen.getByText("Home page")).toBeInTheDocument();
  });

  it("stays on the card after the same detour without it", async () => {
    mount("/cards/c1", { detail: refine() });
    await detour();
    await act(async () => {});
    expect(where()).toBe("/cards/c1");
  });
});

describe("the frame's other states", () => {
  it("opens Delete card's confirm row in the band from History's ☰, and a clean delete lands on the board", async () => {
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ left: [] });
    const { container } = mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await openMenu();
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    const confirm = screen.getByRole("group", { name: "Delete this card" });
    expect(band(container)).toContainElement(confirm);
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", []);
    expect(await screen.findByText("The board")).toBeInTheDocument();
  });

  it("says it's loading the card until the read is in, with no band and no page", async () => {
    let release: (detail: CardDetail) => void = () => {};
    vi.spyOn(api, "card").mockImplementation(() => new Promise((r) => (release = r)));
    render(
      <MemoryRouter initialEntries={["/cards/c1/tokens"]}>
        <Routes>{cardRoutes}</Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Loading the card…")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Lanes" })).toBeNull();
    expect(api.tokens).not.toHaveBeenCalled();
    await act(async () => release(build()));
    expect(screen.queryByText("Loading the card…")).toBeNull();
    expect(screen.getByRole("list", { name: "Lanes" })).toBeInTheDocument();
  });

  it("shows a failed read where the band goes, and no page below it", async () => {
    vi.spyOn(api, "card").mockRejectedValue(new Error("Card not found"));
    const { container } = render(
      <MemoryRouter initialEntries={["/cards/c1/history"]}>
        <Routes>{cardRoutes}</Routes>
      </MemoryRouter>,
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Card not found");
    expect(frameRoot(container).querySelector("main")!.firstElementChild).toBe(alert);
    expect(screen.queryByRole("list", { name: "Lanes" })).toBeNull();
    expect(api.visits).not.toHaveBeenCalled();
  });
});
