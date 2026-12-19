import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PhoneSettings, SettingsResponse } from "@hive/shared";

let push: Record<string, unknown>;
let settings: SettingsResponse;
const set = vi.fn();
vi.mock("../phonePush", () => ({ usePhonePush: () => push }));
vi.mock("../notifySettings", () => ({ useNotifySettings: () => ({ settings, set, reload: vi.fn() }) }));

import { api } from "../../api/client";
import { YourIphonePanel } from "./YourIphonePanel";

const ALL = { questions: true, stuck: true, "usage-limit": true, "your-turn": true, ready: true, "chat-questions": true };
const status = { since: null, endpointHash: null, lastSentAt: null, lastFailure: null, ended: null };
const make = (over: Partial<PhoneSettings["status"]> = {}, enabled = true): SettingsResponse =>
  ({
    phone: { publicKey: "k", notifications: { enabled, kinds: ALL }, status: { ...status, ...over } },
  }) as unknown as SettingsResponse;

const recheck = vi.fn();
const turnOn = vi.fn();
function show(state: string, over: Partial<PhoneSettings["status"]> = {}, enabled = true) {
  push = { state, error: null, turningOn: false, turnOn, recheck, workerMessage: "bad cert" };
  settings = make(over, enabled);
  render(<YourIphonePanel />);
}

/** A paragraph by its whole text, marks included, which sit in spans of their own. */
const line = (text: string) => screen.queryByText((_, el) => el?.tagName === "P" && el.textContent === text);

const ago5 = () => new Date(Date.now() - 5 * 60_000).toISOString();

