import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { CardDetail, HiveEvent } from "@hive/shared";

let handler: ((event: HiveEvent) => void) | null = null;
vi.mock("../api/events", () => ({
  useHiveEvents: (h: (event: HiveEvent) => void) => {
    handler = h;
  },
}));

import { api } from "../api/client";
import { mockMedia } from "../test-setup";
import { CardMenu, type CardMenuPage } from "./CardMenu";
import { DeleteCard } from "./DeleteCard";
import { PHONE_QUERY } from "./phone";
import { summary } from "./sessionFixtures";

const emit = (event: HiveEvent) => act(async () => handler?.(event));

const detail = { id: "c1", lane: "build", branch: "hive/x-c1", title: "T", waitedBy: [] } as unknown as CardDetail;

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.hash}</p>;
}

function Page({ count, current = null }: { count: number; current?: CardMenuPage | null }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <p>outside</p>
      <Where />
      <CardMenu cardId="c1" sessionCount={count} onDelete={() => setConfirming(true)} current={current} />
      <DeleteCard detail={detail} gone={false} confirming={confirming} onClose={() => setConfirming(false)} />
    </>
  );
}

const mount = (count: number, current: CardMenuPage | null = null, at = "/cards/c1") =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/board" element={<p>The board</p>} />
        <Route path="/cards/:id/*" element={<Page count={count} current={current} />} />
      </Routes>
    </MemoryRouter>,
  );

const opus = { input: 1_000_000, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 };
const tokensOf = () => ({
  lanes: [
    {
      lane: "build" as const,
      rounds: [
        {
          n: 1, amendment: null, startedAt: "2026-11-29T10:00:00", endedAt: null,
          rows: [{ role: "developer", sessionId: "s", sessionLabel: null, ride: null, turns: 1, running: 0, notRecorded: 0, cutOff: 0, models: { "claude-opus-5-5": opus }, subagents: [] }],
        },
      ],
    },
  ],
});

describe("CardMenu", () => {
  beforeEach(() => {
    handler = null;
    vi.spyOn(api, "tokens").mockResolvedValue(tokensOf());
  });
  afterEach(() => vi.restoreAllMocks());

  const open = () => userEvent.click(screen.getByRole("button", { name: "Card menu" }));

  it("opens a list with History first, Sessions and its count, Tokens with its dollars, then Delete card after a rule", async () => {
    mount(3);
    expect(screen.queryByRole("list")).toBeNull();
    await open();
    expect(screen.getByRole("button", { name: "Card menu" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: /^Sessions\s*3/ })).toHaveAttribute("href", "/cards/c1/sessions");
    const tokens = await screen.findByRole("link", { name: /^Tokens\s*≈ \$4\.00/ });
    expect(tokens).toHaveAttribute("href", "/cards/c1/tokens");
    const items = [...screen.getByRole("list").children];
    expect(items.map((li) => li.getAttribute("role") ?? li.textContent?.slice(0, 6))).toEqual(["Histor", "Sessio", "Tokens", "separator", "Delete"]);
    const history = screen.getByRole("link", { name: /^History/ });
    expect(history).toHaveAttribute("href", "/cards/c1/history");
    expect(history).toHaveTextContent("Every lane it's been in, with times");
    expect(api.tokens).toHaveBeenCalledTimes(1);
  });

  it("shows nothing for the dollars when they can't be read", async () => {
    vi.spyOn(api, "tokens").mockRejectedValue(new Error("no"));
    mount(1);
    await open();
    expect(screen.getByRole("link", { name: /^Tokens/ })).not.toHaveTextContent("$");
  });

  it("lists only History and Delete card for a card with no sessions", async () => {
    mount(0);
    await open();
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/cards/c1/history"]);
    expect(screen.queryByRole("link", { name: /Sessions|Tokens/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete card" })).toBeInTheDocument();
  });

  it("closes on an outside click and on Escape, which returns focus to the button", async () => {
    mount(2);
    await open();
    await userEvent.click(screen.getByText("outside"));
    expect(screen.queryByRole("list")).toBeNull();
    await open();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByRole("button", { name: "Card menu" })).toHaveFocus();
  });

  it("reads the count again when a turn starts on the card", async () => {
    const sessions = vi.spyOn(api, "sessions").mockResolvedValue([summary({ id: "a" }), summary({ id: "b" })]);
    mount(1);
    await open();
    expect(screen.getByRole("link", { name: /^Sessions\s*1/ })).toBeInTheDocument();
    await emit({ type: "turn.started", cardId: "other" });
    expect(sessions).not.toHaveBeenCalled();
    await emit({ type: "turn.started", cardId: "c1" });
    expect(screen.getByRole("link", { name: /^Sessions\s*2/ })).toBeInTheDocument();
  });

  it("reads it again for a session it doesn't know, such as background setup, and not for one it does", async () => {
    const sessions = vi.spyOn(api, "sessions").mockResolvedValue([summary({ id: "po" }), summary({ id: "setup" })]);
    mount(1);
    await open();
    await emit({ type: "session.updated", cardId: "c1", sessionId: "setup" });
    expect(screen.getByRole("link", { name: /^Sessions\s*2/ })).toBeInTheDocument();
    await emit({ type: "session.updated", cardId: "c1", sessionId: "setup" });
    await emit({ type: "session.updated", cardId: "c1", sessionId: "po" });
    expect(sessions).toHaveBeenCalledTimes(1);
  });

  it("says on Delete card that the card goes to the bin for an hour", async () => {
    mount(1);
    await open();
    expect(screen.getByRole("button", { name: "Delete card" })).toHaveTextContent("To the bin for an hour");
  });

  it("closes on Delete card and opens the confirm row, and confirming deletes the card", async () => {
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ entry: {} as never });
    mount(1);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", []);
    expect(await screen.findByText("The board")).toBeInTheDocument();
  });

  // docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md: the open ☰ marks the page you're on.
  it.each(["history", "sessions", "tokens"] as const)("marks only %s, bold, when it's the page you're on", async (page) => {
    mount(2, page, `/cards/c1/${page}`);
    await open();
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual(
      ["history", "sessions", "tokens"].map((p) => (p === page ? "page" : null)),
    );
    const marked = links.find((a) => a.getAttribute("aria-current") === "page")!;
    expect(marked).toHaveAttribute("href", `/cards/c1/${page}`);
    expect(screen.getByRole("button", { name: "Delete card" })).not.toHaveAttribute("aria-current");
    const button = screen.getByRole("button", { name: "Card menu" });
    expect(button).not.toHaveAttribute("aria-current");
    expect(button).not.toHaveAttribute("data-current");
  });

  it("marks nothing on the card's lane view", async () => {
    mount(2, null);
    await open();
    expect(screen.getAllByRole("link").filter((a) => a.hasAttribute("aria-current"))).toEqual([]);
  });

  it("closes the list without navigating when you press the page you're on", async () => {
    mount(2, "history", "/cards/c1/history/v3#x");
    await open();
    await userEvent.click(screen.getByRole("link", { name: /^History/ }));
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByTestId("where")).toHaveTextContent("/cards/c1/history/v3#x");
    await open();
    await userEvent.click(screen.getByRole("link", { name: /^Sessions/ }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/cards\/c1\/sessions$/);
  });
});

// docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md: Park sits in ☰, above Delete card.
describe("CardMenu, Park", () => {
  beforeEach(() => {
    vi.spyOn(api, "tokens").mockResolvedValue(tokensOf());
  });
  afterEach(() => vi.restoreAllMocks());

  const mountMenu = (props: { onPark?: () => void; busy?: boolean; onDelete?: () => void }) =>
    render(
      <MemoryRouter initialEntries={["/cards/c1"]}>
        <CardMenu cardId="c1" sessionCount={2} onDelete={props.onDelete ?? (() => {})} onPark={props.onPark} busy={props.busy} />
      </MemoryRouter>,
    );
  const open = () => userEvent.click(screen.getByRole("button", { name: "Card menu" }));

  it("lists Park after the rule and above Delete card, with its note, and not as danger", async () => {
    mountMenu({ onPark: () => {} });
    await open();
    const items = [...screen.getByRole("list").children];
    expect(items.map((li) => li.getAttribute("role") ?? li.textContent?.slice(0, 4))).toEqual(
      ["Hist", "Sess", "Toke", "separator", "Park", "Dele"],
    );
    const park = screen.getByRole("button", { name: /^Park/ });
    expect(park).toHaveTextContent("Back to Ideas, its work kept on its branch");
    expect(park).not.toHaveAttribute("data-danger");
    expect(items[4]).toContainElement(park);
    expect(items[5]).toContainElement(screen.getByRole("button", { name: "Delete card" }));
  });

  it("lists no Park without onPark", async () => {
    mountMenu({});
    await open();
    expect(screen.queryByRole("button", { name: /^Park/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete card" })).toBeInTheDocument();
  });

  it("closes the list and calls onPark when Park is chosen", async () => {
    const onPark = vi.fn();
    mountMenu({ onPark });
    await open();
    await userEvent.click(screen.getByRole("button", { name: /^Park/ }));
    expect(onPark).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("greys Park and Delete card while busy", async () => {
    const onPark = vi.fn();
    const onDelete = vi.fn();
    mountMenu({ onPark, onDelete, busy: true });
    await open();
    expect(screen.getByRole("button", { name: /^Park/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete card" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /^Park/ }));
    expect(onPark).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("lists a plain Park above Delete card in the phone's Card sheet", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    const onPark = vi.fn();
    mountMenu({ onPark });
    await open();
    const sheet = screen.getByRole("dialog", { name: "Card" });
    const buttons = within(sheet).getAllByRole("button").map((b) => b.textContent);
    expect(buttons.slice(-2)).toEqual(["Park", "Delete card"]);
    const park = within(sheet).getByRole("button", { name: "Park" });
    expect(park).not.toHaveAttribute("data-danger");
    await userEvent.click(park);
    expect(onPark).toHaveBeenCalledTimes(1);
  });

  it("greys both in the phone's sheet while busy", async () => {
    mockMedia({ [PHONE_QUERY]: true });
    mountMenu({ onPark: () => {}, busy: true });
    await open();
    const sheet = screen.getByRole("dialog", { name: "Card" });
    expect(within(sheet).getByRole("button", { name: "Park" })).toBeDisabled();
    expect(within(sheet).getByRole("button", { name: "Delete card" })).toBeDisabled();
  });
});

// jsdom has no layout, so the stylesheet is read as text.
describe("CardMenu, the current item's look", () => {
  const raw = import.meta.glob<string>("./CardMenu.module.css", { query: "?raw", import: "default", eager: true });
  const source = raw["./CardMenu.module.css"]!;
  const rule = (selector: string) => source.slice(source.indexOf(`${selector} {`), source.indexOf("}", source.indexOf(`${selector} {`)));

  it("draws it with HeaderMenu's current-item background and a bold name", () => {
    expect(rule('.item[aria-current="page"]')).toContain("background: var(--color-surface-muted);");
    expect(rule('.item[aria-current="page"] .itemName')).toContain("font-weight: var(--weight-bold);");
  });
});
