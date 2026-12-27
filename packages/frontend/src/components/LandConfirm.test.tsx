import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ForYouItem, ShipPlan } from "@hive/shared";

vi.mock("../api/events", () => ({
  useHiveEvents: () => {},
  useStreamOpen: () => {},
  subscribe: () => () => {},
  onStreamOpen: () => () => {},
}));

import { api } from "../api/client";
import { ForYouEntry } from "./ForYouEntry";
import { ForYouProvider } from "./forYou";

const item: ForYouItem = {
  card: { id: "c1", projectId: "p", title: "Fix fonts", lane: "ship", state: "needs-you", moveError: null, queuePlace: null, waiting: null, turnStatus: null, parkCount: 0, paused: false, pauseBeforePlanner: false, skippedTryIt: null, waitsFor: null },
  projectName: "flux",
  projectColor: "blue",
  projectIcon: null,
  since: new Date().toISOString(),
  kind: "land",
  text: "Ready to land",
  pending: null,
  actions: [
    { id: "land", label: "Land on main", primary: true, enabled: true, reason: null },
    { id: "back-to-tryit", label: "Back to Try it", primary: false, enabled: true, reason: null },
  ],
  app: null,
  mockup: null,
  whatYouGet: null,
  idea: null,
};

const plan = (over: Partial<ShipPlan> = {}): ShipPlan => ({
  base: "origin/main",
  uncommitted: [],
  unpushed: 0,
  tests: "npm test",
  noTestsReason: null,
  checkoutBlocks: false,
  wouldQueue: null,
  ...over,
});

function show() {
  return render(
    <MemoryRouter>
      <ForYouProvider>
        <ForYouEntry item={item} nowMs={Date.now()} />
      </ForYouProvider>
    </MemoryRouter>,
  );
}

async function open() {
  fireEvent.click(screen.getByRole("button", { name: "Land on main" }));
  return screen.findByRole("group", { name: "Land Fix fonts on main" });
}

afterEach(() => vi.restoreAllMocks());

describe("LandConfirm in a For you entry", () => {
  it("opens on Land on main without posting, reads the plan and lists its steps and warnings", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan({ tests: null, noTestsReason: "No test command.", unpushed: 2 }));
    const land = vi.spyOn(api, "land");
    show();
    await open();
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Land Fix fonts on main?")).toBeTruthy();
    expect(await screen.findByText(/Squash the card onto/)).toBeTruthy();
    expect(screen.getByText(/No tests will run: No test command\./)).toBeTruthy();
    expect(screen.getByText(/Push it to origin\/main/)).toBeTruthy();
    expect(screen.getAllByText(/2 commits that aren't on origin/).length).toBeGreaterThan(0);
    expect(land).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Back to Try it" })).toBeNull();
  });

  it("says the card would join the queue, with Land on main still enabled", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan({ wouldQueue: 2 }));
    show();
    await open();
    expect(
      await screen.findByText("Another card of this project is landing: this card will join the queue, 2nd in line."),
    ).toBeTruthy();
    expect((screen.getAllByRole("button", { name: "Land on main" })[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it("closes on Cancel and on Escape without landing", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan());
    const land = vi.spyOn(api, "land");
    show();
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    await open();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("group")).toBeNull();
    expect(land).not.toHaveBeenCalled();
  });

  it("lands on confirm, then reloads", async () => {
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan());
    const land = vi.spyOn(api, "land").mockResolvedValue({ ok: true });
    show();
    await open();
    await screen.findByText(/Squash the card onto/);
    const before = forYou.mock.calls.length;
    fireEvent.click(screen.getAllByRole("button", { name: "Land on main" })[0]!);
    await waitFor(() => expect(land).toHaveBeenCalledWith("c1"));
    await waitFor(() => expect(forYou.mock.calls.length).toBe(before + 1));
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("greys Land on main for uncommitted files and lands with a discard", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan({ uncommitted: ["M src/a.ts"] }));
    const land = vi.spyOn(api, "land").mockResolvedValue({ ok: true });
    show();
    const row = await open();
    expect(await screen.findByText("M src/a.ts")).toBeTruthy();
    const landBtn = Array.from(row.querySelectorAll("button")).find((b) => b.textContent === "Land on main")!;
    expect((landBtn as HTMLButtonElement).disabled).toBe(true);
    expect(landBtn.title).toBe("Uncommitted work in the card's worktree won't land.");
    expect(screen.getByText("Land on main: Uncommitted work in the card's worktree won't land.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard them and land" }));
    await waitFor(() => expect(land).toHaveBeenCalledWith("c1", { discard: true }));
  });

  it("offers what Ship's last line does: Prepare again & land, or Commit them and land", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const shipPlan = vi.spyOn(api, "shipPlan").mockResolvedValue(plan({ offers: ["prepare-and-land"] }));
    const land = vi.spyOn(api, "land").mockResolvedValue({ ok: true });
    show();
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Prepare again & land" }));
    await waitFor(() => expect(land).toHaveBeenCalledWith("c1", { prepare: true }));
    cleanup();
    shipPlan.mockResolvedValue(plan({ uncommitted: ["?? left.log"], offers: ["prepare-and-land"] }));
    show();
    await open();
    expect(await screen.findByText("?? left.log")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard them, prepare again & land" }));
    await waitFor(() => expect(land).toHaveBeenLastCalledWith("c1", { prepare: true, discard: true }));
    cleanup();
    shipPlan.mockResolvedValue(plan({ uncommitted: ["?? a.uid"], offers: ["commit-and-land"] }));
    show();
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Commit them and land" }));
    await waitFor(() => expect(land).toHaveBeenLastCalledWith("c1", { commit: true }));
  });

  it("shows a failed plan read with Cancel, and a refused land in the open row", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const shipPlan = vi.spyOn(api, "shipPlan").mockRejectedValue(new Error("Could not read the plan."));
    show();
    await open();
    expect(await screen.findByText("Could not read the plan.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    shipPlan.mockResolvedValue(plan());
    vi.spyOn(api, "land").mockRejectedValue(new Error("Another card is landing."));
    await open();
    await screen.findByText(/Squash the card onto/);
    fireEvent.click(screen.getAllByRole("button", { name: "Land on main" })[0]!);
    expect(await screen.findByText("Another card is landing.")).toBeTruthy();
    expect(screen.getByRole("group")).toBeTruthy();
  });
});

