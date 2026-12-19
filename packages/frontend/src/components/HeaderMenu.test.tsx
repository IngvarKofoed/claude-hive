import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinEntry, HiveEvent, SettingsResponse } from "@hive/shared";
import { APP_VERSION } from "@hive/shared";
import { mockMedia } from "../test-setup";
import { AddProjectProvider } from "./addProjectContext";
import { AddProjectLink } from "./AddProjectLink";
import { HeaderMenu } from "./HeaderMenu";
import { PHONE_QUERY } from "./phone";
import { NotifySettingsProvider } from "./notifySettings";
import { api } from "../api/client";

// BACKEND is read once at load, so a test that needs another backend sets it here before it renders.
const backendState = vi.hoisted(() => ({
  backend: { kind: "own" } as { kind: "own" } | { kind: "other"; name: string; origin: string },
  reach: { reach: "ok", version: null } as { reach: "checking" | "ok" | "unreachable"; version: string | null },
}));
vi.mock("../api/backend", async () => ({
  ...(await vi.importActual<typeof import("../api/backend")>("../api/backend")),
  get BACKEND() {
    return backendState.backend;
  },
  switchBackend: vi.fn(),
}));
vi.mock("./backendReach", () => ({ useBackendReach: () => backendState.reach }));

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
  };
});

