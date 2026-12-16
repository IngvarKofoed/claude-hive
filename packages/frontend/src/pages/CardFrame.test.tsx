// The card's route frame (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md): one band and one live
// card read for the lane view, History, Sessions and Tokens. The real useCardLive runs here, on a mocked event stream.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parkQuestion, type CardDetail, type CardSummary, type HiveEvent, type Lane, type VisitEntry, type BinEntry } from "@hive/shared";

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

import { api, HttpError } from "../api/client";
import { mockMedia } from "../test-setup";
import { cardDetail } from "../components/cardFixtures";
import { ForYouProvider } from "../components/forYou";
import { FROM_FOR_YOU } from "../components/fromForYou";
import { PHONE_QUERY } from "../components/phone";
import { feedOf, summary } from "../components/sessionFixtures";
import { cardRoutes } from "./cardRoutes";

const binEntry: BinEntry = {
  card: { id: "c1", projectId: "p1", title: "Seed price history", lane: "build", branch: "hive/seed-c1" },
  binnedAt: "2026-12-14T14:58:00Z",
  goesAt: "2026-12-14T15:58:00Z",
  stopped: [],
  ideas: [],
};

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

describe("the band's project mark", () => {
  const icon = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] } as CardDetail["projectIcon"];

  it("draws the project's icon before its name, and follows project.updated live", async () => {
    const detail = build({ projectIcon: icon });
    mount("/cards/c1", { detail });
    await lanePage();
    expect(screen.getAllByText(detail.projectName)[0]!.parentElement!.querySelector("svg")).not.toBeNull();
  });

  it("draws the dot when the project has no icon, and the icon once a project.updated brings one", async () => {
    const detail = build();
    mount("/cards/c1", { detail });
    await lanePage();
    const label = () => screen.getAllByText(detail.projectName)[0]!.parentElement!;
    expect(label().querySelector("svg")).toBeNull();
    expect(label().querySelector("[data-project-color]")).not.toBeNull();
    act(() => {
      for (const l of [...listeners]) {
        l({
          type: "project.updated",
          project: { id: detail.projectId, name: detail.projectName, path: "/p", trustWarning: false, notify: true, notifyPhone: true, color: detail.projectColor, icon: icon! },
        });
      }
    });
    expect(label().querySelector("svg")).not.toBeNull();
  });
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
      waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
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
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: binEntry });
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

  it("says a card in the bin is there, with a link to the bin", async () => {
    vi.spyOn(api, "card").mockRejectedValue(new HttpError("This card is in the bin.", 404));
    render(
      <MemoryRouter initialEntries={["/cards/c1"]}>
        <Routes>{cardRoutes}</Routes>
      </MemoryRouter>,
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This card is in the bin.");
    expect(within(alert).getByRole("link", { name: "Open the bin" })).toHaveAttribute("href", "/bin");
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

// docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md: Park is in the card's ☰, and the band asks its question.
describe("Park from the card's ☰", () => {
  const parkedAt = "2026-12-03T10:00:00Z";
  /** The card as the read returns it once it's parked from Build. */
  const parked = () =>
    build({
      lane: "ideas", state: "needs-you", branch: null, worktreePath: null, parkCount: 1,
      parks: [{ lane: "build", branch: "hive/t-c1", at: parkedAt }],
    });
  const summaryIn = (lane: Lane): CardSummary => ({
    id: "c1", projectId: "p1", title: "T", lane, state: "needs-you", moveError: null, queuePlace: null,
    waiting: null, turnStatus: null, parkCount: lane === "ideas" ? 1 : 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null,
  });
  const parkQuestionRow = () => screen.queryByRole("group", { name: "Confirm Park" });
  /** The open ☰ list on a wide window. */
  const menuList = () => document.getElementById(screen.getByRole("button", { name: "Card menu" }).getAttribute("aria-controls")!)!;
  const choose = async (name: RegExp | string) => {
    await openMenu();
    await userEvent.click(within(menuList()).getByRole("button", { name }));
  };
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => (resolve = res));
    return { promise, resolve };
  }

  beforeEach(() => {
    vi.spyOn(api, "waitOptions").mockResolvedValue({ options: [] });
  });

  it("lists Park above Delete card on a Build card, asks in the band, and parks the card back to Ideas (How to verify 1)", async () => {
    const park = vi.spyOn(api, "park").mockResolvedValue(summaryIn("ideas"));
    const { container } = mount("/cards/c1");
    await lanePage();
    await openMenu();
    const items = [...menuList().children];
    expect(items.map((li) => li.getAttribute("role") ?? li.textContent?.slice(0, 4))).toEqual(
      ["Hist", "Sess", "Toke", "separator", "Park", "Dele"],
    );
    await userEvent.click(screen.getByRole("button", { name: /^Park/ }));
    const row = parkQuestionRow()!;
    expect(band(container)).toContainElement(row);
    expect(within(row).getByText(
      "Park this card? It goes back to Ideas, and its work is kept on hive/t-c1. Start begins again from the latest main.",
    )).toBeInTheDocument();
    expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["Park", "Cancel"]);
    cardRead.mockResolvedValue(parked());
    await userEvent.click(within(row).getByRole("button", { name: "Park" }));
    expect(park).toHaveBeenCalledWith("c1");
    expect(await screen.findByText(/^Parked from Build on/)).toBeInTheDocument();
    expect(parkQuestionRow()).toBeNull();
    expect(where()).toBe("/cards/c1");
  });

  it.each([
    ["the lane view", "/cards/c1", "/cards/c1"],
    ["History", "/cards/c1/history", "/cards/c1/history/v1"],
  ])("closes the question on Cancel and on Esc from %s, and the card stays in its lane (How to verify 2)", async (_name, url, settled) => {
    const park = vi.spyOn(api, "park");
    const { container } = mount(url);
    await waitFor(() => expect(where()).toBe(settled));
    await choose(/^Park/);
    expect(band(container)).toContainElement(parkQuestionRow());
    await userEvent.click(within(parkQuestionRow()!).getByRole("button", { name: "Cancel" }));
    expect(parkQuestionRow()).toBeNull();
    await choose(/^Park/);
    expect(parkQuestionRow()).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(parkQuestionRow()).toBeNull();
    expect(park).not.toHaveBeenCalled();
    expect(where()).toBe(settled);
    expect(screen.getByRole("list", { name: "Lanes" })).toBeInTheDocument();
  });

  it("asks in the band from the phone's Card sheet, and Cancel closes it (How to verify 2)", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    const park = vi.spyOn(api, "park");
    const { container } = mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await openMenu();
    const sheet = screen.getByRole("dialog", { name: "Card" });
    expect(within(sheet).getAllByRole("button").map((b) => b.textContent).slice(-2)).toEqual(["Park", "Delete card"]);
    await userEvent.click(within(sheet).getByRole("button", { name: "Park" }));
    const row = parkQuestionRow()!;
    expect(frameRoot(container).querySelector("main")!.firstElementChild).toContainElement(row);
    expect(within(row).getByText(parkQuestion("hive/t-c1"))).toBeInTheDocument();
    await userEvent.click(within(row).getByRole("button", { name: "Cancel" }));
    expect(parkQuestionRow()).toBeNull();
    expect(park).not.toHaveBeenCalled();
  });

  it.each([
    ["Ideas", { lane: "ideas" as const, branch: null }],
    ["Ship", { lane: "ship" as const }],
    ["Done", { lane: "done" as const }],
  ])("lists no Park in ☰ for a card in %s (How to verify 3)", async (_name, over) => {
    mount("/cards/c1/history", { detail: build(over) });
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await openMenu();
    expect(screen.queryByRole("button", { name: /^Park/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete card" })).toBeInTheDocument();
  });

  it.each([
    ["the lane view", "/cards/c1", "/cards/c1"],
    ["History", "/cards/c1/history", "/cards/c1/history/v1"],
  ])("lands on Home after Park from %s when the card was opened from Home (How to verify 5)", async (_name, url, settled) => {
    vi.spyOn(api, "park").mockResolvedValue(summaryIn("ideas"));
    mount(url, { state: FROM_FOR_YOU });
    await waitFor(() => expect(where()).toBe(settled));
    await choose(/^Park/);
    cardRead.mockResolvedValue(parked());
    await userEvent.click(within(parkQuestionRow()!).getByRole("button", { name: "Park" }));
    await waitFor(() => expect(where()).toBe("/"));
    expect(screen.getByText("Home page")).toBeInTheDocument();
  });

  it("stays on the page it was on after Park when the card wasn't opened from Home", async () => {
    vi.spyOn(api, "park").mockResolvedValue(summaryIn("ideas"));
    mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await choose(/^Park/);
    cardRead.mockResolvedValue(parked());
    await userEvent.click(within(parkQuestionRow()!).getByRole("button", { name: "Park" }));
    await waitFor(() => expect(parkQuestionRow()).toBeNull());
    await act(async () => {});
    expect(where()).toBe("/cards/c1/history/v1");
  });

  it("still lands on Home when Park's own move to Ideas arrives before its answer (How to verify 5)", async () => {
    const answer = deferred<CardSummary>();
    vi.spyOn(api, "park").mockReturnValue(answer.promise);
    mount("/cards/c1", { state: FROM_FOR_YOU });
    await lanePage();
    await choose(/^Park/);
    cardRead.mockResolvedValue(parked());
    await userEvent.click(within(parkQuestionRow()!).getByRole("button", { name: "Park" }));
    await emit({ type: "card.updated", card: summaryIn("ideas") });
    expect(await screen.findByText(/^Parked from Build on/)).toBeInTheDocument();
    expect(within(parkQuestionRow()!).getByRole("button", { name: "Parking…" })).toBeDisabled();
    await act(async () => answer.resolve(summaryIn("ideas")));
    await waitFor(() => expect(where()).toBe("/"));
  });

  it("asks one question at a time: Park closes an idle Delete question, and the other way round", async () => {
    mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await choose("Delete card");
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    await choose(/^Park/);
    expect(parkQuestionRow()).not.toBeNull();
    expect(screen.queryByRole("group", { name: "Delete this card" })).toBeNull();
    await choose("Delete card");
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    expect(parkQuestionRow()).toBeNull();
  });

  it("greys ☰'s Park and Delete card while Park's call runs, and keeps the Parking… question up", async () => {
    const answer = deferred<CardSummary>();
    vi.spyOn(api, "park").mockReturnValue(answer.promise);
    mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await choose(/^Park/);
    await userEvent.click(within(parkQuestionRow()!).getByRole("button", { name: "Park" }));
    await openMenu();
    expect(within(menuList()).getByRole("button", { name: /^Park/ })).toBeDisabled();
    expect(within(menuList()).getByRole("button", { name: "Delete card" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.queryByRole("group", { name: "Delete this card" })).toBeNull();
    expect(within(parkQuestionRow()!).getByRole("button", { name: "Parking…" })).toBeDisabled();
    await act(async () => answer.resolve(summaryIn("ideas")));
  });

  it("shows a refusal under the question and lets ☰ choose again once the call settled", async () => {
    vi.spyOn(api, "park").mockRejectedValue(new HttpError("This card is already moving.", 409));
    mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await choose(/^Park/);
    await userEvent.click(within(parkQuestionRow()!).getByRole("button", { name: "Park" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This card is already moving.");
    expect(parkQuestionRow()).not.toBeNull();
    await choose("Delete card");
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    expect(parkQuestionRow()).toBeNull();
  });

  it("closes an idle Park question when the card moves to Ship", async () => {
    mount("/cards/c1/history");
    await waitFor(() => expect(where()).toBe("/cards/c1/history/v1"));
    await choose(/^Park/);
    expect(parkQuestionRow()).not.toBeNull();
    cardRead.mockResolvedValue(build({ lane: "ship" }));
    await emit({ type: "card.updated", card: summaryIn("ship") });
    await waitFor(() => expect(parkQuestionRow()).toBeNull());
  });
});
