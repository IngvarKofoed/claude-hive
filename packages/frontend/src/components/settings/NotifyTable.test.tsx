import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOTIFY_KINDS, type ProjectSummary, type SettingsResponse } from "@hive/shared";

let settings: SettingsResponse;
const set = vi.fn();
vi.mock("../notifySettings", () => ({ useNotifySettings: () => ({ settings, set, reload: vi.fn() }) }));

import { api } from "../../api/client";
import { NotifyTable } from "./NotifyTable";
import css from "./NotifyTable.module.css?raw";
import tokens from "../../styles/tokens.css?raw";

const ALL = { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true };
const make = (mac = true, phone = true): SettingsResponse =>
  ({
    notifications: { enabled: mac, kinds: { ...ALL } },
    phone: { notifications: { enabled: phone, kinds: { ...ALL } } },
  }) as unknown as SettingsResponse;

const flux: ProjectSummary = {
  id: "p1",
  name: "flux",
  path: "~/flux",
  trustWarning: false,
  notify: true,
  notifyPhone: true,
  color: "blue",
  icon: null,
};
const printer = { name: "printer", node: [["rect", { x: "6", y: "14", width: "12", height: "8" }]] } as ProjectSummary["icon"];
const mill: ProjectSummary = { ...flux, id: "p2", name: "mill", color: "green" };

const onProject = vi.fn();
function show(projects: ProjectSummary[] = [flux, mill], projectsError: string | null = null) {
  render(<NotifyTable projects={projects} projectsError={projectsError} onProject={onProject} />);
}
const sw = (name: string) => screen.getByRole("switch", { name });

