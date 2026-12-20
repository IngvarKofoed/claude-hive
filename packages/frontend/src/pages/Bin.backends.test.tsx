import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinEntry, ProjectSummary } from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

import { api, HttpError } from "../api/client";
import { installBackends, MAC, STUDIO } from "../components/backendFixtures";
import { Bin } from "./Bin";

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${name}`,
  trustWarning: false,
  notifyOff: [],
  icon: null,
  color: "blue",
});
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const entry = (id: string, projectId: string, binnedMinutesAgo: number): BinEntry => ({
  card: { id, projectId, title: `Card ${id}`, lane: "build", branch: `hive/${id}` },
  binnedAt: at(binnedMinutesAgo),
  goesAt: new Date(Date.now() + (60 - binnedMinutesAgo) * 60_000).toISOString(),
  stopped: [],
  ideas: [],
});

afterEach(() => vi.restoreAllMocks());

function setup() {
  const fx = installBackends([MAC, STUDIO]);
  vi.spyOn(api, "bin").mockResolvedValue([entry("m1", "p1", 30), entry("m2", "p1", 10)]);
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [project("p1", "flux")] });
  fx.api(STUDIO).bin.mockResolvedValue([entry("s1", "q1", 20)]);
  fx.api(STUDIO).listProjects.mockResolvedValue({ projects: [project("q1", "sindri")] });
  render(
    <MemoryRouter>
      <Bin />
    </MemoryRouter>,
  );
  return fx;
}

describe("Bin with several backends", () => {
  it("merges every backend's entries newest first, naming the machine after the project", async () => {
    setup();
    await screen.findByText("Card s1");
    const titles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(titles).toEqual(["Card m2", "Card s1", "Card m1"]);
    const studioRow = screen.getByText("Card s1").closest("div")!.parentElement!;
    expect(within(studioRow).getByText("sindri")).toBeInTheDocument();
    expect(within(studioRow).getByText(/studio/)).toBeInTheDocument();
  });

  it("names the machine by the name it gave itself", async () => {
    const fx = setup();
    fx.setName(STUDIO, "Studio Mac");
    await screen.findByText("Card s1");
    const studioRow = screen.getByText("Card s1").closest("div")!.parentElement!;
    expect(within(studioRow).getByText(/Studio Mac/)).toBeInTheDocument();
    expect(screen.queryByText(/ studio$/)).toBeNull();
  });

  it("restores and deletes for good through the entry's own backend", async () => {
    const fx = setup();
    const restore = fx.api(STUDIO).restoreFromBin.mockResolvedValue({ restored: [{ id: "s1", lane: "build" }] } as never);
    const ownRestore = vi.spyOn(api, "restoreFromBin");
    const row = (await screen.findByText("Card s1")).closest("div")!.parentElement!;
    await userEvent.click(within(row).getByRole("button", { name: "Restore" }));
    expect(restore).toHaveBeenCalledWith("s1");
    expect(ownRestore).not.toHaveBeenCalled();
    expect(await screen.findByRole("link", { name: "Open it" })).toHaveAttribute("href", "/on/studio/cards/s1");

    const del = fx.api(STUDIO).deleteFromBin;
    del.mockResolvedValue({ left: [] } as never);
    const rowM = screen.getByText("Card m1").closest("div")!.parentElement!;
    const ownDel = vi.spyOn(api, "deleteFromBin").mockResolvedValue({ left: [] } as never);
    await userEvent.click(within(rowM).getByRole("button", { name: "Delete for good" }));
    await userEvent.click(within(rowM).getAllByRole("button", { name: "Delete for good" })[0]!);
    expect(ownDel).toHaveBeenCalledWith("m1");
    expect(del).not.toHaveBeenCalled();
  });

  it("asks once with the total for Empty the bin, then empties every reachable backend and not an unreachable one", async () => {
    const fx = setup();
    const studioEmpty = fx.api(STUDIO).emptyBin.mockResolvedValue({ left: [] } as never);
    const ownEmpty = vi.spyOn(api, "emptyBin").mockResolvedValue({ left: [] } as never);
    await screen.findByText("Card s1");
    await userEvent.click(screen.getByRole("button", { name: "Empty the bin" }));
    const question = screen.getByRole("group", { name: "Empty the bin" });
    expect(question).toHaveTextContent("3 cards are deleted for good");
    await userEvent.click(within(question).getByRole("button", { name: "Empty the bin" }));
    expect(ownEmpty).toHaveBeenCalledTimes(1);
    expect(studioEmpty).toHaveBeenCalledTimes(1);
  });

  it("leaves an unreachable backend's bin alone", async () => {
    const fx = setup();
    const studioEmpty = fx.api(STUDIO).emptyBin.mockResolvedValue({ left: [] } as never);
    const ownEmpty = vi.spyOn(api, "emptyBin").mockResolvedValue({ left: [] } as never);
    await screen.findByText("Card s1");
    fx.setReach(STUDIO, "unreachable");
    await userEvent.click(screen.getByRole("button", { name: "Empty the bin" }));
    const question = screen.getByRole("group", { name: "Empty the bin" });
    expect(question).toHaveTextContent("2 cards are deleted for good");
    await userEvent.click(within(question).getByRole("button", { name: "Empty the bin" }));
    expect(ownEmpty).toHaveBeenCalledTimes(1);
    expect(studioEmpty).not.toHaveBeenCalled();
  });
});

// One machine's failed read never hides the others' entries.
describe("Bin with a backend whose read fails", () => {
  function setupFailing(error: Error) {
    const fx = installBackends([MAC, STUDIO]);
    vi.spyOn(api, "bin").mockResolvedValue([entry("m1", "p1", 30)]);
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [project("p1", "flux")] });
    fx.api(STUDIO).bin.mockRejectedValue(error);
    fx.api(STUDIO).listProjects.mockResolvedValue({ projects: [] });
    render(
      <MemoryRouter>
        <Bin />
      </MemoryRouter>,
    );
    return fx;
  }

  it("keeps the page's own entries and names the machine that answered with an error", async () => {
    setupFailing(new HttpError("The bin couldn't be read.", 500));
    expect(await screen.findByText("Card m1")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("studio: The bin couldn't be read.");
    expect(screen.queryByText(/The bin is empty/)).toBeNull();
  });

  it("keeps the page's own entries while a machine's read fails before it reads as unreachable", async () => {
    const fx = setupFailing(new TypeError("Failed to fetch"));
    fx.setReach(STUDIO, "checking");
    expect(await screen.findByText("Card m1")).toBeInTheDocument();
    expect(await screen.findByText("studio: Failed to fetch")).toBeInTheDocument();
    fx.setReach(STUDIO, "unreachable");
    expect(await screen.findByText("Can't reach studio yet. Its bin shows once it answers.")).toBeInTheDocument();
    expect(screen.getByText("Card m1")).toBeInTheDocument();
  });
});
