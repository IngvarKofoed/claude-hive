// The hive's icon beside the name in the header (docs/specs/2026-11-30-hive-icon-in-the-header-as-favicon-and-i.md,
// Header): icon and name are one link to the Board, still named "Claude Hive".
import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent } from "@hive/shared";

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

// docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Header.
describe("the header on the phone", () => {
  it("keeps the mark and name, Home with its count, New idea and ☰, and nothing else", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    vi.spyOn(api, "forYou").mockResolvedValue({
      items: [{ id: "i1", card: { id: "a", projectId: "p" } } as never, { id: "i2", card: { id: "b", projectId: "p" } } as never],
    });
    render(
      <MemoryRouter initialEntries={["/"]}>
        <ForYouProvider>
          <Header />
        </ForYouProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("link", { name: "Home, 2 waiting" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Claude Hive" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New idea" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Board" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Projects:/ })).toBeNull();
    expect(screen.queryByText(APP_VERSION)).toBeNull();
    expect(screen.queryByRole("link", { name: /usage/i })).toBeNull();
  });

  it("keeps everything above 40rem", async () => {
    renderAt("/settings");
    expect(await screen.findByRole("link", { name: "Board" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Projects:/ })).toBeInTheDocument();
    expect(screen.getByText(APP_VERSION)).toBeInTheDocument();
  });
});