beforeEach(() => {
  settings = make();
  set.mockClear();
  onProject.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("NotifyTable marks", () => {
  it("draws a project's icon on its row, and a dot where it has none", () => {
    show([{ ...flux, icon: printer }, mill]);
    const rows = screen.getAllByRole("rowheader").filter((h) => /flux|mill/.test(h.textContent ?? ""));
    expect(rows[0]!.querySelector("svg")).not.toBeNull();
    expect(rows[1]!.querySelector("svg")).toBeNull();
    expect(rows[1]!.querySelector('[data-project-color="green"]')).not.toBeNull();
  });
});

describe("NotifyTable structure", () => {
  it("has Mac and iPhone columns and rows in order", () => {
    show();
    const heads = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual(["", "Mac", "iPhone"]);
    // The section rows head their row groups.
    const rowHeads = screen.getAllByRole("rowheader").map((h) => h.textContent ?? "");
    const kindLabels = NOTIFY_KINDS.map((k) => k.label);
    expect(kindLabels.indexOf("Usage limit")).toBe(kindLabels.indexOf("Stuck") + 1);
    const expected = ["Send notifications", "Kinds", ...kindLabels, "Projects", "flux", "mill"];
    expect(rowHeads).toHaveLength(expected.length);
    expected.forEach((text, i) => expect(rowHeads[i]!.startsWith(text)).toBe(true));
    expect(screen.getByText("Off sends nothing to that device, whatever the switches below say.")).toBeInTheDocument();
    expect(screen.getByText(NOTIFY_KINDS[2]!.description)).toBeInTheDocument();
    expect(screen.getByText("Each device has its own switches. A new project starts on for both.")).toBeInTheDocument();
  });
  it("says there are no projects", () => {
    show([]);
    expect(screen.getByText("No projects yet.")).toBeInTheDocument();
  });
  it("shows the projects error as an alert instead of project rows", () => {
    show([], "Could not load projects.");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load projects.");
    expect(screen.queryByText("No projects yet.")).toBeNull();
  });
  it("names every switch uniquely", () => {
    show();
    const names = screen.getAllByRole("switch").map((s) => s.getAttribute("aria-labelledby")).map((id) => document.getElementById(id!)!.textContent);
    expect(names).toHaveLength(2 + 6 * 2 + 2 * 2);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("Send notifications to your Mac");
    expect(names).toContain("Usage limit on your iPhone");
    expect(names).toContain("mill on your Mac");
  });
});

describe("NotifyTable greying", () => {
  it("greys the iPhone's kinds and projects while its master is off", async () => {
    settings = make(true, false);
    show();
    expect(sw("Send notifications to your iPhone")).not.toBeChecked();
    expect(sw("Send notifications to your iPhone")).toBeEnabled();
    expect(sw("Send notifications to your Mac")).toBeEnabled();
    for (const k of NOTIFY_KINDS) {
      expect(sw(`${k.label} on your iPhone`)).toBeDisabled();
      expect(sw(`${k.label} on your Mac`)).toBeEnabled();
    }
    expect(sw("flux on your iPhone")).toBeDisabled();
    expect(sw("flux on your Mac")).toBeEnabled();
  });
  it("greys the Mac's kinds and projects while its master is off", () => {
    settings = make(false, true);
    show();
    expect(sw("Send notifications to your Mac")).toBeEnabled();
    expect(sw("Send notifications to your iPhone")).toBeEnabled();
    for (const k of NOTIFY_KINDS) {
      expect(sw(`${k.label} on your Mac`)).toBeDisabled();
      expect(sw(`${k.label} on your iPhone`)).toBeEnabled();
    }
    expect(sw("flux on your Mac")).toBeDisabled();
    expect(sw("flux on your iPhone")).toBeEnabled();
  });
});

describe("NotifyTable saving", () => {
  it("sends the phone master off through patchPhoneSettings", async () => {
    show();
    const answer = make();
    const patch = vi.spyOn(api, "patchPhoneSettings").mockResolvedValue(answer);
    await userEvent.click(sw("Send notifications to your iPhone"));
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ enabled: false }));
    expect(set).toHaveBeenCalledWith(answer);
  });
  it("sends the Mac master off through patchSettings", async () => {
    show();
    const answer = make();
    const patch = vi.spyOn(api, "patchSettings").mockResolvedValue(answer);
    await userEvent.click(sw("Send notifications to your Mac"));
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ enabled: false }));
    expect(set).toHaveBeenCalledWith(answer);
  });
  it("sends only the flipped kind, for each device", async () => {
    show();
    const mac = vi.spyOn(api, "patchSettings").mockResolvedValue(make());
    const phone = vi.spyOn(api, "patchPhoneSettings").mockResolvedValue(make());
    await userEvent.click(sw("Questions on your Mac"));
    await waitFor(() => expect(mac).toHaveBeenCalledWith({ kinds: { questions: false } }));
    await userEvent.click(sw("Questions on your iPhone"));
    await waitFor(() => expect(phone).toHaveBeenCalledWith({ kinds: { questions: false } }));
    expect(phone).toHaveBeenCalledTimes(1);
    expect(mac).toHaveBeenCalledTimes(1);
  });
  it("shows the new state while the save runs", async () => {
    show();
    let resolve!: (s: SettingsResponse) => void;
    vi.spyOn(api, "patchSettings").mockReturnValue(new Promise((r) => (resolve = r)));
    await userEvent.click(sw("Questions on your Mac"));
    expect(sw("Questions on your Mac")).not.toBeChecked();
    expect(sw("Questions on your iPhone")).toBeChecked();
    resolve(make());
    await waitFor(() => expect(set).toHaveBeenCalled());
  });
  it("puts the stored state back after a failure, with one alert", async () => {
    show();
    vi.spyOn(api, "patchSettings").mockRejectedValue(new Error("Boom"));
    await userEvent.click(sw("Questions on your Mac"));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
    expect(screen.getByRole("alert")).toHaveTextContent("Boom");
    expect(sw("Questions on your Mac")).toBeChecked();
    expect(set).not.toHaveBeenCalled();
  });
  it("sends a project's switches and hands the answer on", async () => {
    show();
    const macNext = { ...flux, notify: false };
    const phoneNext = { ...flux, notifyPhone: false };
    const mac = vi.spyOn(api, "setProjectNotify").mockResolvedValue(macNext);
    const phone = vi.spyOn(api, "setProjectNotifyPhone").mockResolvedValue(phoneNext);
    await userEvent.click(sw("flux on your Mac"));
    await waitFor(() => expect(mac).toHaveBeenCalledWith("p1", false));
    expect(onProject).toHaveBeenCalledWith(macNext);
    await userEvent.click(sw("flux on your iPhone"));
    await waitFor(() => expect(phone).toHaveBeenCalledWith("p1", false));
    expect(onProject).toHaveBeenCalledWith(phoneNext);
  });
  it("shows each project's stored value per device", () => {
    show([{ ...flux, notify: true, notifyPhone: false }]);
    expect(sw("flux on your Mac")).toBeChecked();
    expect(sw("flux on your iPhone")).not.toBeChecked();
  });
  it("shows a project's flipped switch at once", async () => {
    show();
    vi.spyOn(api, "setProjectNotify").mockReturnValue(new Promise(() => {}));
    await userEvent.click(sw("flux on your Mac"));
    expect(sw("flux on your Mac")).not.toBeChecked();
    expect(within(screen.getByRole("table")).getAllByRole("switch").length).toBeGreaterThan(0);
  });
});

describe("NotifyTable stylesheet", () => {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  it("sticks the heading row, and offsets it under the pinned header on the phone", () => {
    expect(bare).toMatch(/thead th\s*\{[^}]*position:\s*sticky/);
    const phone = bare.slice(bare.indexOf("@media (max-width: 40rem)"));
    expect(phone).toContain("@media (max-width: 40rem)");
    expect(phone).toMatch(/top:\s*var\(--header-height, 0px\)/);
  });
  it("never sets overflow, which would break the sticky row", () => {
    expect(bare).not.toMatch(/overflow\s*:/);
  });
  it("has its three size tokens", () => {
    for (const name of ["--notify-table-label-max", "--notify-table-col", "--notify-table-col-phone"]) {
      expect(tokens).toMatch(new RegExp(`${name}:\\s*\\d+px;`));
    }
  });
});
