import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HiveEvent, SettingsResponse } from "@hive/shared";

const listeners = new Set<(event: HiveEvent) => void>();
let onOpen: (() => void) | null = null;
vi.mock("../api/events", () => ({
  subscribe: (listener: (event: HiveEvent) => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  onStreamOpen: (handler: () => void) => {
    onOpen = handler;
    return () => {};
  },
  useHiveEvents: (handler: (event: HiveEvent) => void) => {
    listeners.clear();
    listeners.add(handler);
  },
  useStreamOpen: (handler: () => void) => {
    onOpen = handler;
  },
}));

import { api } from "../api/client";
import { NotifySettingsProvider, useNotifySettings } from "./notifySettings";

const make = (sound: string): SettingsResponse => ({
  notifications: {
    enabled: true,
    kinds: { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true },
    sound,
    texts: { title: "{project}", subtitle: "{card}", message: "{what}" },
  },
  status: { macos: true, helper: null, helperTooOld: false, lastFailure: null, lastSentAt: null },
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

function Probe() {
  const { settings } = useNotifySettings();
  return <p>{settings ? `sound ${settings.notifications.sound}` : "none"}</p>;
}

beforeEach(() => {
  listeners.clear();
  onOpen = null;
});
afterEach(() => vi.restoreAllMocks());

describe("NotifySettingsProvider", () => {
  it("loads on mount and when the stream opens", async () => {
    const spy = vi.spyOn(api, "settings").mockResolvedValue(make("default"));
    render(
      <NotifySettingsProvider>
        <Probe />
      </NotifySettingsProvider>,
    );
    await screen.findByText("sound default");
    act(() => onOpen!());
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });

  it("takes a settings.updated event over an older load still in flight", async () => {
    let resolve!: (s: SettingsResponse) => void;
    vi.spyOn(api, "settings").mockReturnValue(new Promise((r) => (resolve = r)));
    render(
      <NotifySettingsProvider>
        <Probe />
      </NotifySettingsProvider>,
    );
    act(() => {
      for (const l of listeners) l({ type: "settings.updated", settings: make("none") });
    });
    await screen.findByText("sound none");
    await act(async () => resolve(make("default")));
    expect(screen.getByText("sound none")).toBeInTheDocument();
  });

  it("outside a provider holds nothing", () => {
    render(<Probe />);
    expect(screen.getByText("none")).toBeInTheDocument();
  });
});
