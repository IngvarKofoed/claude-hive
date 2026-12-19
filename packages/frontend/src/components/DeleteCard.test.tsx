import { useState } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinEntry, CardDetail } from "@hive/shared";
import { api } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { BackendScope } from "./backendScope";
import { DeleteCard } from "./DeleteCard";

const entry: BinEntry = {
  card: { id: "c1", projectId: "p1", title: "T", lane: "build", branch: "hive/printer-font-c1" },
  binnedAt: "2026-12-14T14:58:00Z",
  goesAt: "2026-12-14T15:58:00Z",
  stopped: [],
  ideas: [],
};

const detail = {
  id: "c1", lane: "build", branch: "hive/printer-font-c1", title: "T", waitedBy: [],
} as unknown as CardDetail;

afterEach(() => vi.restoreAllMocks());

/** What the card's ☰ menu does: a Delete card button that opens the confirm row from outside. */
function Opener({ detail: d, gone, open = false }: { detail: CardDetail; gone: boolean; open?: boolean }) {
  const [confirming, setConfirming] = useState(open);
  return (
    <>
      <button onClick={() => setConfirming(true)}>Delete card</button>
      <DeleteCard detail={d} gone={gone} confirming={confirming} onClose={() => setConfirming(false)} />
    </>
  );
}

/** The board, showing the entry the card page handed over in the location state. */
function Board() {
  const state = useLocation().state as { binned?: BinEntry } | null;
  return <p>The board{state?.binned ? ` with ${state.binned.card.title}` : ""}</p>;
}

