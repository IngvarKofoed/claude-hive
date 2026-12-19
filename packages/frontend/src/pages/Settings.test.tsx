import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NOTIFY_TEXTS } from "@hive/shared";
import type {
  HiveEvent,
  NotifyStatus,
  ProjectSummary,
  SettingsResponse,
} from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

// BACKEND is read once at load, so a test that needs another backend sets it here before it renders.
const backendState = vi.hoisted(() => ({ backend: { kind: "own" } as { kind: "own" } | { kind: "other"; name: string; origin: string } }));
vi.mock("../api/backend", async () => {
  const actual = await vi.importActual<typeof import("../api/backend")>("../api/backend");
  return {
    ...actual,
    get BACKEND() {
      return backendState.backend;
    },
    switchBackend: vi.fn(),
  };
});

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    // Both the provider and the page listen, so each registers once and keeps its latest handler.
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
  };
});

import { api } from "../api/client";
import { NotifySettingsProvider } from "../components/notifySettings";
import { ANIMATION_KEY } from "../components/animation";
import { DeviceProvider } from "../components/device";
import { THEME_KEY, ThemeProvider } from "../components/theme";
import { Settings } from "./Settings";

const good: NotifyStatus = {
  macos: true,
  helper: { path: "/x", version: "3.0.0" },
  helperTooOld: false,
  lastFailure: null,
  lastSentAt: null,
};
const make = (
  over: Partial<SettingsResponse["notifications"]> = {},
  status: NotifyStatus = good,
): SettingsResponse => ({
  notifications: {
    enabled: true,
    kinds: {
      questions: true,
      stuck: true,
      "usage-limit": true,
      "your-turn": true,
      ready: true,
      "chat-questions": true,
    },
    sound: "default",
    texts: { ...DEFAULT_NOTIFY_TEXTS },
    ...over,
  },
  status,
  sounds: ["Basso", "Glass"],
  quiet: { on: true, idleMinutes: 3 },
  phone: {
    notifications: {
      enabled: true,
      kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
    },
    status: { since: null, endpointHash: null, lastSentAt: null, lastFailure: null, ended: null },
    publicKey: "k",
  },
});
const flux: ProjectSummary = {
  id: "p1",
  name: "flux",
  path: "~/flux",
  trustWarning: false,
  notify: true, notifyPhone: true, icon: null,
  color: "blue",
};
const noDevices = {
  addresses: [],
  certificate: null,
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
};

function emit(event: HiveEvent) {
  act(() => {
    for (const l of listeners) l(event);
  });
}

