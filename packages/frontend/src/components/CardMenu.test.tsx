import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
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
import { CardMenu } from "./CardMenu";
import { DeleteCard } from "./DeleteCard";
import { summary } from "./sessionFixtures";

const emit = (event: HiveEvent) => act(async () => handler?.(event));

const detail = { id: "c1", lane: "build", branch: "hive/x-c1", title: "T", waitedBy: [] } as unknown as CardDetail;

function Page({ count }: { count: number }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <p>outside</p>
      <CardMenu cardId="c1" sessionCount={count} onDelete={() => setConfirming(true)} />
      <DeleteCard detail={detail} gone={false} confirming={confirming} onClose={() => setConfirming(false)} />
    </>
  );
}

const mount = (count: number) =>
  render(
    <MemoryRouter initialEntries={["/cards/c1"]}>
      <Routes>
        <Route path="/board" element={<p>The board</p>} />
        <Route path="/cards/:id" element={<Page count={count} />} />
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

  it("closes on Delete card and opens the confirm row, and confirming deletes the card", async () => {
    const deleted = vi.spyOn(api, "deleteCard").mockResolvedValue({ left: [] });
    mount(1);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Delete card" }));
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByRole("group", { name: "Delete this card" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(deleted).toHaveBeenCalledWith("c1", []);
    expect(await screen.findByText("The board")).toBeInTheDocument();
  });
});
