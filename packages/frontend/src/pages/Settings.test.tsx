import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NOTIFY_TEXTS } from "@hive/shared";
import type { HiveEvent, ProjectSummary } from "@hive/shared";
import type { Push } from "../components/push";
import type { SharedNotify } from "../components/notifySettings";

vi.mock("../components/Header", () => ({ Header: () => null }));

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const l = (event: HiveEvent) => ref.current(event);
        listeners.add(l);
        return () => void listeners.delete(l);
      }, []);
    },
    useStreamOpen: () => {},
    subscribe: (listener: (event: HiveEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onStreamOpen: () => () => {},
  };
});

// The shared settings, this device's push state and Chrome's idle permission are the page-push chunk's hooks: the page
// is tested against their contract.
let hook: SharedNotify;
let pushValue: Push;
vi.mock("../components/notifySettings", () => ({ useSharedNotifySettings: () => hook }));
vi.mock("../components/push", () => ({
  usePush: () => pushValue,
  thisDevice: () => null,
  forgetThisDevice: async () => {},
}));
vi.mock("../components/idle", () => ({
  useIdle: () => ({ supported: true, permission: "granted", allow: async () => {} }),
}));

import { api } from "../api/client";
import { MAC } from "../components/backendFixtures";
import { ANIMATION_KEY } from "../components/animation";
import { DeviceProvider } from "../components/device";
import { device, notify, response, shared } from "../components/settings/notifyFixtures";
import { THEME_KEY, ThemeProvider } from "../components/theme";
import { Settings } from "./Settings";

const flux: ProjectSummary = {
  id: "p1",
  name: "flux",
  path: "~/flux",
  trustWarning: false,
  notifyOff: [],
  icon: null,
  color: "blue",
};
const noDevices = {
  os: "macos" as const,
  addresses: [],
  certificate: null,
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
};
const kinds = { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true, landed: true };
let save: ReturnType<typeof notify>["save"];

/** The hook's value: Mac · Chrome and iPhone on the page's own backend, both on, unless `set` says otherwise. */
function useHook(set = shared()) {
  const made = notify(
    [{ backend: MAC, settings: response([device("d-mac", "Mac · Chrome", { since: "2026-12-02T10:00:00.000Z" }), device("d-phone", "iPhone")], set) }],
    set,
  );
  hook = made.value;
  save = made.save;
}

function emit(event: HiveEvent) {
  act(() => {
    for (const l of listeners) l(event);
  });
}

function renderPage() {
  render(
    <ThemeProvider>
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

async function show(set = shared()) {
  useHook(set);
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
  vi.spyOn(api, "devices").mockResolvedValue(noDevices);
  renderPage();
  await screen.findByRole("switch", { name: "flux on Mac · Chrome" });
  await screen.findByRole("heading", { level: 3, name: "Open the hive on your phone" });
}

/** A panel by its level-3 title. */
const panel = (title: string) =>
  screen.getByRole("heading", { level: 3, name: new RegExp(`^${title}`) }).closest("section")!;

/**
 * A matchMedia that answers each query by its media string: the dark scheme, which the test switches, and Reduce
 * motion, which it switches separately. Each change fires only its own query's listeners.
 */
function fakeSystem(dark: boolean, reduced = false) {
  const DARK = "(prefers-color-scheme: dark)";
  const MOTION = "(prefers-reduced-motion: reduce)";
  type Listener = (event: MediaQueryListEvent) => void;
  const make = (media: string, matches: boolean) => {
    const changes = new Set<Listener>();
    return {
      changes,
      query: {
        matches,
        media,
        addEventListener: (_type: string, l: Listener) => changes.add(l),
        removeEventListener: (_type: string, l: Listener) => changes.delete(l),
      },
    };
  };
  const queries = { [DARK]: make(DARK, dark), [MOTION]: make(MOTION, reduced) };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (media: string) => (queries[media as keyof typeof queries] ?? make(media, false)).query,
  });
  const fire = (key: string, next: boolean) => {
    const q = queries[key as keyof typeof queries];
    q.query.matches = next;
    act(() => q.changes.forEach((l) => l({ matches: next, media: key } as MediaQueryListEvent)));
  };
  return {
    set: (next: boolean) => fire(DARK, next),
    setReducedMotion: (next: boolean) => fire(MOTION, next),
  };
}