function renderPage() {
  render(
    <ThemeProvider>
      <MemoryRouter>
        <NotifySettingsProvider>
          <Settings />
        </NotifySettingsProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

async function show(response = make()) {
  vi.spyOn(api, "settings").mockResolvedValue(response);
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
  vi.spyOn(api, "devices").mockResolvedValue(noDevices);
  renderPage();
  await screen.findByRole("switch", { name: "flux on your Mac" });
  await screen.findByRole("heading", { level: 3, name: "Open the hive on your phone" });
}

/** A panel by its level-3 title, matched from the start, since a chip may follow it. */
const panel = (title: string) =>
  screen.getByRole("heading", { level: 3, name: new RegExp(`^${title}`) }).closest("section")!;
/** A paragraph by its whole text, marks included, which sit in spans of their own. */
const line = (text: string) => screen.queryByText((_, el) => el?.tagName === "P" && el.textContent === text);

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
    vi.spyOn(api, "settings").mockReturnValue(new Promise(() => {}));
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
    expect(group.compareDocumentPosition(panel("Your Mac")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
        "Which hive this page talks to, how the hive looks, notifications when a card needs you, and opening the hive on other devices.",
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
    vi.spyOn(api, "settings").mockReturnValue(new Promise(() => {}));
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
    const patch = vi.spyOn(api, "patchSettings");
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

describe("Settings, Your Mac", () => {
  it("says terminal-notifier is missing, with the fix, in the warning tone", async () => {
    await show(make({}, { ...good, helper: null }));
    const mac = panel("Your Mac");
    expect(within(mac).getByText(/terminal-notifier isn't installed, so nothing is sent/)).toBeInTheDocument();
    expect(within(mac).getByText("brew install terminal-notifier").tagName).toBe("CODE");
    expect(mac).toHaveAttribute("data-tone", "warning");
    expect(within(mac).queryByText(/Notifications reach your Mac/)).toBeNull();
  });

  it("says macOS blocks it, with where to allow it, in the warning tone", async () => {
    const at = new Date(Date.now() - 5 * 60_000).toISOString();
    await show(make({}, { ...good, lastFailure: { at, message: "exit 3", blocked: true } }));
    const mac = panel("Your Mac");
    expect(within(mac).getByText(/macOS doesn't allow terminal-notifier's notifications\./)).toBeInTheDocument();
    expect(
      within(mac).getByText("System Settings › Notifications › terminal-notifier › Allow notifications"),
    ).toBeInTheDocument();
    expect(mac).toHaveAttribute("data-tone", "warning");
  });

  it("says an old version is too old", async () => {
    await show(make({}, { ...good, helperTooOld: true, helper: { path: "/x", version: "2.0.0" } }));
    expect(screen.getByText(/terminal-notifier 2.0.0 is too old/)).toBeInTheDocument();
    expect(screen.getByText("brew upgrade terminal-notifier")).toBeInTheDocument();
  });

  it("says notifications reach your Mac when nothing is wrong", async () => {
    await show();
    const mac = panel("Your Mac");
    expect(line("✓ Notifications reach your Mac.")).toBeInTheDocument();
    expect(within(mac).getByText("✓").className).toMatch(/okMark/);
    expect(mac).toHaveAttribute("data-tone", "default");
    expect(screen.queryByText(/Send notifications is off for your Mac/)).toBeNull();
  });

  it("says Send notifications is off in place of the ✓ line, and keeps its problems", async () => {
    await show(make({ enabled: false }));
    expect(line("○ Send notifications is off for your Mac.")).toBeInTheDocument();
    expect(screen.queryByText(/Notifications reach your Mac/)).toBeNull();
    cleanup();
    await show(make({ enabled: false }, { ...good, helper: null }));
    expect(line("○ Send notifications is off for your Mac.")).toBeInTheDocument();
    expect(screen.getByText(/terminal-notifier isn't installed/)).toBeInTheDocument();
    expect(panel("Your Mac")).toHaveAttribute("data-tone", "warning");
  });

  it("shows a failed test's message from the API, and a thrown error", async () => {
    await show();
    const send = within(panel("Your Mac")).getByRole("button", { name: "Send a test notification" });
    const spy = vi.spyOn(api, "testNotification").mockResolvedValue({ ok: false, message: "no helper" });
    await userEvent.click(send);
    expect(await screen.findByText("no helper")).toBeInTheDocument();
    spy.mockRejectedValue(new Error("offline"));
    await userEvent.click(send);
    expect(await screen.findByText("offline")).toBeInTheDocument();
  });
});

describe("Settings page", () => {
  it("keeps the texts editable while the iPhone is on, and greys the Mac's sound", async () => {
    await show(make({ enabled: false }));
    for (const name of ["Title", "Subtitle", "Message"]) expect(field(name)).toBeEnabled();
    expect(screen.getByRole("button", { name: "Reset to defaults" })).toBeDisabled(); // the texts are the defaults
    expect(screen.getByRole("button", { name: "{card}" })).toBeEnabled();
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play Glass" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Stay quiet while the hive is in front of you" })).toBeEnabled();
  });

  it("greys the texts and Stay quiet once both devices are off", async () => {
    const both = make({ enabled: false });
    both.phone.notifications.enabled = false;
    await show(both);
    for (const name of ["Title", "Subtitle", "Message"]) expect(field(name)).toBeDisabled();
    expect(screen.getByRole("button", { name: "{card}" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Stay quiet while the hive is in front of you" })).toBeDisabled();
    expect(field("Message")).toHaveValue("{what}");
    expect(screen.getByText("what it wants, as Home words it")).toBeInTheDocument();
    expect(screen.queryByText(/For you's words/)).toBeNull();
    // The masters never grey.
    expect(screen.getByRole("switch", { name: "Send notifications to your Mac" })).toBeEnabled();
    expect(screen.getByRole("switch", { name: "Send notifications to your iPhone" })).toBeEnabled();
  });

  it("keeps the texts editable while only the Mac is on", async () => {
    const phoneOff = make();
    phoneOff.phone.notifications.enabled = false;
    await show(phoneOff);
    for (const name of ["Title", "Subtitle", "Message"]) expect(field(name)).toBeEnabled();
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeEnabled();
  });

  it("follows settings.updated and project.updated", async () => {
    await show();
    emit({ type: "settings.updated", settings: make({ sound: "none" }) });
    await waitFor(() => expect(radio("None")).toBeChecked());
    emit({ type: "project.updated", project: { ...flux, notify: false, notifyPhone: true } });
    expect(screen.getByRole("switch", { name: "flux on your Mac" })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "flux on your iPhone" })).toBeChecked();
    emit({ type: "project.deleted", projectId: "p1" });
    expect(screen.queryByRole("switch", { name: /^flux on your/ })).toBeNull();
  });

  it("follows projects.reordered in the table's project rows without another load", async () => {
    const hive: ProjectSummary = { ...flux, id: "p2", name: "hive", path: "~/hive" };
    vi.spyOn(api, "settings").mockResolvedValue(make());
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux, hive] });
    vi.spyOn(api, "devices").mockResolvedValue(noDevices);
    renderPage();
    await screen.findByRole("switch", { name: "flux on your Mac" });
    const order = () =>
      screen.getAllByRole("switch", { name: /^(flux|hive) on your Mac$/ }).map((el) => el.closest("label")?.textContent);
    expect(order()).toEqual(["flux on your Mac", "hive on your Mac"]);
    emit({ type: "projects.reordered", projectIds: ["p2", "p1"] });
    expect(order()).toEqual(["hive on your Mac", "flux on your Mac"]);
    expect(api.listProjects).toHaveBeenCalledTimes(1);
  });

  it("saves a project's switch through the table and keeps the answer", async () => {
    await show();
    vi.spyOn(api, "setProjectNotifyPhone").mockResolvedValue({ ...flux, notifyPhone: false });
    await userEvent.click(screen.getByRole("switch", { name: "flux on your iPhone" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "flux on your iPhone" })).not.toBeChecked());
    expect(screen.getByRole("switch", { name: "flux on your Mac" })).toBeChecked();
  });

  it("checks the picked sound and shows the default texts", async () => {
    await show();
    expect(radio("macOS default")).toBeChecked();
    expect(field("Title")).toHaveValue("{project}");
    expect(field("Subtitle")).toHaveValue("{card}");
    expect(field("Message")).toHaveValue("{what}");
    cleanup();
    await show(make({ sound: "none" }));
    expect(radio("None")).toBeChecked();
  });

  it("plays a sound with its ▶ without picking it", async () => {
    await show();
    const play = vi.spyOn(api, "playSound").mockResolvedValue({ ok: true });
    const patch = vi.spyOn(api, "patchSettings");
    await userEvent.click(screen.getByRole("button", { name: "Play Glass" }));
    expect(play).toHaveBeenCalledWith("Glass");
    expect(patch).not.toHaveBeenCalled();
    expect(radio("macOS default")).toBeChecked();
    expect(screen.queryByRole("button", { name: "Play None" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Play macOS default/ })).toBeNull();
  });

  it("marks the tile while it plays, and shows a failed play", async () => {
    await show();
    let finish!: (r: { ok: false; message: string }) => void;
    vi.spyOn(api, "playSound").mockReturnValue(new Promise((r) => (finish = r)));
    await userEvent.click(screen.getByRole("button", { name: "Play Glass" }));
    expect(radio("Glass").closest("[data-playing]")).not.toBeNull();
    await act(async () => finish({ ok: false, message: "afplay failed" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("afplay failed");
    expect(radio("Glass").closest("[data-playing]")).toBeNull();
    vi.spyOn(api, "playSound").mockRejectedValue(new Error("offline"));
    await userEvent.click(screen.getByRole("button", { name: "Play Basso" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  });

  it("saves a picked sound at once, and puts the old tile back when the save fails", async () => {
    await show();
    const patch = vi.spyOn(api, "patchSettings").mockResolvedValue(make({ sound: "Glass" }));
    await userEvent.click(radio("Glass"));
    expect(patch).toHaveBeenCalledWith({ sound: "Glass" });
    expect(radio("Glass")).toBeChecked();
    await waitFor(() => expect(radio("Glass")).toBeChecked());
    patch.mockRejectedValue(new Error("nope"));
    await userEvent.click(radio("Basso"));
    expect(await screen.findByRole("alert")).toHaveTextContent("nope");
    expect(radio("Glass")).toBeChecked();
  });

  it("keeps Save off until a field changes, then saves all three texts, also on Enter", async () => {
    await show();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
    const patch = vi.spyOn(api, "patchSettings").mockResolvedValue(
      make({ texts: { title: "T", subtitle: "{card}", message: "{what}" } }),
    );
    await userEvent.clear(field("Title"));
    await userEvent.type(field("Title"), "T");
    expect(screen.getByText("Not saved yet. The examples show what you typed.")).toBeInTheDocument();
    await userEvent.click(save);
    expect(patch).toHaveBeenCalledWith({ texts: { title: "T", subtitle: "{card}", message: "{what}" } });
    await waitFor(() => expect(screen.queryByText(/Not saved yet/)).toBeNull());
    patch.mockClear();
    await userEvent.type(field("Message"), "!{Enter}");
    expect(patch).toHaveBeenCalledWith({ texts: { title: "T", subtitle: "{card}", message: "{what}!" } });
  });

  it("words the test line from the sound, and adds the unsaved line", async () => {
    await show(make({ sound: "Glass" }));
    vi.spyOn(api, "testNotification").mockResolvedValue({ ok: true });
    const send = within(panel("Your Mac")).getByRole("button", { name: "Send a test notification" });
    await userEvent.click(send);
    const line = await screen.findByRole("status");
    expect(line).toHaveTextContent(
      "Test notification sent, with the Glass sound. It reads as the card example under What a notification says.",
    );
    expect(line).not.toHaveTextContent("saved texts");
    await userEvent.type(field("Message"), "x");
    await userEvent.click(send);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("It used the saved texts, not what you typed."));
    emit({ type: "settings.updated", settings: make({ sound: "none" }) });
    await userEvent.click(send);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("with no sound."));
    emit({ type: "settings.updated", settings: make({ sound: "default" }) });
    await userEvent.click(send);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("with the macOS default sound."));
  });

  it("describes the Usage limit kind, with a third example for it", async () => {
    await show();
    expect(
      screen.getByText("The plan's usage limit stops your cards: once each time it's hit, with when it resets"),
    ).toBeInTheDocument();
    expect(screen.getByText("5-hour limit hit · resets 15:50")).toBeInTheDocument();
  });

  it("hints at an unknown placeholder, and the examples show it as typed", async () => {
    await show();
    await userEvent.type(field("Message"), " {{nope}");
    expect(screen.getByText("{nope} isn't a placeholder, so it shows as typed.")).toBeInTheDocument();
    expect(screen.getAllByText("Round the font size up or down? {nope}")).toHaveLength(1);
  });

  it("leaves out an empty subtitle, and reads an empty title as Claude Hive", async () => {
    await show();
    expect(screen.getAllByText("Adjustable printer font size")).toHaveLength(1);
    await userEvent.clear(field("Subtitle"));
    expect(screen.queryByText("Adjustable printer font size")).toBeNull();
    expect(screen.queryByText("Chat: Printer settings cleanup")).toBeNull();
    expect(screen.queryByText("Search Done cards by commit")).toBeNull();
    await userEvent.clear(field("Title"));
    expect(screen.getAllByText("Claude Hive")).toHaveLength(3);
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
    expect(field("Subtitle")).toHaveFocus();
    expect((field("Subtitle") as HTMLInputElement).selectionStart).toBe(7);
    expect(field("Message")).toHaveValue("{what}{lane}");
  });

  it("resets to the defaults without saving, then saves them", async () => {
    await show(make({ texts: { title: "A", subtitle: "B", message: "C" } }));
    const reset = screen.getByRole("button", { name: "Reset to defaults" });
    expect(reset).toBeEnabled();
    const patch = vi.spyOn(api, "patchSettings").mockResolvedValue(make());
    await userEvent.click(reset);
    expect(patch).not.toHaveBeenCalled();
    expect(field("Title")).toHaveValue("{project}");
    expect(reset).toBeDisabled();
    expect(screen.getAllByText("flux")).toHaveLength(2 + 1); // two banners, plus the project's row in the table
    expect(screen.getAllByText("Adjustable printer font size")).toHaveLength(1);
    expect(screen.getAllByText("Round the font size up or down?")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(patch).toHaveBeenCalledWith({ texts: DEFAULT_NOTIFY_TEXTS });
  });

  it("replaces untouched fields on settings.updated and keeps an edited one", async () => {
    await show();
    await userEvent.type(field("Message"), "!");
    emit({ type: "settings.updated", settings: make({ texts: { title: "New", subtitle: "Sub", message: "Other" } }) });
    await waitFor(() => expect(field("Title")).toHaveValue("New"));
    expect(field("Subtitle")).toHaveValue("Sub");
    expect(field("Message")).toHaveValue("{what}!");
  });
});

const radio = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });
const field = (name: string) => screen.getByRole("textbox", { name });

describe("Settings, Other devices", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is the group with id other-devices, and holds Install the certificate", async () => {
    await show();
    const group = screen.getByRole("region", { name: "Other devices" });
    expect(group).toHaveAttribute("id", "other-devices");
    expect(within(group).getByRole("link", { name: "Install the certificate" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Other devices" })).toHaveAttribute("href", "#other-devices");
  });
});

const H2 = ["Backend", "Look", "Notifications", "Other devices"];
const H3 = [
  "This page's backend",
  "Theme",
  "Animation",
  "Your Mac",
  "Your iPhone",
  "What to notify about",
  "Stay quiet Mac and iPhone",
  "What a notification says Mac and iPhone",
  "Sound Mac",
  "Open the hive on your phone",
  "Trust the certificate once",
  "Add the hive to your home screen",
];
const headings = (level: number) => screen.getAllByRole("heading", { level }).map((h) => h.textContent);

describe("Settings, groups", () => {
  afterEach(() => vi.restoreAllMocks());

  it("comes in four groups, in order, on the Mac, Backend first", async () => {
    await show();
    expect(headings(2)).toEqual(H2);
    expect(headings(3)).toEqual(H3);
    for (const [group, first] of [
      ["Backend", "This page's backend"],
      ["Look", "Theme"],
      ["Notifications", "Your Mac"],
      ["Other devices", "Open the hive on your phone"],
    ] as const) {
      expect(within(screen.getByRole("region", { name: group })).getAllByRole("heading", { level: 3 })[0]).toHaveTextContent(first);
    }
  });

  it("comes in the same order on a device, with Theme first", async () => {
    vi.spyOn(api, "device").mockResolvedValue({ kind: "device" });
    vi.spyOn(api, "settings").mockResolvedValue(make());
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    vi.spyOn(api, "devices").mockResolvedValue(noDevices);
    render(
      <ThemeProvider>
        <DeviceProvider>
          <MemoryRouter>
            <NotifySettingsProvider>
              <Settings />
            </NotifySettingsProvider>
          </MemoryRouter>
        </DeviceProvider>
      </ThemeProvider>,
    );
    await screen.findByRole("switch", { name: "flux on your Mac" });
    await screen.findByRole("heading", { level: 3, name: "Open the hive on your phone" });
    expect(headings(2)).toEqual(H2);
    expect(headings(3)).toEqual(H3);
  });

  it("says Saved in the backend at <name> in Notifications and Other devices while another backend is set", async () => {
    backendState.backend = { kind: "other", name: "studio.tail1.ts.net", origin: "https://studio.tail1.ts.net:4327" };
    try {
      await show();
      const note = "Saved in the backend at studio.tail1.ts.net.";
      expect(within(screen.getByRole("region", { name: "Notifications" })).getByText(new RegExp(note.replace(/\./g, "\\.")))).toBeInTheDocument();
      expect(within(screen.getByRole("region", { name: "Other devices" })).getByText(new RegExp(note.replace(/\./g, "\\.")))).toBeInTheDocument();
      expect(screen.queryByText(/Saved in the hive\./)).not.toBeInTheDocument();
    } finally {
      backendState.backend = { kind: "own" };
    }
  });

  it("keeps Saved in the hive for the page's own backend", async () => {
    await show();
    expect(screen.getByText(/Saved in the hive\./)).toBeInTheDocument();
  });

  it("marks what both devices share, and the Mac's sound", async () => {
    await show();
    for (const title of ["Stay quiet", "What a notification says"]) {
      expect(within(panel(title)).getByRole("heading", { level: 3 })).toHaveTextContent(`${title} Mac and iPhone`);
    }
    expect(within(panel("Sound")).getByRole("heading", { level: 3 })).toHaveTextContent(/^Sound Mac$/);
    expect(within(panel("Sound")).getByText("Played with every notification on your Mac. Your iPhone plays its own.")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Sound" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "One set of texts for every notification, on your Mac and your iPhone. The placeholders are filled in when it's sent.",
      ),
    ).toBeInTheDocument();
  });

  it("shows every control once, and the test buttons once per device", async () => {
    await show();
    const switches = screen.getAllByRole("switch");
    // Two masters, six kinds and one project on each device, and Stay quiet.
    expect(switches).toHaveLength(2 + 6 * 2 + 2 * 1 + 1);
    const names = switches.map((el) => el.closest("label")?.textContent);
    expect(new Set(names).size).toBe(names.length);
    for (const name of ["Light", "Dark", "Match system", "Off", "When nothing waits for you", "Always", "Save", "Reset to defaults"]) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    }
    for (const name of ["None", "macOS default", "Basso", "Glass"]) {
      expect(screen.getAllByRole("radio", { name: new RegExp(`^${name}`) })).toHaveLength(1);
    }
    for (const name of ["Play Basso", "Play Glass"]) expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    for (const name of ["Title", "Subtitle", "Message", "Minutes before the Mac counts as away"]) {
      expect(screen.getAllByRole("textbox", { name })).toHaveLength(1);
    }
    for (const name of ["Send a test notification", "Check again"]) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(2);
      expect(within(panel("Your Mac")).getAllByRole("button", { name })).toHaveLength(1);
      expect(within(panel("Your iPhone")).getAllByRole("button", { name })).toHaveLength(1);
    }
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });
});
