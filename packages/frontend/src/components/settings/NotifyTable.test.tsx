import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary } from "@hive/shared";
import type { SharedNotify } from "../notifySettings";

let hook: SharedNotify;
let mine: string | null = null;
vi.mock("../notifySettings", () => ({ useSharedNotifySettings: () => hook }));
vi.mock("../push", () => ({ thisDevice: () => (mine ? { id: mine, name: "x" } : null) }));

import { api } from "../../api/client";
import { installBackends, MAC, STUDIO } from "../backendFixtures";
import { NotifyTable } from "./NotifyTable";
import { device, notify, response, shared } from "./notifyFixtures";

const project = (id: string, name: string, notifyOff: string[] = []): ProjectSummary => ({
  id,
  name,
  path: `~/${name}`,
  trustWarning: false,
  notifyOff,
  icon: null,
  color: "blue",
});
const chrome = device("d-mac", "Mac · Chrome");
const phone = device("d-phone", "iPhone", { since: "2026-12-02T10:00:00.000Z" });
const kinds = { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true, landed: true };

function setup(set = shared()) {
  const made = notify([{ backend: MAC, settings: response([chrome, phone], set) }], set);
  hook = made.value;
  return made.save;
}
const sw = (name: string) => screen.getByRole("switch", { name });

afterEach(() => {
  mine = null;
  vi.restoreAllMocks();
});

