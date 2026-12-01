import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardResponse, HiveEvent, ProjectSummary } from "@hive/shared";

// Subscribes in an effect, as the real hook does, so every mounted listener hears every event.
const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const listener = (event: HiveEvent) => ref.current(event);
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      }, []);
    },
    useStreamOpen: () => {},
    subscribe: () => () => {},
    onStreamOpen: () => () => {},
  };
});

import { api } from "../api/client";
import { PROJECT_FILTER_KEY, ProjectFilterProvider, useProjectFilter } from "./projectFilterContext";

const project = (id: string, name: string): ProjectSummary => ({
  id,
  name,
  path: `/r/${id}`,
  trustWarning: false,
  notify: true,
  color: "blue",
});
const A = project("A", "alpha");
const B = project("B", "beta");
const C = project("C", "gamma");
const D = project("D", "delta");

const boardOf = (...projects: ProjectSummary[]): BoardResponse => ({ projects, cards: [], chats: [] });

function Probe({ ids = ["A", "B", "C"] }: { ids?: string[] }) {
  const { projects, loaded, label, filtered, isShown, toggle, showAll } = useProjectFilter();
  return (
    <div>
      <p data-testid="count">{projects.length}</p>
      <p data-testid="loaded">{String(loaded)}</p>
      <p data-testid="label">{label}</p>
      <p data-testid="filtered">{String(filtered)}</p>
      <p data-testid="shown">{ids.filter(isShown).join(",")}</p>
      {ids.map((id) => (
        <button key={id} onClick={() => toggle(id)}>
          toggle {id}
        </button>
      ))}
      <button onClick={showAll}>show all</button>
    </div>
  );
}

const text = (id: string) => screen.getByTestId(id).textContent;
const stored = () => localStorage.getItem(PROJECT_FILTER_KEY);
const store = (value: unknown) => localStorage.setItem(PROJECT_FILTER_KEY, JSON.stringify(value));

async function renderLoaded(ids?: string[], projects = [A, B, C]) {
  vi.spyOn(api, "board").mockResolvedValue(boardOf(...projects));
  const view = render(
    <ProjectFilterProvider>
      <Probe ids={ids} />
    </ProjectFilterProvider>,
  );
  await screen.findByText(String(projects.length), { selector: '[data-testid="count"]' });
  await screen.findByText("true", { selector: '[data-testid="loaded"]' });
  return view;
}

