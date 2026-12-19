import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent, UsageInfo } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
let onOpen: (() => void) | null = null;
vi.mock("../api/events", () => ({
  useHiveEvents: (handler: (event: HiveEvent) => void) => {
    listeners.clear();
    listeners.add(handler);
  },
  useStreamOpen: (handler: () => void) => {
    onOpen = handler;
  },
  subscribe: (listener: (event: HiveEvent) => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  onStreamOpen: (handler: () => void) => {
    onOpen = handler;
    return () => {};
  },
}));

import { api } from "../api/client";
import { UsageProvider, useUsage } from "./usage";

const info = (percent: number): UsageInfo => ({
  status: "ok",
  windows: [{ kind: "session", label: "Current session", percent, resetsAt: null, severity: "normal" }],
  tips: null,
  readAt: "2026-11-29T10:00:00Z",
  error: null,
  nextReadAt: null,
  limit: null,
  account: null,
  others: [],
});

function Probe() {
  const u = useUsage();
  return (
    <p>
      {u.status} {u.windows[0]?.percent ?? "none"}
    </p>
  );
}

beforeEach(() => {
  listeners.clear();
  onOpen = null;
});
afterEach(() => vi.restoreAllMocks());

describe("UsageProvider", () => {
  it("loads GET /api/usage, replaces its state on usage.updated without a refetch, and loads again on reconnect", async () => {
    const spy = vi.spyOn(api, "usage").mockResolvedValue(info(16));
    render(
      <UsageProvider>
        <Probe />
      </UsageProvider>,
    );
    await waitFor(() => expect(screen.getByText("ok 16")).toBeTruthy());
    expect(spy).toHaveBeenCalledTimes(1);

    act(() => {
      listeners.forEach((l) => l({ type: "usage.updated", usage: info(40) }));
    });
    expect(screen.getByText("ok 40")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(1);

    spy.mockResolvedValue(info(55));
    await act(async () => {
      onOpen?.();
    });
    await waitFor(() => expect(screen.getByText("ok 55")).toBeTruthy());
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("outside a provider is the quiet reading default and fetches nothing", () => {
    const spy = vi.spyOn(api, "usage");
    render(<Probe />);
    expect(screen.getByText("reading none")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });
});