/** The card page at /cards/c1, with the board at /board. */
function show(over: Partial<CardDetail> = {}, gone = false) {
  return render(
    <MemoryRouter initialEntries={["/cards/c1"]}>
      <Routes>
        <Route path="/board" element={<Board />} />
        <Route path="/cards/:id" element={<Opener detail={{ ...detail, ...over }} gone={gone} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("DeleteCard", () => {
  it("names the branch and the loss, then deletes and goes to the board", async () => {
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry });
    show();
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByText(
      "Delete this card? It goes to the bin for an hour, where you can restore it. After that, its worktree and " +
        "the branch hive/printer-font-c1 are removed and its history is deleted: work that isn't on main is lost.",
    )).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", []);
    expect(await screen.findByText("The board with T")).toBeInTheDocument();
  });

  it("names an idea's old branches, one or several", async () => {
    show({ lane: "ideas", branch: null, parkCount: 1, parks: [{ lane: "build", branch: "hive/x", at: "2026-12-03T10:00:00Z" }] });
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it. Its old branch hive/x is removed too. Work that isn't on main is lost.")).toBeInTheDocument();
  });

  it("joins several old branches with and", async () => {
    const at = "2026-12-03T10:00:00Z";
    show({
      lane: "ideas", branch: null, parkCount: 3,
      parks: [{ lane: "build", branch: "hive/x", at }, { lane: "spec", branch: "hive/x-2", at }, { lane: "build", branch: "hive/x-3", at }],
    });
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByText(
      "Delete this idea? It goes to the bin for an hour, where you can restore it. Its old branches hive/x, hive/x-2 and hive/x-3 are removed too. Work that isn't on main is lost.",
    )).toBeInTheDocument();
  });

  it("names a parked, started card's current and old branches", async () => {
    show({ lane: "build", branch: "hive/x-2", parkCount: 1, parks: [{ lane: "build", branch: "hive/x", at: "2026-12-03T10:00:00Z" }] });
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByText(
      "Delete this card? It goes to the bin for an hour, where you can restore it. After that, its worktree and " +
        "the branches hive/x-2 and hive/x are removed and its history is deleted: work that isn't on main is lost.",
    )).toBeInTheDocument();
  });

  it("keeps today's idea words for an idea that was never parked", async () => {
    show({ lane: "ideas", branch: null, parkCount: 0, skippedTryIt: null, parks: [] });
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByText("Delete this idea? It goes to the bin for an hour, where you can restore it.")).toBeInTheDocument();
  });

  it("names the ideas that wait for the card, one through the other, and sends their ids", async () => {
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry });
    show({
      waitedBy: [
        { id: "i2", title: "Phase 2", through: null },
        { id: "i3", title: "Phase 3", through: { id: "i2", title: "Phase 2" } },
      ],
    });
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByText(/These 2 ideas wait for it, and go to the bin with it:/)).toBeInTheDocument();
    expect(screen.getByText("Phase 2")).toBeInTheDocument();
    expect(screen.getByText("Phase 3 (waits for Phase 2)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", ["i2", "i3"]);
  });

  it("doesn't go to the board for this tab's own delete until its answer is in, even when card.deleted came first", async () => {
    let answer!: (r: { entry: BinEntry }) => void;
    vi.spyOn(api, "deleteCard").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { rerender } = show();
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    rerender(
      <MemoryRouter initialEntries={["/cards/c1"]}>
        <Routes>
          <Route path="/board" element={<Board />} />
          <Route path="/cards/:id" element={<Opener detail={detail} gone open />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText(/The board/)).not.toBeInTheDocument();
    await act(async () => answer({ entry }));
    expect(await screen.findByText("The board with T")).toBeInTheDocument();
  });

  it("says a landed card's commit stays, and closes on Escape", async () => {
    show({ lane: "done" });
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByText("Delete this card's history? It goes to the bin for an hour, where you can restore it. Its commit on main stays.")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Delete card" })).toBeInTheDocument();
  });

  it("shows a refusal", async () => {
    vi.spyOn(api, "deleteCard").mockRejectedValue(new Error("Wait for the landing to finish."));
    show({ lane: "ship" });
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wait for the landing to finish.");
  });

  it("fetches the card again after a refused delete, so the question names the ideas as they are now", async () => {
    const words = "The ideas that wait for this card changed. Look again before you delete.";
    vi.spyOn(api, "deleteCard").mockRejectedValue(new Error(words));
    const onRefresh = vi.fn();
    render(
      <MemoryRouter>
        <DeleteCard detail={detail} gone={false} confirming onClose={() => {}} onRefresh={onRefresh} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  // docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md: the band greys ☰'s Park and Delete card while it runs.
  it("reports busy when Delete is pressed, and not busy again when the delete is refused", async () => {
    let refuse: (error: Error) => void = () => {};
    vi.spyOn(api, "deleteCard").mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    const onBusy = vi.fn();
    render(
      <MemoryRouter>
        <DeleteCard detail={detail} gone={false} confirming onClose={() => {}} onBusy={onBusy} />
      </MemoryRouter>,
    );
    expect(onBusy).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onBusy.mock.calls).toEqual([[true]]);
    expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
    await act(async () => refuse(new Error("This card is moving. Try again in a moment.")));
    expect(onBusy.mock.calls).toEqual([[true], [false]]);
    expect(screen.getByRole("alert")).toHaveTextContent("This card is moving.");
  });

  it("drops an old refusal when it's closed from outside", async () => {
    vi.spyOn(api, "deleteCard").mockRejectedValue(new Error("Refused."));
    const { rerender } = render(
      <MemoryRouter>
        <DeleteCard detail={detail} gone={false} confirming onClose={() => {}} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByRole("alert");
    rerender(
      <MemoryRouter>
        <DeleteCard detail={detail} gone={false} confirming={false} onClose={() => {}} />
      </MemoryRouter>,
    );
    rerender(
      <MemoryRouter>
        <DeleteCard detail={detail} gone={false} confirming onClose={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows nothing until it is opened from outside, and Cancel closes it again", async () => {
    show();
    expect(screen.queryByRole("group", { name: "Delete this card" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Delete this card" })).toBeNull();
  });

  it("goes to the board when the card was deleted elsewhere", async () => {
    show({}, true);
    expect(await screen.findByText("The board")).toBeInTheDocument();
  });
});

// docs/specs/2026-12-19-several-backends-in-one-page.md: the board's Undo line goes to the bin of the card's machine.
describe("DeleteCard on another machine's card", () => {
  function BoardState() {
    const state = useLocation().state as { binned?: BinEntry; binnedOn?: string } | null;
    return <p>The board on {state?.binnedOn ?? "nothing"}</p>;
  }

  it("deletes on that machine and hands the board the machine's backend with the entry", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const studioDelete = fx.api(STUDIO).deleteCard.mockResolvedValue({ entry });
    const ownDelete = vi.spyOn(api, "deleteCard");
    render(
      <MemoryRouter initialEntries={["/cards/c1"]}>
        <Routes>
          <Route path="/board" element={<BoardState />} />
          <Route
            path="/cards/:id"
            element={
              <BackendScope backend={STUDIO}>
                <Opener detail={detail} gone={false} />
              </BackendScope>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(studioDelete).toHaveBeenCalledWith("c1", []);
    expect(ownDelete).not.toHaveBeenCalled();
    expect(await screen.findByText(`The board on ${STUDIO.base}`)).toBeInTheDocument();
  });
});