const settings = (enabled: boolean, helper: boolean): SettingsResponse => ({
  notifications: {
    enabled,
    kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
    sound: "default",
    texts: { title: "{project}", subtitle: "{card}", message: "{what}" },
  },
  status: {
    macos: true,
    helper: helper ? { path: "/x", version: "3.0.0" } : null,
    helperTooOld: false,
    lastFailure: null,
    lastSentAt: null,
  },
  sounds: ["Glass"],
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

/** The header's part: it holds the phone sheet's open state, and can open it as the usage meter's red note does. */
let openFromHeader: () => void = () => {};
function Menu() {
  const [open, setOpen] = useState(false);
  openFromHeader = () => setOpen(true);
  return <HeaderMenu open={open} onOpenChange={setOpen} />;
}

const show = (path = "/") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Menu />
      <button>outside</button>
    </MemoryRouter>,
  );

describe("HeaderMenu", () => {
  it("opens to its links and reports it through aria-expanded", async () => {
    show();
    const button = screen.getByRole("button", { name: "More" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link")).toBeNull();
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/projects", "/roles", "/stats", "/settings", "/bin"]);
    expect(links[0]!.textContent).toContain("Projects");
    expect(links[0]!.textContent).toContain("Colors, rulebooks, trust and removing a project");
    const link = screen.getByRole("link", { name: /Role prompts/ });
    expect(link).toHaveAttribute("href", "/roles");
    expect(link.textContent).toContain("What each lane's sessions are told");
    expect(screen.getByRole("link", { name: /Settings/ }).textContent).toContain("Theme and notifications");
  });

  it("closes on Escape, with focus back on the button", async () => {
    show();
    const button = screen.getByRole("button", { name: "More" });
    await userEvent.click(button);
    screen.getAllByRole("link")[0]!.focus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("link")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("closes on a click outside, and on choosing the link", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("button", { name: "outside" }));
    expect(screen.queryByRole("link")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getAllByRole("link")[0]!);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("looks current on /projects", () => {
    show("/projects");
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("data-current", "true");
  });

  it("looks current on /roles and /roles/*, and not elsewhere", () => {
    const { unmount } = show("/roles/developer");
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("data-current", "true");
    unmount();
    show("/");
    expect(screen.getByRole("button", { name: "More" })).not.toHaveAttribute("data-current");
  });

  it("lists Stats with its note between Role prompts and Settings, and looks current on /stats", async () => {
    show("/stats");
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("data-current", "true");
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const link = screen.getByRole("link", { name: /Stats/ });
    expect(link).toHaveAttribute("href", "/stats");
    expect(link).toHaveAttribute("data-current", "true");
    expect(link.textContent).toContain("What every role costs, and what the check roles catch");
    const hrefs = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(hrefs.indexOf("/stats")).toBe(hrefs.indexOf("/roles") + 1);
    expect(hrefs.indexOf("/settings")).toBe(hrefs.indexOf("/stats") + 1);
  });

  it("looks current on /settings", () => {
    show("/settings");
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("data-current", "true");
  });

  describe("warning mark", () => {
    const showWith = async (response: SettingsResponse) => {
      vi.spyOn(api, "settings").mockResolvedValue(response);
      render(
        <MemoryRouter>
          <NotifySettingsProvider>
            <Menu />
          </NotifySettingsProvider>
        </MemoryRouter>,
      );
      await new Promise((r) => setTimeout(r, 0));
    };

    it("shows when notifications are on and something blocks them", async () => {
      await showWith(settings(true, false));
      const button = await screen.findByRole("button", { name: "More: notifications can't reach you" });
      expect(button).toHaveAttribute("data-warning", "true");
      await userEvent.click(button);
      expect(screen.getByRole("link", { name: /Settings/ })).toHaveAttribute("data-warning", "true");
    });

    it("is absent when notifications are off", async () => {
      await showWith(settings(false, false));
      expect(screen.getByRole("button", { name: "More" })).not.toHaveAttribute("data-warning");
    });

    it("is absent when on with no problem", async () => {
      await showWith(settings(true, true));
      expect(screen.getByRole("button", { name: "More" })).not.toHaveAttribute("data-warning");
    });
  });
});

// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Header: on the phone, ☰ opens a sheet with what
// the header has no room for.
describe("HeaderMenu on the phone", () => {
  it("opens a sheet with Board, Projects shown, the usage rows, Projects, Role prompts, Stats, Settings, Bin and the version, in that order", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    show("/board");
    const button = screen.getByRole("button", { name: "More" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(button);
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const order = [...sheet.querySelectorAll("a, button")]
      .map((el) => el.getAttribute("href") ?? el.getAttribute("aria-label") ?? el.textContent)
      .filter((x) => x !== "Close");
    expect(order).toEqual(["/board", "Projects: All projects", "/usage", "/projects", "/roles", "/stats", "/settings", "/bin"]);
    expect(screen.getByRole("link", { name: "Board" })).toHaveAttribute("data-current");
    expect(sheet.textContent).toContain(APP_VERSION);
  });

  it("lists Stats between Role prompts and Settings, marked current on /stats", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    show("/stats");
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("data-current", "true");
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const hrefs = [...sheet.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs.indexOf("/stats")).toBe(hrefs.indexOf("/roles") + 1);
    expect(hrefs.indexOf("/settings")).toBe(hrefs.indexOf("/stats") + 1);
    const link = within(sheet).getByRole("link", { name: /Stats/ });
    expect(link).toHaveAttribute("data-current");
    expect(link.textContent).toContain("What every role costs, and what the check roles catch");
  });

  it("opens the Projects filter in place, inside the sheet", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    show();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const filter = screen.getByRole("button", { name: "Projects: All projects" });
    expect(filter.textContent).toContain("Projects shown");
    await userEvent.click(filter);
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(sheet).toContainElement(screen.getByRole("button", { name: /Add project…/ }));
    // Esc closes the list first, then the sheet.
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: /Add project…/ })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Menu" })).toBeInTheDocument();
  });

  // Check round 1: on the phone the Add project dialog lives only in this sheet, so a page's "Add project…" link (on an
  // empty Home, the Board, Projects, New idea) opened nothing while the sheet was closed.
  it("opens with the Add project dialog in place when a page's Add project… link is pressed, and closes with it", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    render(
      <MemoryRouter>
        <AddProjectProvider>
          <Menu />
          <AddProjectLink />
        </AddProjectProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).getByRole("form", { name: "Add project" })).toBeInTheDocument();
    expect(within(sheet).getByLabelText(/Project path/)).toBeInTheDocument();
    // Cancel closes the dialog, and the sheet it opened.
    await userEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    // Pressed again, it opens again.
    await userEvent.click(screen.getByRole("button", { name: "Add project…" }));
    expect(within(screen.getByRole("dialog", { name: "Menu" })).getByRole("form", { name: "Add project" })).toBeInTheDocument();
  });

  it("holds the usage meter's rows, under data-layout", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    show();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(sheet.querySelector('[data-layout="rows"]')).toBeTruthy();
    expect(sheet.querySelector('[data-layout="stacked"]')).toBeNull();
  });

  it("opens from the header's state, as the usage meter's red note opens it, with ☰ showing it open", () => {
    mockMedia({ [PHONE_QUERY]: true });
    show();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => openFromHeader());
    expect(screen.getByRole("dialog", { name: "Menu" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "true");
  });

  it("closes the sheet when a link is followed", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    show();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the warning mark on ☰ when notifications can't reach you", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "settings").mockResolvedValue(settings(true, false));
    render(
      <MemoryRouter>
        <NotifySettingsProvider>
          <Menu />
        </NotifySettingsProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("button", { name: "More: notifications can't reach you" })).toHaveAttribute("data-warning");
  });
});


