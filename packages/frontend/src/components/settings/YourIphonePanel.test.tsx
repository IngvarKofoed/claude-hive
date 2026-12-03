import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PhoneSettings, ProjectSummary, SettingsResponse } from "@hive/shared";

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
    phone: { publicKey: "k", notifications: { enabled, kinds: ALL, quietInFront: true }, status: { ...status, ...over } },
  }) as unknown as SettingsResponse;

const flux: ProjectSummary = {
  id: "p1",
  name: "flux",
  path: "~/flux",
  trustWarning: false,
  notify: true,
  notifyPhone: true,
  color: "blue",
};

const recheck = vi.fn();
const turnOn = vi.fn();
function show(state: string, over: Partial<PhoneSettings["status"]> = {}, enabled = true) {
  push = { state, error: null, turningOn: false, turnOn, recheck, workerMessage: "bad cert" };
  settings = make(over, enabled);
  const onProject = vi.fn();
  render(<YourIphonePanel projects={[flux]} projectsError={null} onProject={onProject} />);
  return { onProject };
}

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

describe("YourIphonePanel switches", () => {
  it("greys the kinds, projects and Stay quiet while the all switch is off", () => {
    show("mac", {}, false);
    expect(screen.getByRole("switch", { name: "Send notifications to your iPhone" })).not.toBeChecked();
    for (const name of [/^Questions/, /flux/, /Stay quiet/]) expect(screen.getByRole("switch", { name })).toBeDisabled();
    expect(screen.getByText("Only the hive's app on the iPhone counts.")).toBeInTheDocument();
    expect(screen.getByText(/uses the texts under What a notification says, and plays its own sound/)).toBeInTheDocument();
  });
  it("saves a kind through the phone patch", async () => {
    show("mac");
    const patch = vi.spyOn(api, "patchPhoneSettings").mockResolvedValue(make());
    await userEvent.click(screen.getByRole("switch", { name: /^Questions/ }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ kinds: { questions: false } }));
    expect(set).toHaveBeenCalled();
  });
  it("saves a project's switch as notifyPhone", async () => {
    const { onProject } = show("mac");
    const next = { ...flux, notifyPhone: false };
    const patch = vi.spyOn(api, "setProjectNotifyPhone").mockResolvedValue(next);
    await userEvent.click(screen.getByRole("switch", { name: /flux/ }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("p1", false));
    expect(onProject).toHaveBeenCalledWith(next);
  });
});
