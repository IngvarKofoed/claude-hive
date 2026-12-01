import { act, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRICES, cardTotals, type CardTokens, type HiveEvent, type TokenCounts, type TokensRow } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    useHiveEvents: (h: (event: HiveEvent) => void) => {
      const ref = useRef(h);
      ref.current = h;
      useEffect(() => {
        const l = (event: HiveEvent) => ref.current(event);
        listeners.add(l);
        return () => void listeners.delete(l);
      }, []);
    },
    subscribe: () => () => {},
    onStreamOpen: () => () => {},
  };
});
vi.mock("../components/useCardLive", async () => {
  const { cardDetail, cardLive } = await import("../components/cardFixtures");
  // One live card for every render, as useCardLive keeps its state.
  const live = cardLive(cardDetail({ id: "c1", title: "Adjustable font" }));
  return {
    useCardLive: () => ({ live, error: null, reload: async () => {}, gone: false }),
  };
});
vi.mock("../components/Header", () => ({ Header: () => null }));

import { api } from "../api/client";
import { approxDollars } from "../components/tokenWords";
import { cardRoutes } from "./cardRoutes";

const emit = (event: HiveEvent) => act(async () => listeners.forEach((l) => l(event)));

const counts = (input: number, output = 0): TokenCounts => ({ input, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output });
const row = (over: Partial<TokensRow>): TokensRow => ({
  role: "developer", sessionId: "dev", sessionLabel: null, ride: null, turns: 1, running: 0, notRecorded: 0, cutOff: 0,
  models: { "claude-opus-5-5": counts(1_000_000, 100_000) }, subagents: [], ...over,
});
const round = (n: number | null, rows: TokensRow[], over = {}) => ({
  n, amendment: null, startedAt: "2026-11-26T09:12:00", endedAt: "2026-11-26T10:00:00", rows, ...over,
});

const settled: CardTokens = {
  lanes: [
    { lane: "build", rounds: [
      round(1, [row({
        subagents: [{ id: "t1", label: "Chunk A", type: "general-purpose", models: { "claude-haiku-5-5": counts(2000) } }],
      })]),
      round(2, [row({ sessionId: "keeper", ride: "Spec keeper · batch", sessionLabel: "round 1", turns: 2 })], { amendment: 1 }),
      round(3, []),
    ] },
    { lane: "ship", rounds: [round(1, [row({ role: "committer", sessionId: "com", models: { "claude-haiku-5-5": counts(500) } })])] },
  ],
};
const gaps: CardTokens = {
  lanes: [
    { lane: "refine", rounds: [round(null, [row({ role: "product-owner", sessionId: "po", turns: 3, notRecorded: 3, models: {} })])] },
    { lane: "plan", rounds: [round(1, [row({ role: "planner", sessionId: "pl", cutOff: 1, models: {} })])] },
    { lane: "check", rounds: [round(2, [row({ role: "reviewer", sessionId: "rv", running: 1, models: {} })], { endedAt: null })] },
  ],
};

function mount(path = "/cards/c1/tokens") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {cardRoutes}
      </Routes>
    </MemoryRouter>,
  );
}

let cardSpy: ReturnType<typeof vi.spyOn>;