// docs/specs/2026-12-14-bin-for-deleted-cards.md: Bin is the last item, with a count while the bin holds cards.
describe("HeaderMenu's Bin item", () => {
  const entry = (id: string): BinEntry => ({
    card: { id, projectId: "p1", title: id, lane: "build", branch: null },
    binnedAt: "2026-12-14T14:58:00Z",
    goesAt: "2026-12-14T15:58:00Z",
    stopped: [],
    ideas: [],
  });
  const emit = (event: HiveEvent) => act(async () => listeners.forEach((l) => l(event)));

  it("is the last item of the menu, with its note and the count from GET /api/bin", async () => {
    vi.spyOn(api, "bin").mockResolvedValue([entry("a"), entry("b")]);
    show();
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const links = screen.getAllByRole("link");
    const bin = links[links.length - 1]!;
    expect(bin).toHaveAttribute("href", "/bin");
    expect(bin.textContent).toContain("Bin");
    expect(bin.textContent).toContain("2");
    expect(bin.textContent).toContain("Cards deleted in the last hour");
  });

  it("follows bin.updated, and shows no count at 0", async () => {
    vi.spyOn(api, "bin").mockResolvedValue([entry("a")]);
    show();
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("link", { name: /Bin/ }).textContent).toContain("1");
    await emit({ type: "bin.updated", count: 3 });
    expect(screen.getByRole("link", { name: /Bin/ }).textContent).toContain("3");
    await emit({ type: "bin.updated", count: 0 });
    expect(screen.getByRole("link", { name: /Bin/ }).textContent).not.toMatch(/\d/);
  });

  it("is the last item of the phone's sheet too, and looks current on /bin", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "bin").mockResolvedValue([entry("a")]);
    show("/bin");
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const links = [...sheet.querySelectorAll("a")];
    const bin = links[links.length - 1]!;
    expect(bin).toHaveAttribute("href", "/bin");
    expect(bin).toHaveAttribute("data-current");
    expect(bin.textContent).toContain("Cards deleted in the last hour");
    expect(bin.textContent).toContain("1");
  });
});

describe("HeaderMenu's sheet while the page points at another backend", () => {
  afterEach(() => {
    backendState.backend = { kind: "own" };
  });

  it("shows the machine's name beside the version", async () => {
    backendState.backend = { kind: "other", name: "studio.tail4a2b.ts.net", origin: "https://studio.tail4a2b.ts.net:4327" };
    mockMedia({ [PHONE_QUERY]: true });
    show("/board");
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(within(sheet).getByText("studio")).toHaveAttribute("title", "studio.tail4a2b.ts.net");
    expect(sheet.textContent).toMatch(new RegExp(`studio\\s*${APP_VERSION.replace(/[.]/g, "\\.")}`));
  });

  it("shows only the version for the page's own backend", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    show("/board");
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByText("studio")).toBeNull();
  });
});
