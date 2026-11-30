import { renderHook, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDetail, Landed, ShipPlan } from "@hive/shared";
import { api } from "../api/client";
import { DonePanel, ShipPanel } from "./ShipPanel";
import { useShipPlan } from "./useShipPlan";

const detail = {
  id: "c1",
  lane: "ship",
  landing: false,
  state: "needs-you",
  queuePlace: null, waiting: null,
  chat: [],
} as unknown as CardDetail;
const clean: ShipPlan = {
  base: "origin/main",
  uncommitted: [],
  unpushed: 0,
  tests: "npm test",
  noTestsReason: null,
  checkoutBlocks: false,
  wouldQueue: null,
};

afterEach(() => vi.restoreAllMocks());

describe("ShipPanel", () => {
  it("shows what Land on main will do once the plan is read", () => {
    render(<ShipPanel plan={clean} error={null} />);
    expect(screen.getByRole("heading", { name: "Land on main will:" })).toBeInTheDocument();
    expect(screen.getByText(/Squash the card onto/)).toBeInTheDocument();
    expect(screen.queryByText("Reading what landing will do…")).toBeNull();
  });

  it("says it's reading before the plan is there", () => {
    render(<ShipPanel plan={null} error={null} />);
    expect(screen.getByText("Reading what landing will do…")).toBeInTheDocument();
    expect(screen.queryByText("Land on main will:")).toBeNull();
  });

  it("shows a read error in place of the reading line", () => {
    render(<ShipPanel plan={null} error="Could not read what landing will do." />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not read what landing will do.");
    expect(screen.queryByText("Reading what landing will do…")).toBeNull();
  });

  it("has no buttons: they are in the lane bar", () => {
    render(<ShipPanel plan={{ ...clean, uncommitted: [" M a.ts"], wouldQueue: 2 }} error={null} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("lists uncommitted files, the queue and a no-tests warning", () => {
    render(
      <ShipPanel
        plan={{ ...clean, uncommitted: [" M a.ts", "?? b.ts"], wouldQueue: 2, tests: null, noTestsReason: "the project has no test command" }}
        error={null}
      />,
    );
    expect(screen.getByText("?? b.ts")).toBeInTheDocument();
    expect(screen.getByText("Another card of this project is landing: this card will join the queue, 2nd in line.")).toBeInTheDocument();
    expect(screen.getByText("No tests will run: the project has no test command")).toBeInTheDocument();
  });
});

describe("useShipPlan", () => {
  it("reads the plan, and refetches when landing, state, queuePlace or the chat length changes", async () => {
    const spy = vi.spyOn(api, "shipPlan").mockResolvedValue(clean);
    const { result, rerender } = renderHook(({ d }) => useShipPlan(d), { initialProps: { d: detail } });
    await waitFor(() => expect(result.current.plan).toEqual(clean));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("c1");

    rerender({ d: detail });
    expect(spy).toHaveBeenCalledTimes(1);

    const changes: Array<[string, Partial<CardDetail>]> = [
      ["landing", { landing: true }],
      ["state", { state: "working" }],
      ["queuePlace", { queuePlace: 2 }],
      ["chat length", { chat: [{ kind: "error", id: "e", at: "t", message: "x", actions: [] }] }],
    ];
    let expected = 1;
    let current = detail;
    for (const [, over] of changes) {
      current = { ...current, ...over } as CardDetail;
      rerender({ d: current });
      expected += 1;
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(expected));
    }
  });

  it("reports why it couldn't read", async () => {
    vi.spyOn(api, "shipPlan").mockRejectedValue(new Error("No git"));
    const { result } = renderHook(() => useShipPlan(detail));
    await waitFor(() => expect(result.current.error).toBe("No git"));
    expect(result.current.plan).toBeNull();
  });
});

describe("DonePanel", () => {
  const landed: Landed = { commit: "abcdef1234", subject: "Add it", base: "origin/main", remote: true, checkout: "updated" };

  it("shows the commit, the push and the checkout", () => {
    render(<DonePanel landed={landed} />);
    expect(screen.getByText("abcdef1")).toBeInTheDocument();
    expect(screen.getByText(/Add it/)).toBeInTheDocument();
    expect(screen.getByText("Pushed to origin/main")).toBeInTheDocument();
    expect(screen.getByText("Your checkout's main: up to date")).toBeInTheDocument();
  });

  it("says when local main moved and why the checkout wasn't updated", () => {
    render(<DonePanel landed={{ ...landed, remote: false, checkout: "it has uncommitted changes" }} />);
    expect(screen.getByText("Moved your local main")).toBeInTheDocument();
    expect(screen.getByText("Your checkout's main: it has uncommitted changes")).toBeInTheDocument();
  });
});
