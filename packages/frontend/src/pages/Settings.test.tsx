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
// Its own switches repeat the Mac's names; YourIphonePanel.test.tsx covers them. Here it only has a place.
vi.mock("../components/settings/YourIphonePanel", () => ({
  YourIphonePanel: () => <section aria-label="iphone stub"><h2>Your iPhone</h2></section>,
}));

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
  notify: true, notifyPhone: true,
  color: "blue",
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
  vi.spyOn(api, "devices").mockResolvedValue({
    addresses: [],
    certificate: null,
    certificateProblem: null,
    listenProblems: [],
    tailscaleCertificate: null,
    tailscaleCertificateProblem: null,
  });
  renderPage();
  await screen.findByRole("region", { name: "Projects" }).catch(() => null);
  await screen.findByText("Send notifications");
  await screen.findByRole("switch", { name: /flux/ });
}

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
  });

  it("comes before the notification panels once they show", async () => {
    await show();
    const group = screen.getByRole("group", { name: "Theme" });
    const panel = screen.getByText("Can notifications reach you?");
    expect(group.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

  it("names the theme in the subtitle", async () => {
    await show();
    expect(screen.getByText("How the hive looks, and notifications when a card needs you.")).toBeInTheDocument();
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

describe("Settings page", () => {
  it("says terminal-notifier is missing, with the fix", async () => {
    await show(make({}, { ...good, helper: null }));
    expect(
      screen.getByText(/terminal-notifier isn't installed, so nothing is sent/),
    ).toBeInTheDocument();
    expect(screen.getByText("brew install terminal-notifier").tagName).toBe(
      "CODE",
    );
  });

  it("says an old version is too old", async () => {
    await show(
      make(
        {},
        {
          ...good,
          helperTooOld: true,
          helper: { path: "/x", version: "2.0.0" },
        },
      ),
    );
    expect(
      screen.getByText(/terminal-notifier 2.0.0 is too old/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("brew upgrade terminal-notifier"),
    ).toBeInTheDocument();
  });

  it("says notifications reach you when nothing is wrong", async () => {
    await show();
    expect(screen.getByText(/Notifications reach you/)).toBeInTheDocument();
  });

  it("shows a failed test's message from the API, and a thrown error", async () => {
    await show();
    const spy = vi
      .spyOn(api, "testNotification")
      .mockResolvedValue({ ok: false, message: "no helper" });
    await userEvent.click(
      screen.getByRole("button", { name: "Send a test notification" }),
    );
    expect(await screen.findByText("no helper")).toBeInTheDocument();
    spy.mockRejectedValue(new Error("offline"));
    await userEvent.click(
      screen.getByRole("button", { name: "Send a test notification" }),
    );
    expect(await screen.findByText("offline")).toBeInTheDocument();
  });

  it("sends only the flipped kind, and shows the new state at once", async () => {
    await show();
    const patch = vi
      .spyOn(api, "patchSettings")
      .mockResolvedValue(
        make({
          kinds: {
            questions: false,
            stuck: true,
            "usage-limit": true,
            "your-turn": true,
            ready: true,
            "chat-questions": true,
          },
        }),
      );
    await userEvent.click(screen.getByRole("switch", { name: /Questions/ }));
    expect(patch).toHaveBeenCalledWith({ kinds: { questions: false } });
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: /^Questions/ }),
      ).not.toBeChecked(),
    );
  });

  it("sends a project's notify", async () => {
    await show();
    const spy = vi
      .spyOn(api, "setProjectNotify")
      .mockResolvedValue({ ...flux, notify: false, notifyPhone: false });
    await userEvent.click(screen.getByRole("switch", { name: /flux/ }));
    expect(spy).toHaveBeenCalledWith("p1", false);
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: /flux/ })).not.toBeChecked(),
    );
  });

  it("disables the other panels while notifications are off", async () => {
    await show(make({ enabled: false }));
    expect(
      screen.getByRole("switch", { name: "Send notifications" }),
    ).toBeEnabled();
    for (const name of [/Questions/, /flux/]) {
      expect(screen.getByRole("switch", { name })).toBeDisabled();
    }
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play Glass" })).toBeDisabled();
    for (const name of ["Title", "Subtitle", "Message"]) expect(screen.getByRole("textbox", { name })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reset to defaults" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "{card}" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("{what}");
    expect(screen.getByText("what it wants, as Home words it")).toBeInTheDocument();
    expect(screen.queryByText(/For you's words/)).toBeNull();
  });

  it("follows settings.updated and project.updated", async () => {
    await show();
    emit({ type: "settings.updated", settings: make({ sound: "none" }) });
    await waitFor(() => expect(radio("None")).toBeChecked());
    emit({ type: "project.updated", project: { ...flux, notify: false, notifyPhone: false } });
    expect(screen.getByRole("switch", { name: /flux/ })).not.toBeChecked();
    emit({ type: "project.deleted", projectId: "p1" });
    expect(screen.queryByRole("switch", { name: /flux/ })).toBeNull();
  });

  it("follows projects.reordered in the per-project switches without another load", async () => {
    const hive: ProjectSummary = { ...flux, id: "p2", name: "hive", path: "~/hive" };
    vi.spyOn(api, "settings").mockResolvedValue(make());
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux, hive] });
    renderPage();
    await screen.findByRole("switch", { name: /flux/ });
    const order = () =>
      screen.getAllByRole("switch", { name: /^(flux|hive)$/ }).map((el) => el.closest("label")?.textContent);
    expect(order()).toEqual(["flux", "hive"]);
    emit({ type: "projects.reordered", projectIds: ["p2", "p1"] });
    expect(order()).toEqual(["hive", "flux"]);
    expect(api.listProjects).toHaveBeenCalledTimes(1);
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
    const send = screen.getByRole("button", { name: "Send a test notification" });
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

  it("lists six kinds with Usage limit after Stuck, and a third example for it", async () => {
    await show();
    const stuck = screen.getByRole("switch", { name: /^Stuck/ });
    const limit = screen.getByRole("switch", { name: /^Usage limit/ });
    const turn = screen.getByRole("switch", { name: /^Your turn in a chat/ });
    expect(stuck.compareDocumentPosition(limit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(limit.compareDocumentPosition(turn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    expect(screen.getAllByText("flux")).toHaveLength(2 + 1); // two banners, plus the project's switch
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

  it("has no Stay quiet switch in How, and shows the Other devices panel", async () => {
    await show();
    expect(screen.queryByText("Only this Mac's page counts.")).toBeNull();
    expect(screen.getAllByRole("switch", { name: /Stay quiet/ })).toHaveLength(1);
    expect(await screen.findByRole("heading", { name: "Other devices" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Install the certificate" })).toBeInTheDocument();
  });
});

describe("Settings, Your iPhone", () => {
  afterEach(() => vi.restoreAllMocks());
  const order = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

  it("comes after What a notification says on the Mac", async () => {
    await show();
    const titles = order();
    expect(titles.indexOf("Your iPhone")).toBe(titles.indexOf("What a notification says") + 1);
  });

  it("has Stay quiet right after it, before Other devices, on the Mac", async () => {
    await show();
    const titles = order();
    expect(titles.indexOf("Stay quiet")).toBe(titles.indexOf("Your iPhone") + 1);
    expect(titles.indexOf("Other devices")).toBe(titles.indexOf("Stay quiet") + 1);
  });

  it("comes first after Theme and Animation on a device", async () => {
    vi.spyOn(api, "device").mockResolvedValue({ kind: "device" });
    vi.spyOn(api, "settings").mockResolvedValue(make());
    vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
    vi.spyOn(api, "devices").mockResolvedValue({
      addresses: [],
      certificate: null,
      certificateProblem: null,
      listenProblems: [],
      tailscaleCertificate: null,
      tailscaleCertificateProblem: null,
    });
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
    await screen.findByText("Send notifications");
    const titles = order();
    expect(titles.slice(0, 4)).toEqual(["Theme", "Animation", "Your iPhone", "Stay quiet"]);
    expect(titles[4]).toBe("Can notifications reach you?");
  });
});