beforeEach(() => {
  pushValue = { state: "on", browser: "chrome", error: null, turningOn: false, turnOn: async () => {}, recheck: async () => {}, deviceId: null };
  listeners.clear();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe("Theme panel", () => {
  it("shows before the notification settings have loaded, ahead of their panels", async () => {
    hook = { shared: null, perBackend: [], save: async () => {} };
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    renderPage();
    const group = screen.getByRole("group", { name: "Theme" });
    const loading = screen.getByText("Loading the settings…");
    expect(group.compareDocumentPosition(loading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Light", "Dark", "Match system"]);
    // The loading line sits under the Notifications heading.
    const notifications = screen.getByRole("region", { name: "Notifications" });
    expect(within(notifications).getByText("Loading the settings…")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Animation" })).toBeInTheDocument();
  });

  it("comes before the notification panels once they show", async () => {
    await show();
    const group = screen.getByRole("group", { name: "Theme" });
    expect(group.compareDocumentPosition(panel("This device")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("presses Dark, Light, Dark: the pressed button, <html data-theme> and the stored choice follow each click", async () => {
    await show();
    const group = screen.getByRole("group", { name: "Theme" });
    const pressed = () =>
      within(group)
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-pressed") === "true")
        .map((b) => b.textContent);
    expect(pressed()).toEqual(["Match system"]);
    for (const [label, value] of [
      ["Dark", "dark"],
      ["Light", "light"],
      ["Dark", "dark"],
    ] as const) {
      await userEvent.click(within(group).getByRole("button", { name: label }));
      expect(pressed()).toEqual([label]);
      expect(document.documentElement.dataset.theme).toBe(value);
      expect(localStorage.getItem(THEME_KEY)).toBe(value);
    }
  });

  it("notes that Light and Dark are kept in this browser", async () => {
    await show();
    await userEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(screen.getByText("Kept in this browser, like the board's layout.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(screen.getByText("Kept in this browser, like the board's layout.")).toBeInTheDocument();
  });

  it("says what macOS is now under Match system, live", async () => {
    const system = fakeSystem(true);
    await show();
    await userEvent.click(screen.getByRole("button", { name: "Match system" }));
    expect(
      screen.getByText("Follows macOS, and switches when macOS does. macOS is dark now."),
    ).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe("dark");
    system.set(false);
    expect(
      screen.getByText("Follows macOS, and switches when macOS does. macOS is light now."),
    ).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("names the three groups in the subtitle", async () => {
    await show();
    expect(
      screen.getByText(
        "Which hives this page shows, how the hive looks, notifications when a card needs you, and opening the hive on other devices.",
      ),
    ).toBeInTheDocument();
  });
});

describe("Animation panel", () => {
  const LABELS = ["Off", "When nothing waits for you", "Always"];
  const OFF_NOTE = "No animation on Home. Kept in this browser, like the theme.";
  const EMPTY = "A Game of Life on a honeycomb plays behind Home while nothing waits for you, and fades out when something does.";
  const ALWAYS = "A Game of Life on a honeycomb plays behind Home all the time, behind what waits for you too.";
  const PLAIN = " Click bare background to add cells. Kept in this browser, like the theme.";
  const REDUCED = " macOS Reduce motion is on, so Home shows it as a still picture.";

  const group = () => screen.getByRole("group", { name: "Animation" });
  const button = (name: string) => within(group()).getByRole("button", { name });
  const pressed = () =>
    within(group())
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true")
      .map((b) => b.textContent);

  it("shows while the notification settings load, under Theme, as three buttons in order", () => {
    hook = { shared: null, perBackend: [], save: async () => {} };
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    renderPage();
    const theme = screen.getByRole("group", { name: "Theme" });
    const loading = screen.getByText("Loading the settings…");
    expect(theme.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group().compareDocumentPosition(loading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(group()).getAllByRole("button").map((b) => b.textContent)).toEqual(LABELS);
    expect(screen.queryByRole("switch", { name: /Animate Home/ })).not.toBeInTheDocument();
  });

  it("opens on When nothing waits for you with no key and with the old switch's on, and on Off when stored off", async () => {
    await show();
    expect(pressed()).toEqual(["When nothing waits for you"]);
    cleanup();
    localStorage.setItem(ANIMATION_KEY, "on");
    await show();
    expect(pressed()).toEqual(["When nothing waits for you"]);
    cleanup();
    localStorage.setItem(ANIMATION_KEY, "off");
    await show();
    expect(pressed()).toEqual(["Off"]);
  });

  it("moves the pressed button and stores each choice without calling the API", async () => {
    await show();
    const patch = vi.spyOn(api, "setProjectNotifyDevice");
    for (const [label, stored] of [
      ["Always", "always"],
      ["Off", "off"],
      ["When nothing waits for you", "empty"],
    ] as const) {
      await userEvent.click(button(label));
      expect(pressed()).toEqual([label]);
      expect(button(label)).toHaveAttribute("aria-pressed", "true");
      expect(localStorage.getItem(ANIMATION_KEY)).toBe(stored);
    }
    expect(patch).not.toHaveBeenCalled();
  });

  it("says what each choice does, and where it's kept", async () => {
    fakeSystem(false, false);
    await show();
    expect(screen.getByText(EMPTY + PLAIN)).toBeInTheDocument();
    await userEvent.click(button("Always"));
    expect(screen.getByText(ALWAYS + PLAIN)).toBeInTheDocument();
    await userEvent.click(button("Off"));
    expect(screen.getByText(OFF_NOTE)).toBeInTheDocument();
  });

  it("says Reduce motion makes it a still picture, live, for When nothing waits for you and Always, not for Off", async () => {
    const system = fakeSystem(true, true);
    await show();
    // A dark system alone doesn't read as Reduce motion.
    expect(screen.getByText(EMPTY + REDUCED)).toBeInTheDocument();
    system.setReducedMotion(false);
    expect(screen.getByText(EMPTY + PLAIN)).toBeInTheDocument();
    system.setReducedMotion(true);
    expect(screen.getByText(EMPTY + REDUCED)).toBeInTheDocument();
    await userEvent.click(button("Always"));
    expect(screen.getByText(ALWAYS + REDUCED)).toBeInTheDocument();
    await userEvent.click(button("Off"));
    expect(screen.getByText(OFF_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(/Reduce motion/)).not.toBeInTheDocument();
  });

  it("keeps the plain note on a dark system without Reduce motion", async () => {
    fakeSystem(true, false);
    await show();
    expect(screen.getByText(EMPTY + PLAIN)).toBeInTheDocument();
  });

  it("follows another tab's pick", async () => {
    localStorage.setItem(ANIMATION_KEY, "off");
    await show();
    expect(pressed()).toEqual(["Off"]);
    for (const [stored, label] of [
      ["always", "Always"],
      ["empty", "When nothing waits for you"],
    ] as const) {
      localStorage.setItem(ANIMATION_KEY, stored);
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: ANIMATION_KEY }));
      });
      expect(pressed()).toEqual([label]);
    }
  });
});

const field = (name: string) => screen.getByRole("textbox", { name });

describe("Settings, Notifications", () => {
  it("is one part: This device, Your devices, the table, Stay quiet and the texts, and no Mac, iPhone or Sound", async () => {
    await show();
    const group = screen.getByRole("region", { name: "Notifications" });
    expect(within(group).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "This device",
      "Your devices",
      "What to notify about",
      "Stay quiet",
      "What a notification says",
    ]);
    expect(screen.queryByRole("radiogroup", { name: "Sound" })).toBeNull();
    expect(screen.queryByText(/Your iPhone|Your Mac/)).toBeNull();
    expect(within(panel("Your devices")).getAllByRole("listitem", { name: /Mac · Chrome|iPhone/ })).toHaveLength(2);
  });

  it("keeps the texts editable while any device is on, and greys texts and Stay quiet once every device is off", async () => {
    await show(shared({ devices: { "d-mac": { enabled: false, kinds, badge: true }, "d-phone": { enabled: true, kinds, badge: true } } }));
    for (const name of ["Title", "Subtitle", "Message"]) expect(field(name)).toBeEnabled();
    expect(screen.getByRole("switch", { name: "Stay quiet while the hive is in front of you" })).toBeEnabled();
    cleanup();
    await show(shared({ devices: { "d-mac": { enabled: false, kinds, badge: true }, "d-phone": { enabled: false, kinds, badge: true } } }));
    for (const name of ["Title", "Subtitle", "Message"]) expect(field(name)).toBeDisabled();
    expect(screen.getByRole("button", { name: "{card}" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Stay quiet while the hive is in front of you" })).toBeDisabled();
    // The Send notifications switches never grey.
    expect(screen.getByRole("switch", { name: "Send notifications to iPhone" })).toBeEnabled();
  });

  it("saves a device's switch through save, and a project's on its backend, keeping the answer", async () => {
    await show();
    await userEvent.click(screen.getByRole("switch", { name: "Stuck on iPhone" }));
    expect(save).toHaveBeenCalledWith({ device: "d-phone", kind: "stuck", on: false });
    vi.spyOn(api, "setProjectNotifyDevice").mockResolvedValue({ ...flux, notifyOff: ["d-phone"] });
    await userEvent.click(screen.getByRole("switch", { name: "flux on iPhone" }));
    expect(api.setProjectNotifyDevice).toHaveBeenCalledWith("p1", "d-phone", false);
    await waitFor(() => expect(screen.getByRole("switch", { name: "flux on iPhone" })).not.toBeChecked());
    expect(screen.getByRole("switch", { name: "flux on Mac · Chrome" })).toBeChecked();
  });

  it("follows project.updated, project.deleted and projects.reordered without another load", async () => {
    const hive: ProjectSummary = { ...flux, id: "p2", name: "hive", path: "~/hive" };
    useHook();
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux, hive] });
    vi.spyOn(api, "devices").mockResolvedValue(noDevices);
    renderPage();
    await screen.findByRole("switch", { name: "flux on iPhone" });
    const order = () =>
      screen.getAllByRole("switch", { name: /^(flux|hive) on iPhone$/ }).map((el) => el.closest("label")?.textContent);
    expect(order()).toEqual(["flux on iPhone", "hive on iPhone"]);
    emit({ type: "projects.reordered", projectIds: ["p2", "p1"] });
    expect(order()).toEqual(["hive on iPhone", "flux on iPhone"]);
    expect(api.listProjects).toHaveBeenCalledTimes(1);
    emit({ type: "project.updated", project: { ...flux, notifyOff: ["d-phone"] } });
    expect(screen.getByRole("switch", { name: "flux on iPhone" })).not.toBeChecked();
    emit({ type: "project.deleted", projectId: "p1" });
    expect(screen.queryByRole("switch", { name: /^flux on/ })).toBeNull();
  });

  it("keeps Save off until a field changes, then saves all three texts through save({ texts }), also on Enter", async () => {
    await show();
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "T");
    expect(screen.getByText("Not saved yet. The examples show what you typed.")).toBeInTheDocument();
    await userEvent.click(button);
    expect(save).toHaveBeenCalledWith({ texts: { title: "T", subtitle: "{card}", message: "{what}" } });
  });

  it("shows why saving the texts failed", async () => {
    await show();
    save.mockRejectedValue(new Error("No backend took it."));
    await userEvent.type(field("Message"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No backend took it.");
  });

  it("describes the Usage limit kind, with a third example for it", async () => {
    await show();
    expect(
      screen.getByText("The plan's usage limit stops your cards: once each time it's hit, with when it resets"),
    ).toBeInTheDocument();
    expect(screen.getByText("5-hour limit hit · resets 15:50")).toBeInTheDocument();
  });

  it("shows the default texts, and says one set is for every device", async () => {
    await show();
    expect(field("Title")).toHaveValue("{project}");
    expect(field("Subtitle")).toHaveValue("{card}");
    expect(field("Message")).toHaveValue("{what}");
    expect(
      screen.getByText("One set of texts for every notification, on every device. The placeholders are filled in when it's sent."),
    ).toBeInTheDocument();
    expect(within(panel("What a notification says")).getByRole("heading", { level: 3 })).toHaveTextContent(/^What a notification says$/);
  });

  it("hints at an unknown placeholder, and the examples show it as typed", async () => {
    await show();
    await userEvent.type(field("Message"), " {{nope}");
    expect(screen.getByText("{nope} isn't a placeholder, so it shows as typed.")).toBeInTheDocument();
    expect(screen.getAllByText("Round the font size up or down? {nope}")).toHaveLength(1);
  });

  it("leaves out an empty subtitle, and reads an empty title as Claude Hive", async () => {
    await show();
    expect(screen.getAllByText("Adjustable printer font size")).toHaveLength(2);
    await userEvent.clear(field("Subtitle"));
    expect(screen.queryByText("Adjustable printer font size")).toBeNull();
    await userEvent.clear(field("Title"));
    expect(screen.getAllByText("Claude Hive")).toHaveLength(4);
  });

  it("inserts a placeholder at the caret of the last field, Message before any", async () => {
    await show();
    await userEvent.click(screen.getByRole("button", { name: "{lane}" }));
    expect(field("Message")).toHaveValue("{what}{lane}");
    await userEvent.clear(field("Subtitle"));
    await userEvent.type(field("Subtitle"), "ab");
    (field("Subtitle") as HTMLInputElement).setSelectionRange(1, 1);
    await userEvent.click(screen.getByRole("button", { name: "{kind}" }));
    expect(field("Subtitle")).toHaveValue("a{kind}b");
    expect(field("Message")).toHaveValue("{what}{lane}");
  });

  it("resets to the defaults without saving, then saves them", async () => {
    await show(shared({ texts: { title: "A", subtitle: "B", message: "C" } }));
    const reset = screen.getByRole("button", { name: "Reset to defaults" });
    expect(reset).toBeEnabled();
    await userEvent.click(reset);
    expect(save).not.toHaveBeenCalled();
    expect(field("Title")).toHaveValue("{project}");
    expect(reset).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ texts: DEFAULT_NOTIFY_TEXTS });
  });

  it("replaces untouched fields when the shared texts change and keeps an edited one", async () => {
    await show();
    await userEvent.type(field("Message"), "!");
    useHook(shared({ texts: { title: "New", subtitle: "Sub", message: "Other" } }));
    // Any change that re-renders the part reads the hook's new value; a project event is the simplest.
    emit({ type: "project.updated", project: flux });
    await waitFor(() => expect(field("Title")).toHaveValue("New"));
    expect(field("Subtitle")).toHaveValue("Sub");
    expect(field("Message")).toHaveValue("{what}!");
  });
});

describe("Settings, This device and the localhost page", () => {
  it("points the Mac's localhost page at the Tailscale address", async () => {
    pushValue = { ...pushValue, state: "mac", browser: "other" };
    useHook();
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    vi.spyOn(api, "devices").mockResolvedValue({ ...noDevices, addresses: [{ url: "https://mac.tail4a2b.ts.net:4327" } as never] });
    renderPage();
    const link = await within(await screen.findByRole("region", { name: "Notifications" })).findByRole("link", {
      name: "https://mac.tail4a2b.ts.net:4327",
    });
    expect(link).toHaveAttribute("href", "https://mac.tail4a2b.ts.net:4327");
  });
});

describe("Settings, Other devices", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is the group with id other-devices, and holds Install the certificate", async () => {
    await show();
    const group = screen.getByRole("region", { name: "Other devices" });
    expect(group).toHaveAttribute("id", "other-devices");
    expect(within(group).getByRole("link", { name: "Install the certificate" })).toBeInTheDocument();
  });
});

const H2 = ["Hives", "Look", "Notifications", "Other devices"];
const H3 = [
  "This page's hive",
  "Theme",
  "Animation",
  "This device",
  "Your devices",
  "What to notify about",
  "Stay quiet",
  "What a notification says",
  "Open the hive on your phone",
  "Trust the certificate once",
  "Add the hive to your home screen",
];
const headings = (level: number) => screen.getAllByRole("heading", { level }).map((h) => h.textContent);

describe("Settings, groups", () => {
  afterEach(() => vi.restoreAllMocks());

  it("comes in four groups, in order, on the Mac, Hives first", async () => {
    await show();
    expect(headings(2)).toEqual(H2);
    expect(headings(3)).toEqual(H3);
    for (const [group, first] of [
      ["Hives", "This page's hive"],
      ["Look", "Theme"],
      ["Notifications", "This device"],
      ["Other devices", "Open the hive on your phone"],
    ] as const) {
      expect(within(screen.getByRole("region", { name: group })).getAllByRole("heading", { level: 3 })[0]).toHaveTextContent(first);
    }
  });

  it("comes in the same order on a device, with Theme first", async () => {
    useHook();
    vi.spyOn(api, "device").mockResolvedValue({ kind: "device" });
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    vi.spyOn(api, "devices").mockResolvedValue(noDevices);
    render(
      <ThemeProvider>
        <DeviceProvider>
          <MemoryRouter>
            <Settings />
          </MemoryRouter>
        </DeviceProvider>
      </ThemeProvider>,
    );
    await screen.findByRole("switch", { name: "flux on Mac · Chrome" });
    await screen.findByRole("heading", { level: 3, name: "Open the hive on your phone" });
    expect(headings(2)).toEqual(H2);
    expect(headings(3)).toEqual(H3);
  });

  it("says hive, never backend, in the Hives group with its #hives anchor, and anywhere on the page", async () => {
    // docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md, Words.
    await show();
    const group = screen.getByRole("region", { name: "Hives" });
    expect(group).toHaveAttribute("id", "hives");
    expect(group).toHaveTextContent("This page's hive, and its name.");
    expect(document.body.textContent).not.toMatch(/backend/i);
    for (const el of document.body.querySelectorAll("[aria-label], [title], [placeholder]")) {
      for (const attr of ["aria-label", "title", "placeholder"]) expect(el.getAttribute(attr) ?? "").not.toMatch(/backend/i);
    }
  });

  it("shows every control once", async () => {
    await show();
    const switches = screen.getAllByRole("switch");
    // Per device a master, six kinds, a badge and one project, for two devices, and Stay quiet.
    expect(switches).toHaveLength(2 * (1 + 7 + 1 + 1) + 1);
    const names = switches.map((el) => el.closest("label")?.textContent);
    expect(new Set(names).size).toBe(names.length);
    for (const name of ["Light", "Dark", "Match system", "Off", "When nothing waits for you", "Always", "Save", "Reset to defaults"]) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    }
    for (const name of ["Title", "Subtitle", "Message", "Minutes before a computer counts as away"]) {
      expect(screen.getAllByRole("textbox", { name })).toHaveLength(1);
    }
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Check again" })).toHaveLength(1);
  });
});