describe("LandConfirm in Accept & land on main mode", () => {
  const tryItItem: ForYouItem = {
    ...item,
    card: { ...item.card, lane: "tryit" },
    kind: "try-it",
    actions: [
      { id: "accept-land", label: "Accept & land on main", primary: true, enabled: true, reason: null },
      { id: "accept", label: "Accept", primary: false, enabled: true, reason: null },
    ],
  };
  const showTryIt = () =>
    render(
      <MemoryRouter>
        <ForYouProvider>
          <ForYouEntry item={tryItItem} nowMs={Date.now()} />
        </ForYouProvider>
      </MemoryRouter>,
    );
  const openAccept = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Accept & land on main" }));
    return screen.findByRole("group", { name: "Accept Fix fonts and land it on main" });
  };
  const landButtons = (row: HTMLElement) =>
    Array.from(row.querySelectorAll("button")).filter((b) => b.textContent === "Accept & land on main") as HTMLButtonElement[];

  it("asks with its own heading, offers one button then Cancel, and accepts with land: true then reloads", async () => {
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan());
    const accept = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    showTryIt();
    const row = await openAccept();
    expect(accept).not.toHaveBeenCalled();
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Accept Fix fonts and land it on main?")).toBeTruthy();
    await screen.findByText(/Squash the card onto/);
    expect(Array.from(row.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Accept & land on main", "Cancel"]);
    const before = forYou.mock.calls.length;
    fireEvent.click(landButtons(row)[0]!);
    await waitFor(() => expect(accept).toHaveBeenCalledWith("c1", { land: true }));
    await waitFor(() => expect(forYou.mock.calls.length).toBe(before + 1));
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("Cancel and Escape leave api.accept uncalled", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan());
    const accept = vi.spyOn(api, "accept");
    showTryIt();
    await openAccept();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    await openAccept();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("group")).toBeNull();
    expect(accept).not.toHaveBeenCalled();
  });

  it("greys the button for uncommitted work, and offers Discard them and land, which accepts with land and discard", async () => {
    const forYou = vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan({ uncommitted: ["?? after.png"] }));
    const accept = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    const land = vi.spyOn(api, "land");
    showTryIt();
    const row = await openAccept();
    expect(await screen.findByText("?? after.png")).toBeTruthy();
    expect(Array.from(row.querySelectorAll("button")).map((b) => b.textContent))
      .toEqual(["Accept & land on main", "Commit them and land", "Discard them and land", "Cancel"]);
    expect(screen.getByText(/They can include what the app and its test data wrote while you tried it/)).toBeTruthy();
    const words = "Uncommitted work in the card's worktree won't land.";
    expect(landButtons(row)[0]!.disabled).toBe(true);
    expect(landButtons(row)[0]!.title).toBe(words);
    expect(screen.getByText(`Accept & land on main: ${words}`)).toBeTruthy();
    fireEvent.click(landButtons(row)[0]!);
    expect(accept).not.toHaveBeenCalled();
    const before = forYou.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Discard them and land" }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith("c1", { land: true, discard: true }));
    expect(land).not.toHaveBeenCalled();
    await waitFor(() => expect(forYou.mock.calls.length).toBe(before + 1));
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("Commit them and land accepts with land and commit", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan({ uncommitted: ["?? after.png"] }));
    const accept = vi.spyOn(api, "accept").mockResolvedValue({} as never);
    showTryIt();
    await openAccept();
    fireEvent.click(await screen.findByRole("button", { name: "Commit them and land" }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith("c1", { land: true, commit: true }));
  });

  it("greys the button for unpushed commits and for a checkout that blocks", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const shipPlan = vi.spyOn(api, "shipPlan").mockResolvedValue(plan({ unpushed: 2 }));
    showTryIt();
    let row = await openAccept();
    await screen.findByText(/Squash the card onto/);
    expect(landButtons(row)[0]!.disabled).toBe(true);
    expect(landButtons(row)[0]!.title).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    shipPlan.mockResolvedValue(plan({ checkoutBlocks: true }));
    row = await openAccept();
    await screen.findByText(/Squash the card onto/);
    expect(landButtons(row)[0]!.disabled).toBe(true);
    expect(landButtons(row)[0]!.title).toBeTruthy();
  });

  it("shows a refused accept in the open row", async () => {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "shipPlan").mockResolvedValue(plan());
    vi.spyOn(api, "accept").mockRejectedValue(new Error("Tests are failing."));
    showTryIt();
    const row = await openAccept();
    await screen.findByText(/Squash the card onto/);
    fireEvent.click(landButtons(row)[0]!);
    expect(await screen.findByText("Tests are failing.")).toBeTruthy();
    expect(screen.getByRole("group")).toBeTruthy();
  });
});