describe("NotifyTable", () => {
  it("says to turn notifications on, on a device, while there is none", () => {
    hook = notify([{ backend: MAC, settings: response([]) }]).value;
    render(<NotifyTable projectsOf={[]} onProject={() => {}} />);
    expect(screen.getByText(/Turn on notifications on a device first/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("has a column per device, oldest first, with this device marked, and every row's switch for each", () => {
    mine = "d-phone";
    setup();
    render(<NotifyTable projectsOf={[{ backend: MAC, projects: [project("p1", "flux")], error: null }]} onProject={() => {}} />);
    const heads = screen.getAllByRole("columnheader").filter((h) => h.textContent);
    expect(heads.map((h) => h.textContent)).toEqual(["Mac · Chrome", "iPhonethis device"]);
    for (const name of ["Mac · Chrome", "iPhone"]) {
      expect(sw(`Send notifications to ${name}`)).toBeChecked();
      expect(sw(`Stuck on ${name}`)).toBeChecked();
      expect(sw(`flux on ${name}`)).toBeChecked();
    }
    expect(screen.getAllByRole("switch")).toHaveLength(2 * (1 + 7 + 1 + 1));
  });

  it("saves one device's Stuck switch through save, and shows it flipped while it runs", async () => {
    const save = setup();
    let done!: () => void;
    save.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    render(<NotifyTable projectsOf={[]} onProject={() => {}} />);
    await userEvent.click(sw("Stuck on iPhone"));
    expect(save).toHaveBeenCalledWith({ device: "d-phone", kind: "stuck", on: false });
    expect(sw("Stuck on iPhone")).not.toBeChecked();
    expect(sw("Stuck on Mac · Chrome")).toBeChecked();
    done();
    await waitFor(() => expect(sw("Stuck on iPhone")).toBeChecked());
  });

  it("has a Landed on main row with a switch per device, on to start, saved for its own device", async () => {
    const save = setup();
    render(<NotifyTable projectsOf={[]} onProject={() => {}} />);
    expect(screen.getByText("Landed on main")).toBeInTheDocument();
    expect(sw("Landed on main on Mac · Chrome")).toBeChecked();
    expect(sw("Landed on main on iPhone")).toBeChecked();
    await userEvent.click(sw("Landed on main on iPhone"));
    expect(save).toHaveBeenCalledWith({ device: "d-phone", kind: "landed", on: false });
  });

  it("saves Send notifications, and greys that device's column while it's off", async () => {
    const set = shared({ devices: { "d-phone": { enabled: false, kinds, badge: true } } });
    const save = setup(set);
    render(<NotifyTable projectsOf={[{ backend: MAC, projects: [project("p1", "flux")], error: null }]} onProject={() => {}} />);
    expect(sw("Send notifications to iPhone")).not.toBeChecked();
    expect(sw("Send notifications to iPhone")).toBeEnabled();
    expect(sw("Stuck on iPhone")).toBeDisabled();
    expect(sw("flux on iPhone")).toBeDisabled();
    expect(sw("Stuck on Mac · Chrome")).toBeEnabled();
    await userEvent.click(sw("Send notifications to Mac · Chrome"));
    expect(save).toHaveBeenCalledWith({ device: "d-mac", enabled: false });
  });

  it("puts the stored value back and says why when a save fails", async () => {
    const save = setup();
    save.mockRejectedValue(new Error("No backend took it."));
    render(<NotifyTable projectsOf={[]} onProject={() => {}} />);
    await userEvent.click(sw("Stuck on iPhone"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No backend took it.");
    expect(sw("Stuck on iPhone")).toBeChecked();
  });

  it("reads a project's switch from notifyOff, and saves it on the project's own backend", async () => {
    const fx = installBackends([MAC, STUDIO]);
    const set = shared();
    hook = notify(
      [
        { backend: MAC, settings: response([chrome, phone], set) },
        { backend: STUDIO, settings: response([chrome], set) },
      ],
      set,
    ).value;
    const onProject = vi.fn();
    const own = vi.spyOn(api, "setProjectNotifyDevice");
    const answer = project("s1", "sindri", ["d-phone"]);
    fx.api(STUDIO).setProjectNotifyDevice.mockResolvedValue(answer);
    render(
      <NotifyTable
        projectsOf={[
          { backend: MAC, projects: [project("p1", "flux")], error: null },
          { backend: STUDIO, projects: [project("s1", "sindri", ["d-mac"])], error: null },
        ]}
        onProject={onProject}
      />,
    );
    expect(screen.getByRole("rowheader", { name: "Projects on mac" })).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Projects on studio" })).toBeInTheDocument();
    expect(sw("sindri on Mac · Chrome")).not.toBeChecked();
    expect(sw("sindri on iPhone")).toBeChecked();
    await userEvent.click(sw("sindri on iPhone"));
    expect(fx.api(STUDIO).setProjectNotifyDevice).toHaveBeenCalledWith("s1", "d-phone", false);
    expect(own).not.toHaveBeenCalled();
    await waitFor(() => expect(onProject).toHaveBeenCalledWith(STUDIO, answer));
  });

  it("shows an empty project list and a load error", () => {
    installBackends([MAC, STUDIO]);
    setup();
    render(
      <NotifyTable
        projectsOf={[
          { backend: MAC, projects: [], error: null },
          { backend: STUDIO, projects: [], error: "Can't reach studio." },
        ]}
        onProject={() => {}}
      />,
    );
    expect(screen.getByText("No projects yet.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Can't reach studio.");
  });

  describe("Badge", () => {
    const app = device("d-app", "iPhone app", { since: "2026-12-03T10:00:00.000Z", opens: "home" });
    const mac = device("d-desk", "Mac app", { kind: "app" });
    const setupApp = (set = shared()) => {
      const made = notify([{ backend: MAC, settings: response([chrome, mac, app], set) }], set);
      hook = made.value;
      return made.save;
    };

    it("is a row after the kinds and before the projects", () => {
      setupApp();
      render(<NotifyTable projectsOf={[{ backend: MAC, projects: [project("p1", "flux")], error: null }]} onProject={() => {}} />);
      const rows = screen.getAllByRole("rowheader").map((h) => h.textContent ?? "");
      const at = (text: string) => rows.findIndex((r) => r.startsWith(text));
      expect(at("Badge")).toBeGreaterThan(at("Project chat questions"));
      expect(at("Badge")).toBeLessThan(at("Projects"));
    });

    it("toggles the iPhone app's cell and saves { device, badge }", async () => {
      const save = setupApp();
      render(<NotifyTable projectsOf={[]} onProject={() => {}} />);
      expect(sw("Badge on iPhone app")).toBeChecked();
      await userEvent.click(sw("Badge on iPhone app"));
      expect(save).toHaveBeenCalledWith({ device: "d-app", badge: false });
    });

    it("greys the Mac app's and Chrome's cells with the reason", () => {
      setupApp();
      render(<NotifyTable projectsOf={[]} onProject={() => {}} />);
      for (const name of ["Mac · Chrome", "Mac app"]) {
        expect(sw(`Badge on ${name}`)).toBeDisabled();
        expect(sw(`Badge on ${name}`).closest("td")).toHaveAttribute("title", "Only the iPhone or iPad app shows a badge.");
      }
      expect(sw("Badge on iPhone app").closest("td")).not.toHaveAttribute("title");
    });

    it("greys the iPhone's cell while its Send notifications is off", () => {
      setupApp(shared({ devices: { "d-app": { enabled: false, kinds, badge: true } } }));
      render(<NotifyTable projectsOf={[]} onProject={() => {}} />);
      expect(sw("Badge on iPhone app")).toBeDisabled();
    });
  });
});
