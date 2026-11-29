import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent } from "@hive/shared";

let handler: ((event: HiveEvent) => void) | null = null;
vi.mock("../api/events", () => ({
  useHiveEvents: (h: (event: HiveEvent) => void) => {
    handler = h;
  },
}));

import { api } from "../api/client";
import { summary } from "./sessionFixtures";
import { SessionsLink } from "./SessionsLink";

const emit = (event: HiveEvent) => act(async () => handler?.(event));

describe("SessionsLink", () => {
  beforeEach(() => {
    handler = null;
  });
  afterEach(() => vi.restoreAllMocks());

  const mount = (count: number) =>
    render(
      <MemoryRouter>
        <SessionsLink cardId="c1" count={count} />
      </MemoryRouter>,
    );

  it("reads the count again when a turn starts on the card", async () => {
    const sessions = vi.spyOn(api, "sessions").mockResolvedValue([summary({ id: "a" }), summary({ id: "b" })]);
    mount(1);
    expect(screen.getByRole("link", { name: "Sessions 1" })).toHaveAttribute("href", "/cards/c1/sessions");
    await emit({ type: "turn.started", cardId: "other" });
    expect(sessions).not.toHaveBeenCalled();
    await emit({ type: "turn.started", cardId: "c1" });
    expect(screen.getByRole("link", { name: "Sessions 2" })).toBeInTheDocument();
  });

  it("reads it again for a session it doesn't know, such as background setup, and not for one it does", async () => {
    const sessions = vi.spyOn(api, "sessions").mockResolvedValue([summary({ id: "po" }), summary({ id: "setup" })]);
    mount(1);
    await emit({ type: "session.updated", cardId: "c1", sessionId: "setup" });
    expect(screen.getByRole("link", { name: "Sessions 2" })).toBeInTheDocument();
    await emit({ type: "session.updated", cardId: "c1", sessionId: "setup" });
    await emit({ type: "session.updated", cardId: "c1", sessionId: "po" });
    expect(sessions).toHaveBeenCalledTimes(1);
  });

  it("is hidden while the card has run no session", () => {
    mount(0);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
