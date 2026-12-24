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
import { installBackends, LAPTOP, MAC, STUDIO } from "./backendFixtures";
import { ForYouProvider } from "./forYou";
import { Header } from "./Header";
import { PHONE_QUERY } from "./phone";
import { UsageProvider } from "./usage";

afterEach(() => vi.restoreAllMocks());

function renderAt(path: string) {
  vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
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
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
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
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], 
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
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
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

// docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md, The band's color: iOS draws the status bar in
// theme-color's color, which is the page's while Home's header is clear on the phone, and the header's otherwise. jsdom
// doesn't load tokens.css, so the test sets both tokens on <html>.
describe("the band's color", () => {
  const band = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content;

  function setTokens() {
    document.documentElement.style.setProperty("--color-surface", "#ffffff");
    document.documentElement.style.setProperty("--color-page", "#f6f6f3");
  }

  afterEach(() => {
    document.head.querySelectorAll('meta[name="theme-color"]').forEach((tag) => tag.remove());
    document.documentElement.style.removeProperty("--color-surface");
    document.documentElement.style.removeProperty("--color-page");
  });

  function renderHeader(clear?: boolean) {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const ui = (c?: boolean) => (
      <MemoryRouter initialEntries={["/"]}>
        <ForYouProvider>
          <Header clear={c} />
        </ForYouProvider>
      </MemoryRouter>
    );
    const result = render(ui(clear));
    return { ...result, rerenderWith: (c?: boolean) => result.rerender(ui(c)) };
  }

  it("follows the page's color while Home's header is clear on the phone, and the header's otherwise (Verify 2)", async () => {
    setTokens();
    mockMedia({ [PHONE_QUERY]: true });
    const { rerenderWith, unmount } = renderHeader(true);
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(band()).toBe("#f6f6f3");
    rerenderWith(false);
    expect(band()).toBe("#ffffff");
    rerenderWith(true);
    expect(band()).toBe("#f6f6f3");
    unmount();
    expect(band()).toBe("#ffffff");
  });

  it("follows the header's color on every other page on the phone", async () => {
    setTokens();
    mockMedia({ [PHONE_QUERY]: true });
    renderHeader();
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(band()).toBe("#ffffff");
  });

  it("stays on the header's color above 40rem, clear or not, as on the Mac today", async () => {
    setTokens();
    renderHeader(true);
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(band()).toBe("#ffffff");
  });
});

// docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md, The header's height: the header measures itself as
// --header-height on <html>, which the phone's comb offset and the root's scroll padding read. jsdom has no layout, so a
// fake ResizeObserver reports the height, as a browser does once on observe and again as it changes.
describe("the header's measured height", () => {
  let observed: { callback: ResizeObserverCallback; targets: Element[]; self: ResizeObserver }[] = [];
  let reported = 52;

  class FakeResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {
      observed.push({ callback, targets: [], self: this as unknown as ResizeObserver });
    }
    observe(target: Element) {
      observed.find((o) => o.callback === this.callback)!.targets.push(target);
      this.callback(
        [{ target, borderBoxSize: [{ blockSize: reported, inlineSize: 390 }] } as unknown as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      );
    }
    unobserve() {}
    disconnect() {}
  }

  const height = () => document.documentElement.style.getPropertyValue("--header-height");

  afterEach(() => {
    observed = [];
    reported = 52;
    document.documentElement.style.removeProperty("--header-height");
    vi.unstubAllGlobals();
  });

  function renderHeader(header: ReactElement = <Header />) {
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const ui = (h: ReactElement) => (
      <MemoryRouter initialEntries={["/"]}>
        <ForYouProvider>{h}</ForYouProvider>
      </MemoryRouter>
    );
    const result = render(ui(header));
    return { ...result, rerenderWith: (h: ReactElement) => result.rerender(ui(h)) };
  }

  it("writes the header's height on <html> above 40rem (Verify 2, 3)", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const { container } = renderHeader();
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(observed.flatMap((o) => o.targets)).toEqual([container.querySelector("header")]);
    expect(height()).toBe("52px");
  });

  it("writes it on the phone too (Verify 2, 3)", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    mockMedia({ [PHONE_QUERY]: true });
    renderHeader(<Header clear />);
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(height()).toBe("52px");
  });

  it("follows the height as it changes, as when the meter turns into the limit's two lines (Verify 2, 3)", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    mockMedia({ [PHONE_QUERY]: true });
    const { container } = renderHeader();
    await screen.findByRole("link", { name: "Claude Hive" });
    const { callback, self } = observed.at(-1)!;
    const target = container.querySelector("header")!;
    act(() =>
      callback([{ target, borderBoxSize: [{ blockSize: 76, inlineSize: 390 }] } as unknown as ResizeObserverEntry], self),
    );
    expect(height()).toBe("76px");
  });

  it("removes it when the header unmounts", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const { unmount } = renderHeader();
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(height()).toBe("52px");
    unmount();
    expect(height()).toBe("");
  });

  it("hands it from one page's header to the next with no frame missing it", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const { rerenderWith } = renderHeader(<Header key="settings" />);
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(height()).toBe("52px");
    reported = 60;
    rerenderWith(<Header key="board" />);
    expect(observed).toHaveLength(2);
    expect(height()).toBe("60px");
  });

  it("keeps the first measurement without ResizeObserver", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ height: 52 } as DOMRect);
    renderHeader();
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(height()).toBe("52px");
  });
});

// docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md, The line under the header.
describe("the header with several backends", () => {
  it("names no machine, and shows no line, for a page with only its own backend", async () => {
    renderAt("/settings");
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(screen.queryByText(/Can't reach/)).toBeNull();
    expect(screen.queryByText("mac")).toBeNull();
  });

  it("names no machine beside the version with several backends", async () => {
    installBackends([MAC, STUDIO]);
    renderAt("/settings");
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(screen.queryByText("studio")).toBeNull();
    expect(screen.queryByText("mac")).toBeNull();
  });

  it("shows two unreachable backends as one offline icon inside the bar, with no row under it", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    fx.setReach(STUDIO, "unreachable");
    fx.setReach(LAPTOP, "unreachable");
    const { container } = renderAt("/settings");
    const label = "Can't reach studio and laptop. Open Settings → Hives";
    const icon = await screen.findByRole("link", { name: label });
    expect(screen.getAllByRole("link", { name: /Can't reach/ })).toHaveLength(1);
    expect(screen.queryByText(/studio offline/)).toBeNull();
    const header = container.querySelector("header")!;
    const bar = header.firstElementChild!;
    expect(bar.contains(icon)).toBe(true);
    expect(header.querySelector("[role=alert]")).toBeNull();
    expect(header.children).toHaveLength(1);
    expect(icon).toHaveAttribute("href", "/settings#hives");
  });

  it("shows no offline icon while every backend is up", async () => {
    installBackends([MAC, STUDIO]);
    renderAt("/settings");
    await screen.findByRole("link", { name: "Claude Hive" });
    expect(screen.queryByRole("link", { name: /Can't reach/ })).toBeNull();
  });

  it("puts the offline icon after the stacked meter on the phone, with Home, + and ☰ still there", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "usage").mockResolvedValue({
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
    });
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    const { container } = render(
      <MemoryRouter initialEntries={["/settings"]}>
        <UsageProvider>
          <ForYouProvider>
            <Header />
          </ForYouProvider>
        </UsageProvider>
      </MemoryRouter>,
    );
    await screen.findByRole("link", { name: "Can't reach studio. Open Settings → Hives" });
    const header = container.querySelector("header")!;
    const order = [...header.querySelectorAll("a, button")].map((el) => el.getAttribute("aria-label") ?? el.textContent);
    expect(order).toEqual([
      "Claude Hive",
      "Usage on mac: session 42% used, week 18% used",
      "Can't reach studio. Open Settings → Hives",
      "Home",
      "New idea",
      "More",
    ]);
  });

  it("shows both versions when a backend runs another", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "ok", "v0.0.1");
    renderAt("/settings");
    expect(await screen.findByText(new RegExp(`^studio runs v0\\.0\\.1, and this page ${APP_VERSION.replace(/\./g, "\\.")}`))).toBeInTheDocument();
  });
});

// docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md, Header placement: the machine's load sits right
// after the usage meter in both layouts.
describe("the header's machine load", () => {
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

  function renderHeader(phone: boolean) {
    mockMedia({ [PHONE_QUERY]: phone });
    vi.spyOn(api, "usage").mockResolvedValue(usage);
    vi.spyOn(api, "forYou").mockResolvedValue({ chats: [], items: [] });
    vi.spyOn(api, "load").mockResolvedValue({
      cpuPercent: 42,
      memPercent: 71,
      memTotalBytes: 32 * 1024 ** 3,
      readAt: new Date().toISOString(),
      error: null,
    });
    return render(
      <MemoryRouter initialEntries={["/"]}>
        <UsageProvider>
          <ForYouProvider>
            <Header />
          </ForYouProvider>
        </UsageProvider>
      </MemoryRouter>,
    );
  }

  it("follows the usage meter and comes before New idea on the Mac", async () => {
    const { container } = renderHeader(false);
    const readout = await screen.findByRole("img", { name: /^CPU 42%, memory 71% on / });
    const meter = await screen.findByRole("link", { name: "Usage: session 42% used, week 18% used" });
    expect(meter.nextElementSibling).toBe(readout);
    expect(readout.nextElementSibling?.contains(screen.getByRole("button", { name: "New idea" }))).toBe(true);
    expect(container.querySelectorAll('[role="img"]')).toHaveLength(1);
  });

  it("sits between the stacked meter and the offline icon, before Home, on the phone", async () => {
    renderHeader(true);
    const readout = await screen.findByRole("img", { name: /^CPU 42%, memory 71% on / });
    const meter = await screen.findByRole("link", { name: "Usage: session 42% used, week 18% used" });
    expect(meter.nextElementSibling).toBe(readout);
    const home = await screen.findByRole("link", { name: "Home" });
    expect(readout.compareDocumentPosition(home) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