const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("ProjectFilterProvider", () => {
  it("shows every project with nothing stored", async () => {
    await renderLoaded();
    expect(text("label")).toBe("All projects");
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C");
  });

  it("from All projects, a tick shows only that project and stores the others as hidden", async () => {
    await renderLoaded();
    await click("toggle A");
    expect(text("shown")).toBe("A");
    expect(text("label")).toBe("alpha");
    expect(text("filtered")).toBe("true");
    expect(JSON.parse(stored()!)).toEqual(["B", "C"]);
  });

  it("names the count with several shown, and unticking the last shown is All projects again", async () => {
    await renderLoaded();
    await click("toggle A");
    await click("toggle B");
    expect(text("shown")).toBe("A,B");
    expect(text("label")).toBe("2 projects");
    expect(JSON.parse(stored()!)).toEqual(["C"]);
    await click("toggle A");
    expect(text("label")).toBe("beta");
    await click("toggle B");
    expect(text("label")).toBe("All projects");
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C");
    expect(JSON.parse(stored()!)).toEqual([]);
  });

  it("showing the last hidden project is All projects again", async () => {
    await renderLoaded();
    await click("toggle A");
    await click("toggle B");
    await click("toggle C");
    expect(text("filtered")).toBe("false");
    expect(text("label")).toBe("All projects");
  });

  it("showAll() clears the filter and stores an empty list", async () => {
    await renderLoaded();
    await click("toggle A");
    await click("show all");
    expect(text("label")).toBe("All projects");
    expect(text("shown")).toBe("A,B,C");
    expect(JSON.parse(stored()!)).toEqual([]);
  });

  it("keeps the filter across a remount, standing in for a reload", async () => {
    const { unmount } = await renderLoaded();
    await click("toggle A");
    unmount();
    await renderLoaded();
    expect(text("label")).toBe("alpha");
    expect(text("filtered")).toBe("true");
    expect(text("shown")).toBe("A");
  });

  it("clears a stored value that hides every project once the list loads, and not before", async () => {
    store(["A", "B", "C"]);
    let resolve!: (board: BoardResponse) => void;
    vi.spyOn(api, "board").mockImplementation(() => new Promise((r) => (resolve = r)));
    const write = vi.spyOn(Storage.prototype, "setItem");
    render(
      <ProjectFilterProvider>
        <Probe ids={["A", "B", "C", "D"]} />
      </ProjectFilterProvider>,
    );
    expect(write).not.toHaveBeenCalled();
    await act(async () => resolve(boardOf(A, B, C)));
    expect(text("label")).toBe("All projects");
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C,D");
    expect(JSON.parse(stored()!)).toEqual([]);
    // A project added later is one of all, not the only one shown.
    act(() => {
      for (const listener of listeners) listener({ type: "project.updated", project: D });
    });
    expect(text("label")).toBe("All projects");
    expect(text("shown")).toBe("A,B,C,D");
  });

  it("shows All projects for a stored value of unknown ids only", async () => {
    store(["Z"]);
    const write = vi.spyOn(Storage.prototype, "setItem");
    await renderLoaded();
    expect(text("label")).toBe("All projects");
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C");
    expect(write).not.toHaveBeenCalled();
  });

  it.each([["{"], ['"A"'], ['{"0":"B"}'], ["[1,2]"], ['["B",3]']])("reads %s as no filter", async (raw) => {
    localStorage.setItem(PROJECT_FILTER_KEY, raw);
    await renderLoaded();
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C");
  });

  it("reads storage that refuses as no filter", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await renderLoaded();
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C");
  });

  it("keeps the filter for the visit when storage refuses the write", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await renderLoaded();
    await click("toggle A");
    expect(text("shown")).toBe("A");
    expect(text("label")).toBe("alpha");
  });

  it("goes by the stored ids before the list loads, without filtering, labelling or writing", async () => {
    store(["B"]);
    let resolve!: (board: BoardResponse) => void;
    vi.spyOn(api, "board").mockImplementation(() => new Promise((r) => (resolve = r)));
    const write = vi.spyOn(Storage.prototype, "setItem");
    render(
      <ProjectFilterProvider>
        <Probe />
      </ProjectFilterProvider>,
    );
    expect(text("shown")).toBe("A,C");
    expect(text("filtered")).toBe("false");
    expect(text("label")).toBe("All projects");
    await click("toggle A");
    await click("show all");
    expect(text("shown")).toBe("A,C");
    expect(write).not.toHaveBeenCalled();

    await act(async () => resolve(boardOf(A, B, C)));
    expect(text("filtered")).toBe("true");
    expect(text("label")).toBe("2 projects");
    expect(text("shown")).toBe("A,C");
  });

  it("stores only existing ids, dropping a stale one", async () => {
    store(["B", "Z"]);
    await renderLoaded();
    expect(text("shown")).toBe("A,C");
    await click("toggle C");
    expect(JSON.parse(stored()!)).toEqual(["B", "C"]);
  });

  it("shows an id it doesn't know, and a project added while the filter is on", async () => {
    store(["B", "C"]);
    await renderLoaded(["A", "B", "C", "D"]);
    expect(text("shown")).toBe("A,D");
    expect(text("label")).toBe("alpha");
    act(() => {
      for (const listener of listeners) listener({ type: "project.updated", project: D });
    });
    expect(text("count")).toBe("4");
    expect(text("shown")).toBe("A,D");
    expect(text("label")).toBe("2 projects");
  });

  it("drops a removed project, and clears the filter when it was the only one shown", async () => {
    store(["B", "C"]);
    await renderLoaded(["A", "B", "C", "D"]);
    expect(text("label")).toBe("alpha");
    act(() => {
      for (const listener of listeners) listener({ type: "project.deleted", projectId: "A" });
    });
    expect(text("count")).toBe("2");
    expect(text("label")).toBe("All projects");
    expect(text("filtered")).toBe("false");
    expect(JSON.parse(stored()!)).toEqual([]);
    // Adding a project afterwards doesn't bring B and C's old hiding back: everything stays shown.
    act(() => {
      for (const listener of listeners) listener({ type: "project.updated", project: D });
    });
    expect(text("count")).toBe("3");
    expect(text("label")).toBe("All projects");
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C,D");
  });

  it("clears a filter whose only shown project went while the page was closed", async () => {
    store(["B", "C"]);
    await renderLoaded(["B", "C", "D"], [B, C]);
    expect(text("label")).toBe("All projects");
    expect(JSON.parse(stored()!)).toEqual([]);
    act(() => {
      for (const listener of listeners) listener({ type: "project.updated", project: D });
    });
    expect(text("label")).toBe("All projects");
    expect(text("shown")).toBe("B,C,D");
  });

  it("renames the label when a shown project is removed and others stay shown", async () => {
    store(["C"]);
    await renderLoaded();
    expect(text("label")).toBe("2 projects");
    act(() => {
      for (const listener of listeners) listener({ type: "project.deleted", projectId: "B" });
    });
    expect(text("label")).toBe("alpha");
    expect(text("filtered")).toBe("true");
  });

  it("keeps isShown the same function across renders that change nothing it reads", async () => {
    const seen = new Set<unknown>();
    function Recorder() {
      const { isShown } = useProjectFilter();
      seen.add(isShown);
      return null;
    }
    function Host() {
      const [n, setN] = useState(0);
      return (
        <>
          <button onClick={() => setN(n + 1)}>render {n}</button>
          <Recorder />
        </>
      );
    }
    vi.spyOn(api, "board").mockResolvedValue(boardOf(A, B, C));
    render(
      <ProjectFilterProvider>
        <Host />
        <Probe />
      </ProjectFilterProvider>,
    );
    await screen.findByText("3", { selector: '[data-testid="count"]' });
    const before = seen.size;
    await click("render 0");
    await click("render 1");
    expect(seen.size).toBe(before);
  });

  it("says All projects before the first load, and Projects once the list loads empty", async () => {
    let resolve!: (board: BoardResponse) => void;
    vi.spyOn(api, "board").mockImplementation(() => new Promise((r) => (resolve = r)));
    render(
      <ProjectFilterProvider>
        <Probe />
      </ProjectFilterProvider>,
    );
    expect(text("loaded")).toBe("false");
    expect(text("label")).toBe("All projects");
    await act(async () => resolve(boardOf()));
    expect(text("loaded")).toBe("true");
    expect(text("label")).toBe("Projects");
    expect(text("filtered")).toBe("false");
  });

  it("turns Projects into All projects when the first project arrives", async () => {
    await renderLoaded(undefined, []);
    expect(text("label")).toBe("Projects");
    act(() => {
      for (const listener of listeners) listener({ type: "project.updated", project: A });
    });
    expect(text("count")).toBe("1");
    expect(text("label")).toBe("All projects");
  });

  it("says loaded once the list has loaded", async () => {
    await renderLoaded();
    expect(text("loaded")).toBe("true");
  });

  it("says Projects when the last project is removed", async () => {
    await renderLoaded(undefined, [A]);
    expect(text("label")).toBe("All projects");
    act(() => {
      for (const listener of listeners) listener({ type: "project.deleted", projectId: "A" });
    });
    expect(text("label")).toBe("Projects");
  });

  it("shows everything and does nothing outside a provider", async () => {
    store(["B"]);
    render(<Probe />);
    expect(text("loaded")).toBe("false");
    expect(text("label")).toBe("All projects");
    expect(text("filtered")).toBe("false");
    expect(text("shown")).toBe("A,B,C");
    await click("toggle A");
    await click("show all");
    expect(text("shown")).toBe("A,B,C");
    expect(JSON.parse(stored()!)).toEqual(["B"]);
  });
});
