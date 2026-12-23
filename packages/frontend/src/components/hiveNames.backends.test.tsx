// The Outcome's first four How-to-verify bullets, across the pages that name a machine
// (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, Outcome): a name set on the page's own hive shows
// on Home, the Board, the Projects selector and a card's band while addresses keep the label; a backend.updated from
// elsewhere changes them with no remount, and clearing it brings the label back; and a move in Settings → Hives
// reorders Home's column and the Board at once, survives a reload, and asks no hive anything.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, CardSummary, ProjectSummary } from "@hive/shared";
import { ORDER_KEY } from "../api/backend";
import { api } from "../api/client";
import { Board } from "../pages/Board";
import { ForYou } from "../pages/ForYou";
import { AddProjectProvider } from "./addProjectContext";
import {
  installBackends,
  MAC,
  STUDIO,
  type BackendsFixture,
} from "./backendFixtures";
import { startBackendNames } from "./backendNames";
import { BackendScope } from "./backendScope";
import { CardBand } from "./CardBand";
import { cardDetail } from "./cardFixtures";
import { ForYouProvider } from "./forYou";
import { NewIdeaProvider } from "./newIdeaContext";
import { ProjectFilter } from "./ProjectFilter";
import { ProjectFilterProvider } from "./projectFilterContext";
import { BackendPanel } from "./settings/BackendPanel";
import { ThemeProvider } from "./theme";

vi.mock("./Header", () => ({ Header: () => null }));

const NAMED = {
  protocol: "https:",
  hostname: "mac.tail4a2b.ts.net",
  port: "4327",
};

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notifyOff: [],
  icon: null,
  color: "blue",
});
const card = (id: string, projectId: string): CardSummary => ({
  id,
  projectId,
  title: `Card ${id}`,
  lane: "build",
  state: "working",
  moveError: null,
  queuePlace: null,
  waiting: null,
  turnStatus: null,
  parkCount: 0,
  paused: false,
  pauseBeforePlanner: false,
  skippedTryIt: null,
  waitsFor: null,
});
const boardOf = (p: ProjectSummary): BoardResponse => ({
  projects: [p],
  cards: [card(`${p.id}-card`, p.id)],
  chats: [],
});

let fx: BackendsFixture;

beforeEach(() => {
  localStorage.clear();
  fx = installBackends([MAC, STUDIO]);
  vi.spyOn(api, "board").mockResolvedValue(boardOf(project("m1", "flux")));
  vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
  vi.spyOn(api, "backendInfo").mockResolvedValue({ name: null, label: "mac" });
  fx.api(STUDIO).board.mockResolvedValue(boardOf(project("s1", "lathe")));
  fx.api(STUDIO).forYou.mockResolvedValue({ chats: [], items: [] });
});
afterEach(() => vi.restoreAllMocks());

function everything() {
  return render(
    <ThemeProvider>
      <MemoryRouter>
        <NewIdeaProvider>
          <AddProjectProvider>
            <ProjectFilterProvider>
              <ForYouProvider>
                <ForYou />
                <Board />
                <ProjectFilter />
                <BackendScope backend={MAC}>
                  <div data-testid="band">
                    <CardBand
                      detail={{ ...cardDetail(), id: "m1-card" }}
                      gone={false}
                      reload={async () => {}}
                      onParked={() => {}}
                      page="lane"
                      viewing={null}
                      linkState={null}
                    />
                  </div>
                </BackendScope>
                <BackendPanel page={NAMED} />
              </ForYouProvider>
            </ProjectFilterProvider>
          </AddProjectProvider>
        </NewIdeaProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const column = () => screen.getByRole("complementary", { name: "In progress" });
/** Home's machine headings, in order. */
const homeHeads = () =>
  Array.from(column().querySelectorAll("h3"))
    .filter((el) => !el.closest("section"))
    .map((el) => el.textContent);
/** The Board's machine headings, in order: its level-2 headings outside Home's column, but the projects'. */
const boardHeads = () =>
  screen
    .getAllByRole("heading", { level: 2 })
    .filter((h) => !column().contains(h))
    .map((h) => h.textContent)
    .filter((text) => text !== "flux" && text !== "lathe");
const band = () => screen.getByTestId("band");
async function selectorGroups() {
  const button = screen.getByRole("button", { name: /Projects:/ });
  if (button.getAttribute("aria-expanded") !== "true")
    await userEvent.click(button);
  const panel = document.getElementById(button.getAttribute("aria-controls")!)!;
  return Array.from(panel.querySelectorAll("p")).map((p) => p.textContent);
}

async function loaded() {
  await within(column()).findByRole("region", { name: "lathe" });
  await screen.findByRole("heading", { level: 2, name: "lathe" });
}

describe("a hive's name, from the hive", () => {
  it("shows the page's own name on Home, the Board, the Projects selector and a card's band, and keeps the label in addresses", async () => {
    fx.setName(MAC, "MacBook");
    everything();
    await loaded();
    expect(homeHeads()).toEqual(["MacBook", "studio"]);
    expect(boardHeads()).toEqual(["MacBook", "studio"]);
    expect(await selectorGroups()).toEqual(
      expect.arrayContaining(["MacBook", "studio"]),
    );
    expect(band().textContent).toContain("MacBook");
    expect(
      within(column()).getByRole("link", { name: /Card m1-card/ }),
    ).toHaveAttribute("href", "/on/mac/cards/m1-card");
  });

  it("follows a backend.updated from elsewhere without a remount, and a cleared name brings the label back", async () => {
    everything();
    act(() => startBackendNames());
    await loaded();
    expect(homeHeads()).toEqual(["mac", "studio"]);
    fx.emit(MAC, {
      type: "backend.updated",
      backend: { name: "MacBook", label: "mac" },
    });
    expect(homeHeads()).toEqual(["MacBook", "studio"]);
    expect(boardHeads()).toEqual(["MacBook", "studio"]);
    expect(band().textContent).toContain("MacBook");
    fx.emit(MAC, {
      type: "backend.updated",
      backend: { name: null, label: "mac" },
    });
    expect(homeHeads()).toEqual(["mac", "studio"]);
    expect(boardHeads()).toEqual(["mac", "studio"]);
    expect(band().textContent).not.toContain("MacBook");
    expect(await selectorGroups()).toEqual(
      expect.arrayContaining(["mac", "studio"]),
    );
  });
});

describe("the hives in your order", () => {
  it("moves studio above the page's own in Settings: Home and the Board follow at once, a reload keeps it, and no hive is asked", async () => {
    const view = everything();
    await loaded();
    expect(homeHeads()).toEqual(["mac", "studio"]);
    type Spied = { mock: { calls: unknown[] } };
    const studioSpies = (Object.values(fx.api(STUDIO)) as unknown[]).filter(
      (v): v is Spied => typeof v === "function" && "mock" in v,
    );
    const spies = [api.board, api.forYou, ...studioSpies] as unknown as Spied[];
    const calls = () =>
      spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const before = calls();

    screen.getByRole("button", { name: "Move studio" }).focus();
    await userEvent.keyboard(" {ArrowUp} ");
    expect(homeHeads()).toEqual(["studio", "mac"]);
    expect(boardHeads()).toEqual(["studio", "mac"]);
    expect(calls()).toBe(before);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(ORDER_KEY)!)).toEqual([
      STUDIO.name,
      MAC.name,
    ]);

    // A reload: the page mounts again and reads the order this browser kept.
    view.unmount();
    everything();
    await loaded();
    await waitFor(() => expect(homeHeads()).toEqual(["studio", "mac"]));
    expect(boardHeads()).toEqual(["studio", "mac"]);
  });
});