describe("Tokens", () => {
  beforeEach(() => {
    listeners.clear();
    cardSpy = vi.spyOn(api, "card");
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the card total, a panel per lane, shaded rounds, session rows that link to their feed and indented subagents", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue(settled);
    mount();
    expect(await screen.findByRole("region", { name: "This card" })).toBeInTheDocument();
    const t = cardTotals(settled);
    const total = screen.getByRole("region", { name: "This card" });
    expect(within(total).getByText("This card")).toBeInTheDocument();
    expect(within(total).getByText(approxDollars(t.dollars))).toBeInTheDocument();
    expect(within(total).getByText(/2 sessions? ·|3 sessions ·/)).toHaveTextContent("3 sessions · 1 subagent");
    // The card's figure is the sum of the lanes' figures, as shown.
    const laneDollars = ["Build", "Ship"].map((name) => {
      const head = within(screen.getByRole("region", { name })).getByText(/tokens ·/);
      return head.querySelector("strong")!.textContent;
    });
    const sum = laneDollars.reduce((n, d) => n + Number(d!.replace(/[^0-9.]/g, "")), 0);
    expect(Math.abs(sum - t.dollars)).toBeLessThan(0.011); // each figure is rounded to the cent
    const build = screen.getByRole("region", { name: "Build" });
    expect(within(build).getByText("Round 1")).toBeInTheDocument();
    expect(within(build).getByText("Amendment 1")).toBeInTheDocument();
    expect(within(build).getByText("No session ran in this round.")).toBeInTheDocument();
    expect(within(build).getByRole("link", { name: "Developer" })).toHaveAttribute("href", "/cards/c1/sessions/dev");
    const keeper = within(build).getByRole("link", { name: "Spec keeper · batch" });
    expect(keeper).toHaveAttribute("href", "/cards/c1/sessions/keeper");
    expect(keeper.closest("tr")).toHaveTextContent("2 turns, in the spec writer's session · round 1");
    const sub = within(build).getByRole("link", { name: "Chunk A" });
    expect(sub).toHaveAttribute("href", "/cards/c1/sessions/dev");
    expect(sub.closest("tr")).toHaveAttribute("data-sub");
    expect(sub.closest("tr")).toHaveTextContent("Subagent · general-purpose");
    expect(sub.closest("tr")).toHaveTextContent("Haiku");
    expect(within(build).getByText("Round 1").closest("tr")).toHaveTextContent("26 Nov 09:12 · 48 min");
    expect(screen.queryByRole("link", { name: /^←/ })).toBeNull();
    expect(screen.queryByRole("heading", { level: 1, name: "Tokens" })).toBeNull();
    expect(cardSpy).not.toHaveBeenCalled();
  });

  it("says so for running and not-recorded rows and never shows 0 for them", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue(gaps);
    mount();
    const total = await screen.findByRole("region", { name: "This card" });
    expect(within(total).getByText("This card, what was recorded")).toBeInTheDocument();
    expect(within(total).getByText(/Not recorded: Refine and Plan\. They ran before the hive counted tokens/)).toBeInTheDocument();
    expect(within(total).getByText("▶ 1 turn running in Check round 2. Their tokens are counted when they end.")).toBeInTheDocument();
    // Nothing recorded yet: the total says so, with no 0 anywhere.
    expect(within(total).getByText("Counted when the turns end")).toBeInTheDocument();
    expect(total.textContent).not.toMatch(/≈ \$0\.00|\b0 tokens/);
    expect(within(total).getAllByText("–")).toHaveLength(4);
    const refine = screen.getByRole("region", { name: "Refine" });
    expect(within(refine).getByText("Not recorded", { selector: "span" })).toBeInTheDocument();
    expect(within(refine).getByText("Not recorded: ran before the hive counted tokens")).toBeInTheDocument();
    expect(within(refine).getByText("Before rounds were recorded")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Plan" })).getByText("Not recorded: cut off by a restart")).toBeInTheDocument();
    const check = screen.getByRole("region", { name: "Check" });
    expect(within(check).getByText("Counted when the turn ends")).toBeInTheDocument();
    expect(within(check).getByText("▶ running")).toBeInTheDocument();
    expect(within(check).getByText("Round 2").closest("tr")).toHaveTextContent(/since/);
    for (const name of ["Refine", "Plan", "Check"]) {
      for (const td of screen.getByRole("region", { name }).querySelectorAll("tbody td")) {
        expect(td.textContent).not.toMatch(/^0$|≈ \$0\.00/);
      }
    }
  });

  it("says 'so far' while turns run and nothing was missed", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue({ lanes: [{ lane: "check", rounds: [round(1, [row({}), row({ sessionId: "r2", running: 1, turns: 2 })])] }] });
    mount();
    expect(await screen.findByText("This card, so far")).toBeInTheDocument();
  });

  it("refetches on its own card's events and ignores other cards'", async () => {
    const tokens = vi.spyOn(api, "tokens").mockResolvedValue(settled);
    mount();
    await screen.findByRole("region", { name: "This card" });
    expect(tokens).toHaveBeenCalledTimes(1);
    await emit({ type: "tokens.updated", cardId: "other" });
    await emit({ type: "turn.started", cardId: "other" });
    await emit({ type: "card.updated", card: { id: "other" } as never });
    expect(tokens).toHaveBeenCalledTimes(1);
    await emit({ type: "tokens.updated", cardId: "c1" });
    expect(tokens).toHaveBeenCalledTimes(2);
    await emit({ type: "turn.started", cardId: "c1" });
    expect(tokens).toHaveBeenCalledTimes(3);
    await emit({ type: "card.updated", card: { id: "c1" } as never });
    expect(tokens).toHaveBeenCalledTimes(4);
  });

  it("gives each round an id: the lane and its n, or -before for the round from before rounds were recorded", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue({
      lanes: [
        ...settled.lanes,
        { lane: "refine", rounds: [round(null, [row({ role: "product-owner", sessionId: "po" })])] },
      ],
    });
    const { container } = mount();
    await screen.findByRole("region", { name: "This card" });
    for (const id of ["build-1", "build-2", "build-3", "ship-1", "refine-before"]) {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it("scrolls the round named by the URL's hash into view once the tokens have loaded, once per hash", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue(settled);
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { container } = mount("/cards/c1/tokens#build-2");
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
    expect(scroll.mock.contexts[0]).toBe(container.querySelector("#build-2"));
    await emit({ type: "tokens.updated", cardId: "c1" });
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("shows an error when the read fails, and says a missing card is gone", async () => {
    vi.spyOn(api, "tokens").mockRejectedValue(new Error("Request failed (404)"));
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("This card is gone.");
  });

  it("lists the price table and its date in the fold", async () => {
    vi.spyOn(api, "tokens").mockResolvedValue(settled);
    mount();
    await screen.findByRole("region", { name: "This card" });
    const fold = screen.getByText("How dollars are estimated").closest("details")!;
    expect(fold).toHaveTextContent("last updated on 29 Nov 2026");
    for (const p of PRICES) expect(within(fold).getByText(p.id)).toBeInTheDocument();
    expect(within(fold).getByText("$0.125")).toBeInTheDocument();
    expect(within(fold).getByRole("link", { name: "Copied from the pricing page" })).toHaveAttribute("target", "_blank");
  });
});
