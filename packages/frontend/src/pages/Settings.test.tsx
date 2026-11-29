import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HiveEvent,
  NotifyStatus,
  ProjectSummary,
  SettingsResponse,
} from "@hive/shared";

vi.mock("../components/Header", () => ({ Header: () => null }));

const listeners = new Set<(event: HiveEvent) => void>();
vi.mock("../api/events", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    // Both the provider and the page listen, so each registers once and keeps its latest handler.
    useHiveEvents: (handler: (event: HiveEvent) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const l = (event: HiveEvent) => ref.current(event);
        listeners.add(l);
        return () => void listeners.delete(l);
      }, []);
    },
    useStreamOpen: () => {},
  };
});

import { api } from "../api/client";
import { NotifySettingsProvider } from "../components/notifySettings";
import { Settings } from "./Settings";

const good: NotifyStatus = {
  macos: true,
  helper: { path: "/x", version: "3.0.0" },
  helperTooOld: false,
  lastFailure: null,
  lastSentAt: null,
};
const make = (
  over: Partial<SettingsResponse["notifications"]> = {},
  status: NotifyStatus = good,
): SettingsResponse => ({
  notifications: {
    enabled: true,
    kinds: {
      questions: true,
      stuck: true,
      "your-turn": true,
      ready: true,
      "chat-questions": true,
    },
    sound: true,
    quietInFront: true,
    ...over,
  },
  status,
});
const flux: ProjectSummary = {
  id: "p1",
  name: "flux",
  path: "~/flux",
  trustWarning: false,
  notify: true,
  color: "blue",
};

function emit(event: HiveEvent) {
  act(() => {
    for (const l of listeners) l(event);
  });
}

async function show(response = make()) {
  vi.spyOn(api, "settings").mockResolvedValue(response);
  vi.spyOn(api, "listProjects").mockResolvedValue({ projects: [flux] });
  render(
    <MemoryRouter>
      <NotifySettingsProvider>
        <Settings />
      </NotifySettingsProvider>
    </MemoryRouter>,
  );
  await screen.findByRole("region", { name: "Projects" }).catch(() => null);
  await screen.findByText("Send notifications");
  await screen.findByRole("switch", { name: /flux/ });
}

beforeEach(() => listeners.clear());
afterEach(() => vi.restoreAllMocks());

describe("Settings page", () => {
  it("says terminal-notifier is missing, with the fix", async () => {
    await show(make({}, { ...good, helper: null }));
    expect(
      screen.getByText(/terminal-notifier isn't installed, so nothing is sent/),
    ).toBeInTheDocument();
    expect(screen.getByText("brew install terminal-notifier").tagName).toBe(
      "CODE",
    );
  });

  it("says an old version is too old", async () => {
    await show(
      make(
        {},
        {
          ...good,
          helperTooOld: true,
          helper: { path: "/x", version: "2.0.0" },
        },
      ),
    );
    expect(
      screen.getByText(/terminal-notifier 2.0.0 is too old/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("brew upgrade terminal-notifier"),
    ).toBeInTheDocument();
  });

  it("says notifications reach you when nothing is wrong", async () => {
    await show();
    expect(screen.getByText(/Notifications reach you/)).toBeInTheDocument();
  });

  it("shows a failed test's message from the API, and a thrown error", async () => {
    await show();
    const spy = vi
      .spyOn(api, "testNotification")
      .mockResolvedValue({ ok: false, message: "no helper" });
    await userEvent.click(
      screen.getByRole("button", { name: "Send a test notification" }),
    );
    expect(await screen.findByText("no helper")).toBeInTheDocument();
    spy.mockRejectedValue(new Error("offline"));
    await userEvent.click(
      screen.getByRole("button", { name: "Send a test notification" }),
    );
    expect(await screen.findByText("offline")).toBeInTheDocument();
  });

  it("sends only the flipped kind, and shows the new state at once", async () => {
    await show();
    const patch = vi
      .spyOn(api, "patchSettings")
      .mockResolvedValue(
        make({
          kinds: {
            questions: false,
            stuck: true,
            "your-turn": true,
            ready: true,
            "chat-questions": true,
          },
        }),
      );
    await userEvent.click(screen.getByRole("switch", { name: /Questions/ }));
    expect(patch).toHaveBeenCalledWith({ kinds: { questions: false } });
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: /^Questions/ }),
      ).not.toBeChecked(),
    );
  });

  it("puts the switch back and shows the error when the save fails", async () => {
    await show();
    vi.spyOn(api, "patchSettings").mockRejectedValue(new Error("nope"));
    await userEvent.click(screen.getByRole("switch", { name: "Sound" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nope");
    expect(screen.getByRole("switch", { name: "Sound" })).toBeChecked();
  });

  it("sends a project's notify", async () => {
    await show();
    const spy = vi
      .spyOn(api, "setProjectNotify")
      .mockResolvedValue({ ...flux, notify: false });
    await userEvent.click(screen.getByRole("switch", { name: /flux/ }));
    expect(spy).toHaveBeenCalledWith("p1", false);
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: /flux/ })).not.toBeChecked(),
    );
  });

  it("disables the other panels while notifications are off", async () => {
    await show(make({ enabled: false }));
    expect(
      screen.getByRole("switch", { name: "Send notifications" }),
    ).toBeEnabled();
    for (const name of [/Questions/, /flux/, "Sound", /Stay quiet/]) {
      expect(screen.getByRole("switch", { name })).toBeDisabled();
    }
  });

  it("follows settings.updated and project.updated", async () => {
    await show();
    emit({ type: "settings.updated", settings: make({ sound: false }) });
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Sound" })).not.toBeChecked(),
    );
    emit({ type: "project.updated", project: { ...flux, notify: false } });
    expect(screen.getByRole("switch", { name: /flux/ })).not.toBeChecked();
    emit({ type: "project.deleted", projectId: "p1" });
    expect(screen.queryByRole("switch", { name: /flux/ })).toBeNull();
  });
});
