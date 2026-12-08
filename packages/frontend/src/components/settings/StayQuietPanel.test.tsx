import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingsResponse } from "@hive/shared";

let settings: SettingsResponse;
const set = vi.fn();
vi.mock("../notifySettings", () => ({ useNotifySettings: () => ({ settings, set, reload: vi.fn() }) }));

import { api } from "../../api/client";
import { StayQuietPanel } from "./StayQuietPanel";

const make = (mac = true, phone = true, on = true, idleMinutes = 3): SettingsResponse =>
  ({
    notifications: { enabled: mac },
    phone: { notifications: { enabled: phone } },
    quiet: { on, idleMinutes },
  }) as unknown as SettingsResponse;

const HINT = "Type whole minutes, from 1 to 60.";
const field = () => screen.getByRole("textbox", { name: "Minutes before the Mac counts as away" });
const sw = () => screen.getByRole("switch", { name: "Stay quiet while the hive is in front of you" });

beforeEach(() => {
  settings = make();
  set.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("StayQuietPanel", () => {
  it("shows the title, the switch, both lines and the field", () => {
    render(<StayQuietPanel />);
    const heading = screen.getByRole("heading", { level: 3, name: /^Stay quiet/ });
    expect(heading).toHaveTextContent("Stay quiet Mac and iPhone");
    expect(sw()).toBeChecked();
    expect(screen.getByText("On either device, it holds back both devices' notifications.")).toBeInTheDocument();
    expect(
      screen.getByText("On the Mac: the hive's page, visible and focused, while you've used the Mac in the last 3 minutes and it isn't locked."),
    ).toBeInTheDocument();
    expect(screen.getByText("On your iPhone: the hive's app in front. Safari doesn't count.")).toBeInTheDocument();
    expect(field()).toHaveValue("3");
  });

  it("says one minute in the singular", () => {
    settings = make(true, true, true, 1);
    render(<StayQuietPanel />);
    expect(screen.getByText(/in the last 1 minute and it isn't locked/)).toBeInTheDocument();
  });

  it("greys all of it while both devices' notifications are off, and the field alone while Stay quiet is off", () => {
    settings = make(false, false);
    const { unmount } = render(<StayQuietPanel />);
    expect(sw()).toBeDisabled();
    expect(field()).toBeDisabled();
    unmount();
    settings = make(true, false, false);
    render(<StayQuietPanel />);
    expect(sw()).toBeEnabled();
    expect(field()).toBeDisabled();
  });

  it("flips the switch through the quiet patch", async () => {
    const patch = vi.spyOn(api, "patchQuietSettings").mockResolvedValue(make(true, true, false));
    render(<StayQuietPanel />);
    await userEvent.click(sw());
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ on: false }));
    expect(set).toHaveBeenCalled();
  });

  it("saves minutes on Enter and on blur, once each", async () => {
    const patch = vi.spyOn(api, "patchQuietSettings").mockResolvedValue(make(true, true, true, 5));
    render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), "5{Enter}");
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenCalledWith({ idleMinutes: 5 });
    patch.mockClear();
    await userEvent.clear(field());
    await userEvent.type(field(), "7");
    await userEvent.tab();
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ idleMinutes: 7 }));
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it.each(["0", "61", "2.5", "x"])("refuses %s, and on blur goes back to the stored value", async (typed) => {
    const patch = vi.spyOn(api, "patchQuietSettings");
    render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), typed);
    expect(screen.getByRole("alert")).toHaveTextContent(HINT);
    await userEvent.type(field(), "{Enter}");
    await userEvent.tab();
    expect(patch).not.toHaveBeenCalled();
    expect(field()).toHaveValue("3");
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("takes a new stored value only while the field isn't being edited", async () => {
    const patch = vi.spyOn(api, "patchQuietSettings");
    const { rerender } = render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), "9");
    // settings.updated from elsewhere, while you type: what you typed stays.
    settings = make(true, true, true, 4);
    rerender(<StayQuietPanel />);
    expect(field()).toHaveValue("9");
    await userEvent.clear(field());
    await userEvent.type(field(), "4");
    await userEvent.tab();
    expect(patch).not.toHaveBeenCalled();
    // Not being edited: the next one replaces it.
    settings = make(true, true, true, 12);
    rerender(<StayQuietPanel />);
    expect(field()).toHaveValue("12");
    expect(screen.getByText(/in the last 12 minutes/)).toBeInTheDocument();
  });

  it("saves once on Enter then blur, while the save is under way", async () => {
    let answer!: (s: SettingsResponse) => void;
    const patch = vi.spyOn(api, "patchQuietSettings").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), "5{Enter}");
    await userEvent.tab();
    expect(patch).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue("5");
    answer(make(true, true, true, 5));
    await waitFor(() => expect(set).toHaveBeenCalled());
  });

  it("shows why a save failed, and the stored value again", async () => {
    vi.spyOn(api, "patchQuietSettings").mockRejectedValue(new Error("The hive didn't answer."));
    render(<StayQuietPanel />);
    await userEvent.clear(field());
    await userEvent.type(field(), "5");
    await userEvent.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("The hive didn't answer.");
    expect(field()).toHaveValue("3");
  });
});