beforeEach(() => {
  set.mockClear();
  recheck.mockClear();
  turnOn.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("YourIphonePanel state lines", () => {
  it("says to add the hive to the home screen in Safari", () => {
    show("in-safari");
    expect(screen.getByText(/Notifications go to the hive's app, not to Safari/)).toBeInTheDocument();
  });
  it("says what's too old, what failed and what's denied", () => {
    show("unsupported");
    expect(screen.getByText(/needs iOS 16\.4 or later/)).toBeInTheDocument();
  });
  it("names the worker's failure", () => {
    show("worker-failed");
    expect(screen.getByText(/couldn't start the hive's notification worker: bad cert\./)).toBeInTheDocument();
  });
  it("points at iOS's own settings when denied", () => {
    show("denied");
    expect(screen.getByText(/Settings › Notifications › Claude Hive/)).toBeInTheDocument();
  });
  it("offers Turn on notifications in ask", async () => {
    show("ask");
    await userEvent.click(screen.getByRole("button", { name: "Turn on notifications" }));
    expect(turnOn).toHaveBeenCalled();
    expect(screen.getByText(/No iPhone gets notifications yet/)).toBeInTheDocument();
  });
  it("says it gets notifications, with when it was turned on and the last send", () => {
    show("on", { since: ago5(), endpointHash: "h", lastSentAt: ago5() });
    expect(screen.getByText(/Your iPhone gets notifications\. Turned on 5 min ago, the last one sent 5 min ago\./)).toBeInTheDocument();
  });
  it("leaves the last-sent clause out while none was sent", () => {
    show("on", { since: ago5(), endpointHash: "h" });
    expect(screen.getByText(/Turned on 5 min ago\./)).toBeInTheDocument();
    expect(screen.queryByText(/the last one sent/)).toBeNull();
  });
  it("says another device gets them, in ask", () => {
    show("ask", { since: ago5(), endpointHash: "other" });
    expect(
      screen.getByText("Another device gets the hive's notifications. Turn them on here to move them to this iPhone."),
    ).toBeInTheDocument();
  });
  it("says the subscription ended", () => {
    show("mac", { ended: { at: ago5(), message: "410" } });
    expect(screen.getByText(/Your iPhone stopped taking notifications 5 min ago: Apple says its subscription is gone\./)).toBeInTheDocument();
  });
  it("shows the last failure", () => {
    show("on", { since: ago5(), endpointHash: "h", lastFailure: { at: ago5(), message: "Apple said 403" } });
    expect(screen.getByText("The last notification didn't reach your iPhone: Apple said 403")).toBeInTheDocument();
  });
});

describe("YourIphonePanel buttons", () => {
  it("shows the test's result", async () => {
    show("on", { since: ago5(), endpointHash: "h" });
    vi.spyOn(api, "testPhoneNotification").mockResolvedValue({ ok: true });
    await userEvent.click(screen.getByRole("button", { name: "Send a test notification" }));
    expect(await screen.findByText(/Test notification sent\. It reads as the card example/)).toBeInTheDocument();
  });
  it("shows a failed test's message", async () => {
    show("mac");
    vi.spyOn(api, "testPhoneNotification").mockResolvedValue({ ok: false, message: "No iPhone has turned notifications on yet." });
    await userEvent.click(screen.getByRole("button", { name: "Send a test notification" }));
    expect(await screen.findByText("No iPhone has turned notifications on yet.")).toBeInTheDocument();
  });
  it("Check again reads the state again", async () => {
    show("on", { since: ago5(), endpointHash: "h" });
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(recheck).toHaveBeenCalled();
  });
});

describe("YourIphonePanel, Send notifications off", () => {
  it("says it's off in place of the gets line, with a subscription", () => {
    show("on", { since: ago5(), endpointHash: "h", lastSentAt: ago5() }, false);
    expect(line("○ Send notifications is off for your iPhone.")).toBeInTheDocument();
    expect(screen.queryByText(/Your iPhone gets notifications/)).toBeNull();
  });
  it("says it's off beside the no-iPhone line, without a subscription", () => {
    show("mac", {}, false);
    expect(line("○ Send notifications is off for your iPhone.")).toBeInTheDocument();
    expect(screen.getByText(/No iPhone gets notifications yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Your iPhone gets notifications/)).toBeNull();
  });
  it("keeps the ended line while off", () => {
    show("mac", { ended: { at: ago5(), message: "410" } }, false);
    expect(line("○ Send notifications is off for your iPhone.")).toBeInTheDocument();
    expect(screen.getByText(/Your iPhone stopped taking notifications/)).toBeInTheDocument();
  });
  it("shows the gets line, and no off line, while on", () => {
    show("on", { since: ago5(), endpointHash: "h" });
    expect(screen.getByText(/Your iPhone gets notifications/)).toBeInTheDocument();
    expect(screen.queryByText(/Send notifications is off/)).toBeNull();
  });
});

describe("YourIphonePanel words", () => {
  it("points the Mac at Other devices, with a link", () => {
    show("mac");
    expect(
      line(
        "○ No iPhone gets notifications yet. Add the hive to your iPhone's home screen, open it from there, and turn notifications on in its Settings. Other devices says how.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Other devices" })).toHaveAttribute("href", "#other-devices");
  });
  it("says turn them on here on a device", () => {
    show("ask");
    expect(
      line(
        "○ No iPhone gets notifications yet. Add the hive to your iPhone's home screen, open it from there, and turn notifications on here.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Other devices" })).toBeNull();
  });
  it("says the iPhone plays its own sound, has a level-3 title and no switches", () => {
    show("mac");
    expect(screen.getByText("Your iPhone plays its own sound, not the one picked for the Mac.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Your iPhone" })).toBeInTheDocument();
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
  });
  it("never turns warning-toned", () => {
    show("on", { since: ago5(), endpointHash: "h", lastFailure: { at: ago5(), message: "Apple said 403" } }, false);
    expect(screen.getByRole("heading", { name: "Your iPhone" }).closest("section")).toHaveAttribute("data-tone", "default");
  });
});

// docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md, Notifications left as they are.
describe("YourIphonePanel while the page points at another backend", () => {
  it("offers no Turn on notifications, and names the host that serves the app", () => {
    show("elsewhere");
    expect(screen.queryByRole("button", { name: "Turn on notifications" })).toBeNull();
    expect(line(`This app takes notifications from the backend that serves it, ${window.location.hostname}.`)).toBeInTheDocument();
  });

  it("still shows Send a test notification, which acts on the other backend", async () => {
    const test = vi.spyOn(api, "testPhoneNotification").mockResolvedValue({ ok: true } as never);
    show("elsewhere");
    await userEvent.click(screen.getByRole("button", { name: "Send a test notification" }));
    expect(test).toHaveBeenCalled();
  });

  it("ends the no-iPhone sentence with its Settings, not here and not the Other devices link", () => {
    show("elsewhere");
    expect(line("○ No iPhone gets notifications yet. Add the hive to your iPhone's home screen, open it from there, and turn notifications on in its Settings.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Other devices" })).toBeNull();
  });
});
