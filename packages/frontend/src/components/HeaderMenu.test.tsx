import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SettingsResponse } from "@hive/shared";
import { APP_VERSION } from "@hive/shared";
import { mockMedia } from "../test-setup";
import { AddProjectProvider } from "./addProjectContext";
import { AddProjectLink } from "./AddProjectLink";
import { HeaderMenu } from "./HeaderMenu";
import { PHONE_QUERY } from "./phone";
import { NotifySettingsProvider } from "./notifySettings";
import { api } from "../api/client";

vi.mock("../api/events", () => ({
  useHiveEvents: () => {},
  useStreamOpen: () => {},
}));

const settings = (enabled: boolean, helper: boolean): SettingsResponse => ({
  notifications: {
    enabled,
    kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
    sound: "default",
    texts: { title: "{project}", subtitle: "{card}", message: "{what}" },
    quietInFront: true,
  },
  status: {
    macos: true,
    helper: helper ? { path: "/x", version: "3.0.0" } : null,
    helperTooOld: false,
    lastFailure: null,
    lastSentAt: null,
  },
  sounds: ["Glass"],
  phone: {
    notifications: {
      enabled: true,
      kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
      quietInFront: true,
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
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/projects", "/roles", "/settings"]);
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
  it("opens a sheet with Board, Projects shown, the usage rows, Projects, Role prompts, Settings and the version, in that order", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    show("/board");
    const button = screen.getByRole("button", { name: "More" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(button);
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const order = [...sheet.querySelectorAll("a, button")]
      .map((el) => el.getAttribute("href") ?? el.getAttribute("aria-label") ?? el.textContent)
      .filter((x) => x !== "Close");
    expect(order).toEqual(["/board", "Projects: All projects", "/usage", "/projects", "/roles", "/settings"]);
    expect(screen.getByRole("link", { name: "Board" })).toHaveAttribute("data-current");
    expect(sheet.textContent).toContain(APP_VERSION);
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

