import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent, ProjectSummary, RoleInfo, Rulebook as RulebookData } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
const openers = new Set<() => void>();
vi.mock("../api/events", () => ({
  useHiveEvents: (handler: (event: HiveEvent) => void) => {
    listeners.clear();
    listeners.add(handler);
  },
  useStreamOpen: (handler: () => void) => {
    openers.clear();
    openers.add(handler);
  },
}));

import { api } from "../api/client";
import { Rulebook } from "./Rulebook";

const project: ProjectSummary = { id: "p1", name: "flux", path: "~/work/flux", trustWarning: false, notify: true, notifyPhone: true, icon: null, color: "blue" };

const role = (name: string, lane: RoleInfo["lane"], description: string | null = null): RoleInfo => ({
  name,
  lane,
  model: "opus",
  kind: "work",
  description,
  instructions: "",
  extras: [],
  report: null,
  tools: [],
  taskTools: false,
  browser: false,
});
const roles: RoleInfo[] = [role("designer", "mockup", "Makes a mockup."), role("developer", "build", "Builds the card."), role("manager", null, "Answers questions.")];

const book = (over: Partial<RulebookData> = {}): RulebookData => ({
  path: "docs/hive/rulebook.md",
  blob: "blob1",
  groups: [
    { role: null, rules: ["Use the existing button styles", "Keep it\nshort"] },
    { role: "designer", rules: ["Copy the app's look"] },
    { role: "manager", rules: ["Ask before adding a library"] },
    { role: "ghost", rules: ["Nobody reads this"] },
  ],
  unread: 0,
  changed: { commit: "4b7d21e0000", at: new Date(Date.now() - 2 * 86_400_000).toISOString() },
  ...over,
});

function emit(event: HiveEvent) {
  act(() => {
    for (const l of listeners) l(event);
  });
}

async function show(rulebook: RulebookData) {
  const spy = vi.spyOn(api, "rulebook").mockResolvedValue(rulebook);
  vi.spyOn(api, "roles").mockResolvedValue({ roles });
  render(<Rulebook project={project} />);
  await screen.findByText(/Loading the rulebook|Each new session|No rulebook yet/);
  await waitFor(() => expect(screen.queryByText("Loading the rulebook…")).toBeNull());
  return spy;
}

const region = () => screen.getByRole("region", { name: "Rulebook" });
const edit = () => userEvent.click(screen.getByRole("button", { name: "Edit" }));
const boxes = () => screen.getAllByRole("textbox") as HTMLTextAreaElement[];

beforeEach(() => {
  listeners.clear();
  openers.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("Rulebook reading", () => {
  it("shows the head line, the explanation and a row per group, Every role first", async () => {
    await show(book());
    expect(region().textContent).toContain("docs/hive/rulebook.md on main · 4 rules · changed 2 d ago".replace("4 rules", "5 rules"));
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.getByText(/Each new session reads this from main when it starts/)).toBeTruthy();
    expect(screen.getByText("Every session in flux, whatever its role.")).toBeTruthy();
    expect(screen.getByText("Makes a mockup.")).toBeTruthy();
    expect(screen.getByText("Answers questions.")).toBeTruthy();
    expect(screen.getByText("Designer")).toBeTruthy();
    expect(within(region()).getByText("Mockup")).toBeTruthy();
    expect(within(region()).getByText("Across lanes")).toBeTruthy();
    expect(screen.getByText(/No role is named/).textContent).toContain("ghost");
    expect(screen.getByText(/No role is named/).textContent).toContain("no session gets these rules");
    expect(region().textContent!.indexOf("Every role")).toBeLessThan(region().textContent!.indexOf("Designer"));
    expect(screen.getByText(/Keep it\s*short/).textContent).toBe("Keep it\nshort");
  });

  it("says 1 rule and leaves out 'changed' with no change", async () => {
    await show(book({ groups: [{ role: null, rules: ["One"] }], changed: null }));
    expect(region().textContent).toContain("on main · 1 rule");
    expect(region().textContent).not.toContain("changed");
  });
});

describe("Rulebook with no file", () => {
  it("offers Add a rule, which opens one empty Every role rule with Save greyed", async () => {
    await show(book({ blob: null, groups: [], changed: null }));
    expect(screen.getByText(/No rulebook yet\. flux's sessions get their role prompt/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add a rule" }));
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0]!.value).toBe("");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Save is greyed out: write a rule first.")).toBeTruthy();
  });
});

describe("Rulebook editing", () => {
  it("adds and removes rules, lists only roles without a group, and says an emptied group leaves", async () => {
    await show(book({ groups: [{ role: "designer", rules: ["Copy the look"] }] }));
    await edit();
    expect(screen.getByText("Makes a mockup.")).toBeTruthy();
    const open = () => userEvent.click(screen.getByRole("button", { name: /Choose/ }));
    await open();
    const list = screen.getByRole("group", { name: "Add rules for" });
    const names = within(list).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Every roleEvery session in flux, whatever its role.", "DeveloperBuilds the card.", "ManagerAnswers questions."]);
    expect(within(list).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Build", "Across lanes"]);
    await userEvent.click(within(list).getByRole("button", { name: /^Developer/ }));
    expect(screen.queryByRole("group", { name: "Add rules for" })).toBeNull();
    expect(boxes()).toHaveLength(2);
    expect(screen.getByText("Builds the card.")).toBeTruthy();
    await open();
    expect(within(screen.getByRole("group", { name: "Add rules for" })).queryByRole("button", { name: /^Developer/ })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getAllByRole("button", { name: "Add a rule" })[0]!);
    expect(boxes()).toHaveLength(3);
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]!);
    await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]!);
    expect(screen.getByText("No rules left: Designer leaves the rulebook when you save.")).toBeTruthy();
  });

  it("greys Save until something changes, with Enter saving and Shift+Enter a new line", async () => {
    await show(book({ groups: [{ role: null, rules: ["Old"] }] }));
    const put = vi.spyOn(api, "saveRulebook").mockResolvedValue({ kind: "same", rulebook: book() });
    await edit();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Save is greyed out: nothing has changed yet.")).toBeTruthy();
    await userEvent.type(boxes()[0]!, "{Enter}");
    expect(put).not.toHaveBeenCalled();
    await userEvent.type(boxes()[0]!, "{Shift>}{Enter}{/Shift}more");
    expect(boxes()[0]!.value).toBe("Old\nmore");
    await userEvent.click(screen.getByRole("button", { name: "Add a rule" }));
    await userEvent.type(boxes()[1]!, "  New  ");
    await userEvent.type(boxes()[1]!, "{Enter}");
    expect(put).toHaveBeenCalledWith("p1", { groups: [{ role: null, rules: ["Old\nmore", "New"] }], seen: "blob1" });
  });

  it("mentions lines that aren't rules", async () => {
    await show(book({ unread: 2 }));
    await edit();
    expect(screen.getByText("The file has 2 lines that aren't rules. Save rewrites it without them.")).toBeTruthy();
    expect(screen.getByText(/Save commits only/).textContent).toContain(
      "to main and pushes it. Uncommitted changes in your checkout are never touched.",
    );
  });
});

