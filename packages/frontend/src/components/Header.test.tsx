// The hive's icon beside the name in the header (docs/specs/2026-11-30-hive-icon-in-the-header-as-favicon-and-i.md,
// Header): icon and name are one link to the Board, still named "Claude Hive".
import type { ReactElement } from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent, UsageInfo } from "@hive/shared";

vi.mock("../api/events", () => ({
  useHiveEvents: (_handler: (event: HiveEvent) => void) => {},
  useStreamOpen: () => {},
  subscribe: () => () => {},
  onStreamOpen: () => () => {},
}));

import { api } from "../api/client";
import { APP_VERSION } from "@hive/shared";
import { mockMedia } from "../test-setup";
import { ForYouProvider } from "./forYou";
import { Header } from "./Header";
import { PHONE_QUERY } from "./phone";
import { UsageProvider } from "./usage";

afterEach(() => vi.restoreAllMocks());

function renderAt(path: string) {
  vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ForYouProvider>
        <Header />
        <Routes>
          <Route path="/" element={<p>The Board</p>} />
          <Route path="/settings" element={<p>Settings page</p>} />
        </Routes>
      </ForYouProvider>
    </MemoryRouter>,
  );
}

describe("the header's icon", () => {
  it("sits in the one link to the Board, before the name, and leaves the link's name as it was (Verify 1)", async () => {
    renderAt("/settings");
    const link = await screen.findByRole("link", { name: "Claude Hive" });
    expect(link.getAttribute("href")).toBe("/");
    const svg = link.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute("aria-hidden")).toBe("true");
    expect(link.firstElementChild).toBe(svg);
    expect(link.textContent).toBe("Claude Hive");
  });

  it("opens the Board from the icon (Verify 1)", async () => {
    const user = userEvent.setup();
    renderAt("/settings");
    const link = await screen.findByRole("link", { name: "Claude Hive" });
    expect(screen.getByText("Settings page")).toBeTruthy();
    await user.click(link.querySelector("svg")!);
    expect(await screen.findByText("The Board")).toBeTruthy();
  });

  it("opens the Board from the name (Verify 1)", async () => {
    const user = userEvent.setup();
    renderAt("/settings");
    await screen.findByRole("link", { name: "Claude Hive" });
    await user.click(screen.getByText("Claude Hive"));
    expect(await screen.findByText("The Board")).toBeTruthy();
  });
});

// Home's header over its comb (docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md, Verify 3): only a header given
// `clear` carries data-clear, so every other page's header is as it was. The CSS is pinned in styles/combBackdrop.test.ts.
describe("the header's clear prop", () => {
  function renderHeader(header: ReactElement) {
    vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
    return render(
      <MemoryRouter initialEntries={["/board"]}>
        <ForYouProvider>{header}</ForYouProvider>
      </MemoryRouter>,
    );
  }

  it("leaves data-clear off without the prop, as on the Board and every other page", async () => {
    const { container } = renderHeader(<Header />);
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(container.querySelector("header")!.hasAttribute("data-clear")).toBe(false);
  });

  it("renders data-clear true and false for clear true and false", async () => {
    const { container, rerender } = renderHeader(<Header clear />);
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(container.querySelector("header")!.getAttribute("data-clear")).toBe("true");
    rerender(
      <MemoryRouter initialEntries={["/board"]}>
        <ForYouProvider>
          <Header clear={false} />
        </ForYouProvider>
      </MemoryRouter>,
    );
    expect(container.querySelector("header")!.getAttribute("data-clear")).toBe("false");
  });
});

// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Header, as docs/specs/2026-12-06-usage-on-the-phone.md
// changed it: the usage meter takes the name's place on the phone.
describe("the header on the phone", () => {
  const usage: UsageInfo = {
    status: "ok",
    windows: [
      { kind: "session", label: "Current session", percent: 42, resetsAt: "2099-01-01T04:41:00Z", severity: "normal" },
      { kind: "weekly_all", label: "Current week (all models)", percent: 18, resetsAt: "2099-01-03T02:00:00Z", severity: "normal" },
    ],
    tips: null,
    readAt: null,
    error: null,
    nextReadAt: null,
    limit: null,
    account: null,
    others: [],
  };

  function renderPhone(info: UsageInfo, path = "/") {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "usage").mockResolvedValue(info);
    vi.spyOn(api, "forYou").mockResolvedValue({
      items: [{ id: "i1", card: { id: "a", projectId: "p" } } as never, { id: "i2", card: { id: "b", projectId: "p" } } as never],
    });
    return render(
      <MemoryRouter initialEntries={[path]}>
        <UsageProvider>
          <ForYouProvider>
            <Header />
            <Routes>
              <Route path="/" element={<p>Home page</p>} />
              <Route path="/usage" element={<p>Usage page</p>} />
            </Routes>
          </ForYouProvider>
        </UsageProvider>
      </MemoryRouter>,
    );
  }

  it("holds the mark, the usage meter, Home with its count, New idea and ☰, in that order, and nothing else (Verify 1)", async () => {
    const { container } = renderPhone(usage);
    const meter = await screen.findByRole("link", { name: "Usage: session 42% used, week 18% used" });
    expect(await screen.findByRole("link", { name: "Home, 2 waiting" })).toBeInTheDocument();
    const name = screen.getByRole("link", { name: "Claude Hive" });
    expect(name.querySelector("svg")).not.toBeNull();
    expect(name.textContent).toBe("");
    expect(screen.queryByText("Claude Hive")).toBeNull();
    expect(meter.getAttribute("data-layout")).toBe("stacked");
    const header = container.querySelector("header")!;
    const order = [...header.querySelectorAll("a, button")].map((el) => el.getAttribute("aria-label") ?? el.textContent);
    expect(order).toEqual(["Claude Hive", "Usage: session 42% used, week 18% used", "Home, 2 waiting", "New idea", "More"]);
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Projects:/ })).toBeNull();
    expect(screen.queryByText(APP_VERSION)).toBeNull();
  });

  it("opens the Usage page from the meter (Verify 1)", async () => {
    const user = userEvent.setup();
    renderPhone(usage);
    await user.click(await screen.findByRole("link", { name: "Usage: session 42% used, week 18% used" }));
    expect(await screen.findByText("Usage page")).toBeInTheDocument();
  });

  it("while the limit holds, makes the meter's spot a button that opens ☰'s sheet, with the full line and Retry all (Verify 3)", async () => {
    const user = userEvent.setup();
    const limit = { name: "weekly Sonnet limit", resetsAt: "2099-01-07T22:00:00Z", waiting: 12 };
    renderPhone({ ...usage, limit });
    const note = await screen.findByRole("button", { name: /^Weekly Sonnet limit hit · 12 cards wait · resets / });
    expect(note).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.queryByRole("link", { name: /^Weekly Sonnet limit hit/ })).toBeNull();
    expect(note.textContent).toMatch(/^Weekly Sonnet limit hitresets \w{3} \d{2}:\d{2}$/);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(note);
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    const full = within(sheet).getByRole("link", { name: note.getAttribute("aria-label")! });
    expect(full).toHaveAttribute("href", "/usage");
    expect(within(sheet).getByRole("button", { name: "Retry all" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps everything above 40rem: the name in words, Board, Projects, the version, the line meter and New idea in words (Verify 4)", async () => {
    vi.spyOn(api, "usage").mockResolvedValue(usage);
    vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <UsageProvider>
          <ForYouProvider>
            <Header />
          </ForYouProvider>
        </UsageProvider>
      </MemoryRouter>,
    );
    const meter = await screen.findByRole("link", { name: "Usage: session 42% used, week 18% used" });
    expect(meter.getAttribute("data-layout")).toBe("line");
    expect(screen.getByRole("link", { name: "Claude Hive" }).textContent).toBe("Claude Hive");
    expect(screen.getByRole("link", { name: "Board" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Projects:/ })).toBeInTheDocument();
    expect(screen.getByText(APP_VERSION)).toBeInTheDocument();
    const newIdea = screen.getByRole("button", { name: "New idea" });
    expect(newIdea.textContent).toBe("New idea");
    expect(newIdea).not.toHaveAttribute("data-icon");
  });
});


// docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md, The status bar. jsdom has no layout: the probe's
// height (the status bar's inset) and the header's bottom edge are stubbed, and a window scroll tells the strip.
describe("the strip behind the status bar", () => {
  let inset = 47;
  let headerBottom = 60;

  function stubLayout() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const height = this.hasAttribute("data-status-bar-probe") ? inset : this.tagName === "HEADER" ? headerBottom : 0;
      const bottom = this.tagName === "HEADER" ? headerBottom : height;
      return { x: 0, y: bottom - height, top: bottom - height, left: 0, right: 0, bottom, width: 0, height, toJSON: () => ({}) };
    });
  }

  function renderHeader(clear?: boolean) {
    vi.spyOn(api, "forYou").mockResolvedValue({ items: [] });
    return render(
      <MemoryRouter initialEntries={["/"]}>
        <ForYouProvider>
          <Header clear={clear} />
        </ForYouProvider>
      </MemoryRouter>,
    );
  }

  const strip = () => document.querySelector("[data-status-bar-strip]");
  function scrollTo(bottom: number) {
    headerBottom = bottom;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
  }

  it("isn't drawn while the header covers the status bar, is drawn once it has scrolled off, and is gone back at the top (Verify 1)", async () => {
    inset = 47;
    headerBottom = 47 + 54;
    mockMedia({ [PHONE_QUERY]: true });
    stubLayout();
    renderHeader();
    await act(async () => {});
    expect(strip()).toBeNull();
    scrollTo(60);
    expect(strip()).toBeNull();
    scrollTo(46);
    expect(strip()).toBeInTheDocument();
    expect(strip()).toHaveAttribute("aria-hidden", "true");
    expect(strip()!.parentElement!.tagName).toBe("HEADER");
    scrollTo(-200);
    expect(strip()).toBeInTheDocument();
    scrollTo(47 + 54);
    // Not drawn, not drawn see-through.
    expect(strip()).toBeNull();
  });

  it("is drawn at once on a page that opens scrolled, and follows a resize that changes the inset", async () => {
    inset = 47;
    headerBottom = -100;
    mockMedia({ [PHONE_QUERY]: true });
    stubLayout();
    renderHeader();
    await act(async () => {});
    expect(strip()).toBeInTheDocument();
    inset = 0;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(strip()).toBeNull();
  });

  it("never shows while Home's header is clear", async () => {
    inset = 47;
    headerBottom = 101;
    mockMedia({ [PHONE_QUERY]: true });
    stubLayout();
    renderHeader(true);
    await act(async () => {});
    scrollTo(-200);
    expect(strip()).toBeNull();
    expect(document.querySelector("[data-status-bar-probe]")).toBeNull();
  });

  it("never shows where the inset is 0", async () => {
    inset = 0;
    headerBottom = 54;
    mockMedia({ [PHONE_QUERY]: true });
    stubLayout();
    renderHeader(false);
    await act(async () => {});
    scrollTo(-200);
    expect(strip()).toBeNull();
  });

  it("never shows above 40rem", async () => {
    inset = 47;
    headerBottom = 101;
    stubLayout();
    renderHeader();
    await act(async () => {});
    scrollTo(-200);
    expect(strip()).toBeNull();
    expect(document.querySelector("[data-status-bar-probe]")).toBeNull();
  });
});