describe("Rulebook saving", () => {
  async function dirty() {
    await show(book({ groups: [{ role: null, rules: ["Old"] }] }));
    await edit();
    await userEvent.type(boxes()[0]!, "x");
  }

  it("waits on every control while saving, then reports the commit and the checkout", async () => {
    await dirty();
    let finish!: (v: Awaited<ReturnType<typeof api.saveRulebook>>) => void;
    vi.spyOn(api, "saveRulebook").mockReturnValue(new Promise((r) => (finish = r)));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText(/Saving: committing/).textContent).toContain("to main and pushing it…");
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
    expect(boxes()[0]).toBeDisabled();
    await act(async () => finish({ kind: "saved", commit: "4b7d21e99999", pushed: true, checkout: "updated", rulebook: book({ groups: [{ role: null, rules: ["Oldx"] }] }) }));
    expect(screen.getByRole("status").textContent).toBe(
      "Saved to main as 4b7d21e and pushed. New sessions get it from now on. Your checkout's main is up to date.",
    );
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("gives the checkout's reason", async () => {
    await dirty();
    vi.spyOn(api, "saveRulebook").mockResolvedValue({ kind: "saved", commit: "abcdef123", pushed: false, checkout: "you have uncommitted changes", rulebook: book() });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Saved to main as abcdef1. New sessions get it from now on. Your checkout's main wasn't updated: you have uncommitted changes.",
    );
  });

  it("keeps the edits on a failure", async () => {
    await dirty();
    vi.spyOn(api, "saveRulebook").mockRejectedValue(new Error("push refused."));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Not saved: push refused. Nothing reached main, and your edits are still here.",
    );
    expect(boxes()[0]!.value).toBe("Oldx");
  });

  it("offers Save over it when main moved, and resends with over", async () => {
    await dirty();
    const put = vi
      .spyOn(api, "saveRulebook")
      .mockResolvedValueOnce({ kind: "moved", commit: "8e02c4a1111", at: new Date(Date.now() - 12 * 60_000).toISOString() })
      .mockResolvedValueOnce({ kind: "same", rulebook: book() });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Not saved: the rulebook changed on main after you pressed Edit (8e02c4a, 12 min ago). Save over it to replace that version with yours, or Cancel to drop yours and see it.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save over it" }));
    expect(put).toHaveBeenLastCalledWith("p1", { groups: [{ role: null, rules: ["Oldx"] }], seen: "blob1", over: true });
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy());
  });

  it("drops the draft on Cancel and shows the current rulebook", async () => {
    const spy = await show(book({ groups: [{ role: null, rules: ["Old"] }] }));
    await edit();
    await userEvent.type(boxes()[0]!, "x");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy());
    expect(screen.getByText("Old")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe("Rulebook live", () => {
  it("refetches on this project's event when not editing, and ignores other projects", async () => {
    const spy = await show(book({ groups: [{ role: null, rules: ["Old"] }] }));
    emit({ type: "rulebook.updated", projectId: "other" });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockResolvedValue(book({ groups: [{ role: null, rules: ["Fresh"] }] }));
    emit({ type: "rulebook.updated", projectId: "p1" });
    expect(await screen.findByText("Fresh")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("leaves a panel being edited with its draft", async () => {
    const spy = await show(book({ groups: [{ role: null, rules: ["Old"] }] }));
    await edit();
    await userEvent.type(boxes()[0]!, "x");
    emit({ type: "rulebook.updated", projectId: "p1" });
    for (const open of openers) open();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(boxes()[0]!.value).toBe("Oldx");
  });
});

// docs/specs/2026-12-14-reference-files-with-and-autocomplete.md: the Rulebook editor has no @ list.
describe("Rulebook's boxes", () => {
  it("ask for no files on @", async () => {
    await show(book({ groups: [{ role: null, rules: ["Old"] }] }));
    const files = vi.spyOn(api, "files");
    await edit();
    await userEvent.type(boxes()[0]!, " @conc");
    expect(files).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
