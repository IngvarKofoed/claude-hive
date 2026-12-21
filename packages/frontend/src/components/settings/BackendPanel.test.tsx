import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendInfo, DevicesInfo, UpdateInfo } from "@hive/shared";

const state = vi.hoisted(() => ({ saveBackends: vi.fn() }));
vi.mock("../../api/backend", async () => ({
  ...(await vi.importActual<typeof import("../../api/backend")>("../../api/backend")),
  saveBackends: state.saveBackends,
}));

import { ORDER_KEY, saveOrder } from "../../api/backend";
import { HttpError, api } from "../../api/client";
import { installBackends, LAPTOP, MAC, STUDIO } from "../backendFixtures";
import { startBackendNames } from "../backendNames";
import { markUpdating, resetHiveUpdatesForTest } from "../hiveUpdates";
import { BackendPanel } from "./BackendPanel";

const NAMED = { protocol: "https:", hostname: "mac.tail4a2b.ts.net", port: "4327" };
const LOCAL = { protocol: "http:", hostname: "localhost", port: "4327" };
const devices = (...urls: string[]): DevicesInfo => ({
  os: "macos",
  addresses: urls.map((url) => ({ url })),
  certificate: null,
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
});

beforeEach(() => {
  state.saveBackends.mockClear();
  localStorage.clear();
  vi.spyOn(api, "backendInfo").mockResolvedValue({ name: null, label: "mac" });
  vi.spyOn(api, "updateInfo").mockRejectedValue(new Error("not stubbed"));
});
afterEach(() => {
  resetHiveUpdatesForTest();
  vi.restoreAllMocks();
});

describe("BackendPanel on a page that can't list others", () => {
  it("shows this page's hive alone, with Rename and no grip or Remove, and names the address from GET /api/devices", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(devices("https://100.64.0.1:4327", "https://mac.tail4a2b.ts.net:4327"));
    render(<BackendPanel page={LOCAL} />);
    expect(screen.getByRole("listitem")).toHaveTextContent(/^this hive/);
    act(() => startBackendNames());
    expect(screen.getByRole("heading", { name: "This page's hive" })).toBeInTheDocument();
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]!).getByRole("button", { name: "Rename" })).toBeEnabled();
    expect(within(rows[0]!).queryByRole("button", { name: "Remove" })).toBeNull();
    expect(within(rows[0]!).queryByRole("button", { name: /^Move/ })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    const link = await screen.findByRole("link", { name: "https://mac.tail4a2b.ts.net:4327" });
    expect(link).toHaveAttribute("href", "https://mac.tail4a2b.ts.net:4327");
    expect(rows[0]).toHaveTextContent("mac.tail4a2b.ts.net · This page's own hive");
    await vi.waitFor(() => expect(rows[0]).toHaveTextContent(/^mac/));
    expect(screen.getByText(/This page shows only this Mac's hive\. To see every hive, open the hive at/)).toBeInTheDocument();
  });

  it("renames this page's hive from localhost, with its label from GET /api/backend", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(devices("https://mac.tail4a2b.ts.net:4327"));
    const put = vi.spyOn(api, "setBackendName").mockResolvedValue({ name: "MacBook", label: "mac" });
    render(<BackendPanel page={LOCAL} />);
    act(() => startBackendNames());
    await screen.findByText("mac");
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "mac");
    await userEvent.type(screen.getByRole("textbox"), "MacBook{Enter}");
    expect(put).toHaveBeenCalledWith("MacBook");
    expect(await screen.findByText("MacBook")).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Saved on mac");
  });

  it("says to start Tailscale when there is no address, or only an IP", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(devices("https://100.64.0.1:4327", "https://[fd7a::1]:4327"));
    render(<BackendPanel page={LOCAL} />);
    expect(await screen.findByText(/start Tailscale on this Mac and open the hive at its Tailscale name\./)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says the same when the read fails", async () => {
    vi.spyOn(api, "devices").mockRejectedValue(new Error("down"));
    render(<BackendPanel page={LOCAL} />);
    expect(await screen.findByText(/start Tailscale on this Mac/)).toBeInTheDocument();
  });
});

describe("BackendPanel on a page opened at a Tailscale name", () => {
  it("lists the page's own alone, with no grip and no Remove, and the field with its placeholder", () => {
    installBackends([MAC]);
    render(<BackendPanel page={NAMED} />);
    expect(screen.getByRole("heading", { name: "Hives on this page" })).toBeInTheDocument();
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("mac.tail4a2b.ts.net · This page's own hive");
    expect(within(rows[0]!).queryByRole("button", { name: "Remove" })).toBeNull();
    expect(within(rows[0]!).queryByRole("button", { name: /^Move/ })).toBeNull();
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "studio, or studio.tail4a2b.ts.net");
    expect(screen.queryByText(/Drag a hive by its handle/)).toBeNull();
    expect(screen.getByText("A name is kept on its hive, so every device shows it.")).toBeInTheDocument();
    expect(screen.getByText("Adding or removing a hive reloads the page on Home.")).toBeInTheDocument();
  });

  it("lists the hives in your order, each with a grip, and says how to move them", () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    fx.setName(STUDIO, "Studio Mac");
    act(() => saveOrder([LAPTOP.name!, STUDIO.name!, MAC.name!]));
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.map((r) => within(r).getByRole("button", { name: /^Move/ }).getAttribute("aria-label"))).toEqual([
      "Move laptop",
      "Move Studio Mac",
      "Move mac",
    ]);
    expect(rows[1]).toHaveTextContent("Studio Mac");
    expect(rows[1]).toHaveTextContent("studio.tail4a2b.ts.net");
    expect(screen.getByText(/^Drag a hive by its handle to change the order\. Home, the Board/)).toBeInTheDocument();
  });

  it("lists the others with their reach and Remove, which saves the list without them", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    fx.setReach(STUDIO, "ok", "v0.4.0-1-gabc");
    fx.setReach(LAPTOP, "unreachable");
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("This page's own hive"),
      expect.stringMatching(/Answers.*v0\.4\.0-1-gabc/),
      expect.stringContaining("Can't be reached"),
    ]);
    fx.setReach(LAPTOP, "checking");
    expect(rows[2]).toHaveTextContent("Checking…");
    await userEvent.click(within(rows[1]!).getByRole("button", { name: "Remove" }));
    expect(state.saveBackends).toHaveBeenCalledWith(["laptop.tail4a2b.ts.net"]);
  });

  it("adds a valid name, completed with the page's suffix, after the others, and Enter adds", async () => {
    installBackends([MAC, STUDIO]);
    render(<BackendPanel page={NAMED} />);
    await userEvent.type(screen.getByRole("textbox"), "laptop{Enter}");
    expect(state.saveBackends).toHaveBeenCalledWith(["studio.tail4a2b.ts.net", "laptop.tail4a2b.ts.net"]);
  });

  it("shows the reason for an invalid name, the page's own or one already listed, and saves nothing", async () => {
    installBackends([MAC, STUDIO]);
    render(<BackendPanel page={NAMED} />);
    const field = screen.getByRole("textbox");
    await userEvent.type(field, "studio.other.ts.net{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Give a machine on this tailnet: studio, or studio.tail4a2b.ts.net.");
    await userEvent.clear(field);
    await userEvent.type(field, "mac{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("That's this page's own hive, which is always in the list.");
    await userEvent.clear(field);
    await userEvent.type(field, "studio{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("studio.tail4a2b.ts.net is already in the list.");
    expect(state.saveBackends).not.toHaveBeenCalled();
  });

  it("greys Add while the field is empty", () => {
    installBackends([MAC]);
    render(<BackendPanel page={NAMED} />);
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });
});

describe("BackendPanel's Remove and the device", () => {
  const STUDIO_ORIGIN = "https://studio.tail4a2b.ts.net:4327";
  const pending = () => JSON.parse(localStorage.getItem("hive.pushPendingRemovals") ?? "[]");

  async function remove(fx: ReturnType<typeof installBackends>) {
    render(<BackendPanel page={NAMED} />);
    const row = within(screen.getByRole("list")).getAllByRole("listitem")[1]!;
    await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
    return fx;
  }

  it("sends DELETE for this device, waiting 3 s at most, then saves the list", async () => {
    localStorage.setItem("hive.pushDevice", JSON.stringify({ id: "d1", name: "iPhone" }));
    const fx = installBackends([MAC, STUDIO]);
    const del = fx.api(STUDIO).deleteDevice.mockResolvedValue({ ok: true });
    await remove(fx);
    expect(del).toHaveBeenCalledWith("d1", { timeoutMs: 3000 });
    await vi.waitFor(() => expect(state.saveBackends).toHaveBeenCalledWith([]));
    expect(pending()).toEqual([]);
  });

  it("keeps the removal for the next load when the backend doesn't answer, and still saves", async () => {
    localStorage.setItem("hive.pushDevice", JSON.stringify({ id: "d1", name: "iPhone" }));
    const fx = installBackends([MAC, STUDIO]);
    fx.api(STUDIO).deleteDevice.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    await remove(fx);
    await vi.waitFor(() => expect(state.saveBackends).toHaveBeenCalledWith([]));
    expect(pending()).toEqual([{ origin: STUDIO_ORIGIN, device: "d1" }]);
  });

  it("keeps nothing on a 404, and sends nothing when the page has no device id", async () => {
    localStorage.setItem("hive.pushDevice", JSON.stringify({ id: "d1", name: "iPhone" }));
    const fx = installBackends([MAC, STUDIO]);
    fx.api(STUDIO).deleteDevice.mockRejectedValue(new HttpError("no", 404));
    await remove(fx);
    await vi.waitFor(() => expect(state.saveBackends).toHaveBeenCalled());
    expect(pending()).toEqual([]);

    cleanup();
    state.saveBackends.mockClear();
    localStorage.clear();
    const fx2 = installBackends([MAC, STUDIO]);
    const del = fx2.api(STUDIO).deleteDevice;
    await remove(fx2);
    await vi.waitFor(() => expect(state.saveBackends).toHaveBeenCalled());
    expect(del).not.toHaveBeenCalled();
  });

  it("Add drops that machine's pending removal", async () => {
    localStorage.setItem(
      "hive.pushPendingRemovals",
      JSON.stringify([
        { origin: STUDIO_ORIGIN, device: "d1" },
        { origin: "https://laptop.tail4a2b.ts.net:4327", device: "d1" },
      ]),
    );
    installBackends([MAC]);
    render(<BackendPanel page={NAMED} />);
    await userEvent.type(screen.getByRole("textbox"), "studio{Enter}");
    expect(pending()).toEqual([{ origin: "https://laptop.tail4a2b.ts.net:4327", device: "d1" }]);
    expect(state.saveBackends).toHaveBeenCalledWith(["studio.tail4a2b.ts.net"]);
  });
});

describe("BackendPanel's Rename", () => {
  const info = (name: string | null, label: string): BackendInfo => ({ name, label });
  const row = (index: number) => within(screen.getByRole("list")).getAllByRole("listitem")[index]!;

  it("opens a field holding the name, with the label as placeholder and the note under it", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(within(row(1)).getByRole("button", { name: "Rename" }));
    const field = within(row(1)).getByRole("textbox");
    expect(field).toHaveValue("Studio Mac");
    expect(field).toHaveAttribute("placeholder", "studio");
    expect(field).toHaveAttribute("maxlength", "40");
    expect(field).toHaveFocus();
    expect(row(1)).toHaveTextContent("Kept on studio, so every device shows it. Leave it empty to show studio.");
    expect(row(1).querySelector("form")).toHaveAttribute("data-takes-escape");
  });

  it("saves the trimmed name, reads Saving… meanwhile, then says Saved on studio and gives Rename the focus", async () => {
    const fx = installBackends([MAC, STUDIO]);
    let answer!: (value: BackendInfo) => void;
    const put = fx.api(STUDIO).setBackendName.mockReturnValue(new Promise<BackendInfo>((r) => (answer = r)));
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(within(row(1)).getByRole("button", { name: "Rename" }));
    await userEvent.type(within(row(1)).getByRole("textbox"), "  Studio   Mac ");
    await userEvent.click(within(row(1)).getByRole("button", { name: "Save" }));
    expect(put).toHaveBeenCalledWith("Studio Mac");
    expect(within(row(1)).getByRole("button", { name: "Saving…" })).toBeDisabled();
    await act(async () => answer(info("Studio Mac", "studio")));
    expect(row(1)).toHaveTextContent("Studio Mac");
    expect(row(1)).toHaveTextContent("Saved on studio");
    expect(within(row(1)).getByRole("button", { name: "Rename" })).toHaveFocus();
  });

  it("clears the name with an empty field", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    const put = fx.api(STUDIO).setBackendName.mockResolvedValue(info(null, "studio"));
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(within(row(1)).getByRole("button", { name: "Rename" }));
    await userEvent.clear(within(row(1)).getByRole("textbox"));
    await userEvent.keyboard("{Enter}");
    expect(put).toHaveBeenCalledWith(null);
    await vi.waitFor(() => expect(within(row(1)).queryByRole("textbox")).toBeNull());
    expect(row(1)).toHaveTextContent(/^studio/);
  });

  it("puts the row back on Esc and on Cancel, sending nothing", async () => {
    const fx = installBackends([MAC, STUDIO]);
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(within(row(1)).getByRole("button", { name: "Rename" }));
    await userEvent.type(within(row(1)).getByRole("textbox"), "Nope");
    await userEvent.keyboard("{Escape}");
    expect(within(row(1)).queryByRole("textbox")).toBeNull();
    expect(within(row(1)).getByRole("button", { name: "Rename" })).toHaveFocus();
    await userEvent.click(within(row(1)).getByRole("button", { name: "Rename" }));
    expect(within(row(1)).getByRole("textbox")).toHaveValue("");
    await userEvent.click(within(row(1)).getByRole("button", { name: "Cancel" }));
    expect(within(row(1)).queryByRole("textbox")).toBeNull();
    expect(fx.api(STUDIO).setBackendName).not.toHaveBeenCalled();
  });

  it("says a hive on an older version can't be renamed yet, keeping the draft", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.api(STUDIO).setBackendName.mockRejectedValue(new HttpError("Not found", 404));
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(within(row(1)).getByRole("button", { name: "Rename" }));
    await userEvent.type(within(row(1)).getByRole("textbox"), "Studio Mac{Enter}");
    expect(await within(row(1)).findByRole("alert")).toHaveTextContent(
      "studio runs an older version of the hive. Update it to rename it.",
    );
    expect(within(row(1)).getByRole("textbox")).toHaveValue("Studio Mac");
  });

  it("shows the hive's own words for a refused name", async () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.api(STUDIO).setBackendName.mockRejectedValue(new HttpError("A hive's name can't hold that.", 400));
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(within(row(1)).getByRole("button", { name: "Rename" }));
    await userEvent.type(within(row(1)).getByRole("textbox"), "Studio Mac{Enter}");
    expect(await within(row(1)).findByRole("alert")).toHaveTextContent("A hive's name can't hold that.");
  });

  it("refuses a name another hive shows, counting an unnamed hive's label, before any request", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    fx.setName(STUDIO, "Studio Mac");
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(within(row(2)).getByRole("button", { name: "Rename" }));
    await userEvent.type(within(row(2)).getByRole("textbox"), "studio mac{Enter}");
    expect(within(row(2)).getByRole("alert")).toHaveTextContent("studio is already called “Studio Mac”. Pick another name.");
    await userEvent.clear(within(row(2)).getByRole("textbox"));
    await userEvent.type(within(row(2)).getByRole("textbox"), "MAC{Enter}");
    expect(within(row(2)).getByRole("alert")).toHaveTextContent("mac is already called “mac”. Pick another name.");
    expect(fx.api(LAPTOP).setBackendName).not.toHaveBeenCalled();
  });

  it("greys Rename while the hive can't be reached", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    fx.setReach(STUDIO, "unreachable");
    render(<BackendPanel page={NAMED} />);
    const rename = within(row(1)).getByRole("button", { name: "Rename" });
    expect(rename).toBeDisabled();
    expect(rename).toHaveAttribute("title", "Can't reach Studio Mac.");
  });

  it("says why an unreachable hive may not answer, with Open it to its own page, but only for another hive", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    fx.setReach(STUDIO, "unreachable");
    fx.setReach(LAPTOP, "ok", "v0.4.0");
    render(<BackendPanel page={NAMED} />);
    const why = /It may be off, off your tailnet.*Its cards show as they were\./;
    expect(within(row(1)).queryByText(why)).toBeNull();
    const whyButton = within(row(1)).getByRole("button", { name: "Why?" });
    expect(whyButton).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(whyButton);
    const paragraph = within(row(1)).getByText(why);
    expect(whyButton).toHaveAttribute("aria-expanded", "true");
    expect(whyButton).toHaveAttribute("aria-controls", paragraph.id);
    await userEvent.click(whyButton);
    expect(within(row(1)).queryByText(why)).toBeNull();
    expect(whyButton).toHaveAttribute("aria-expanded", "false");
    expect(within(row(2)).queryByRole("button", { name: "Why?" })).toBeNull();
    expect(within(row(0)).queryByRole("button", { name: "Why?" })).toBeNull();
    const open = within(row(1)).getByRole("link", { name: "Open it" });
    expect(open).toHaveAttribute("href", STUDIO.origin);
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
    expect(row(1)).toHaveTextContent("Can't be reached");
    expect(within(row(2)).queryByText(why)).toBeNull();
    expect(within(row(2)).queryByRole("link", { name: "Open it" })).toBeNull();
    expect(within(row(0)).queryByRole("link", { name: "Open it" })).toBeNull();
  });

  it("leaves out the reasons and Open it for an unreachable hive that's updating, and for the page's own hive", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    fx.setReach(MAC, "unreachable");
    act(() => markUpdating(STUDIO, "t0"));
    render(<BackendPanel page={NAMED} />);
    expect(screen.queryByText(/It may be off, off your tailnet/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Open it" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Why?" })).toBeNull();
  });

  it("moves a hive with the keys and keeps the order in this browser", async () => {
    installBackends([MAC, STUDIO]);
    render(<BackendPanel page={NAMED} />);
    within(row(1)).getByRole("button", { name: "Move studio" }).focus();
    await userEvent.keyboard(" {ArrowUp} ");
    expect(row(0)).toHaveTextContent("studio");
    expect(JSON.parse(localStorage.getItem(ORDER_KEY)!)).toEqual([STUDIO.name, MAC.name]);
  });
});

const INFO: UpdateInfo = {
  version: "v0.1.0-12-gabc1234",
  startedAt: "2026-12-20T10:00:00.000Z",
  behind: 2,
  refusal: null,
  running: { turns: 2, landings: 0 },
  last: null,
};

describe("BackendPanel Update", () => {
  it("shows the version with how far behind, and the last update", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    vi.spyOn(api, "updateInfo").mockResolvedValue({ ...INFO, behind: 1 });
    fx.api(STUDIO).updateInfo.mockResolvedValue({
      ...INFO,
      behind: 0,
      last: { at: new Date(2026, 11, 20, 14, 2).toISOString(), outcome: "updated", from: "v0.1.0-8-gab12cd3" },
    });
    fx.api(LAPTOP).updateInfo.mockResolvedValue({
      ...INFO,
      behind: null,
      last: { at: new Date(2026, 11, 20, 14, 2).toISOString(), outcome: "refused", from: "v1", reason: "It was dirty." },
    });
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    await vi.waitFor(() => expect(rows[0]).toHaveTextContent("v0.1.0-12-gabc1234 · 1 commit behind origin's main"));
    await vi.waitFor(() => expect(rows[1]).toHaveTextContent("Up to date"));
    expect(rows[1]).toHaveTextContent("Updated at 14:02, from v0.1.0-8-gab12cd3.");
    await vi.waitFor(() => expect(rows[2]).toHaveTextContent("Can't tell how far behind"));
    expect(rows[2]).toHaveTextContent("Update at 14:02 refused: It was dirty.");
  });

  it("greys Update with the refusal, with can't reach, and on a hive from before Update", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    vi.spyOn(api, "updateInfo").mockResolvedValue({ ...INFO, refusal: "The hive's checkout has uncommitted changes." });
    fx.api(STUDIO).updateInfo.mockRejectedValue(new HttpError("Not found", 404));
    fx.api(LAPTOP).updateInfo.mockResolvedValue(INFO);
    fx.setReach(LAPTOP, "unreachable");
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    const update = (i: number) => within(rows[i]!).getByRole("button", { name: "Update" });
    await vi.waitFor(() => expect(update(0)).toHaveAttribute("title", "The hive's checkout has uncommitted changes."));
    expect(update(0)).toBeDisabled();
    // The row says why, not only the button's title.
    expect(rows[0]).toHaveTextContent("The hive's checkout has uncommitted changes.");
    await vi.waitFor(() =>
      expect(update(1)).toHaveAttribute("title", "studio runs a version from before Update. Update it from its terminal once."),
    );
    expect(update(1)).toBeDisabled();
    expect(update(2)).toHaveAttribute("title", "Can't reach laptop.");
    expect(update(2)).toBeDisabled();
  });

  it("says Up to date once, with Already runs origin's main as the button's reason", async () => {
    installBackends([MAC, STUDIO]);
    vi.spyOn(api, "updateInfo").mockResolvedValue({ ...INFO, behind: 0, refusal: "Already runs origin's main." });
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    const update = within(rows[0]!).getByRole("button", { name: "Update" });
    await vi.waitFor(() => expect(update).toHaveAttribute("title", "Already runs origin's main."));
    expect(update).toBeDisabled();
    expect(rows[0]).toHaveTextContent("Up to date");
    expect(rows[0]).not.toHaveTextContent("Already runs origin's main.");
  });

  it("has Update on the localhost page's hive too", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(devices());
    vi.spyOn(api, "updateInfo").mockResolvedValue(INFO);
    render(<BackendPanel page={LOCAL} />);
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Update" })).toBeEnabled());
  });

  it("re-reads the info, asks with the counts, and Cancel and Esc close the question", async () => {
    installBackends([MAC, STUDIO]);
    const read = vi.spyOn(api, "updateInfo").mockResolvedValue(INFO);
    render(<BackendPanel page={NAMED} />);
    await vi.waitFor(() => expect(screen.getAllByRole("button", { name: "Update" })[0]).toBeEnabled());
    read.mockResolvedValue({ ...INFO, running: { turns: 1, landings: 1 } });
    await userEvent.click(screen.getAllByRole("button", { name: "Update" })[0]!);
    const confirm = await screen.findByRole("group", { name: "Confirm Update" });
    expect(confirm).toHaveAttribute("data-takes-escape");
    expect(confirm).toHaveTextContent("Update mac? 1 turn is running there");
    expect(confirm).toHaveTextContent("A card landing on main is undone");
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Confirm Update" })).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: "Update" })[0]!);
    await screen.findByRole("group", { name: "Confirm Update" });
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Confirm Update" })).toBeNull();
  });

  it("posts on confirm and reads Updating… with Update and Rename greyed", async () => {
    installBackends([MAC, STUDIO]);
    vi.spyOn(api, "updateInfo").mockResolvedValue(INFO);
    const post = vi.spyOn(api, "startUpdate").mockResolvedValue({ startedAt: INFO.startedAt });
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    await vi.waitFor(() => expect(within(rows[0]!).getByRole("button", { name: "Update" })).toBeEnabled());
    await userEvent.click(within(rows[0]!).getByRole("button", { name: "Update" }));
    const confirm = await screen.findByRole("group", { name: "Confirm Update" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Update" }));
    expect(post).toHaveBeenCalled();
    await vi.waitFor(() => expect(rows[0]).toHaveTextContent("Updating…"));
    expect(within(rows[0]!).getByRole("button", { name: "Update" })).toBeDisabled();
    expect(within(rows[0]!).getByRole("button", { name: "Rename" })).toBeDisabled();
    expect(screen.queryByRole("group", { name: "Confirm Update" })).toBeNull();
  });

  it("shows a 409's words and opens no question", async () => {
    installBackends([MAC, STUDIO]);
    const read = vi.spyOn(api, "updateInfo").mockResolvedValue(INFO);
    const post = vi.spyOn(api, "startUpdate").mockRejectedValue(new HttpError("Already updating.", 409));
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    await vi.waitFor(() => expect(within(rows[0]!).getByRole("button", { name: "Update" })).toBeEnabled());
    // The press's own re-read refuses.
    read.mockResolvedValue({ ...INFO, refusal: "Already runs origin's main." });
    await userEvent.click(within(rows[0]!).getByRole("button", { name: "Update" }));
    expect(await within(rows[0]!).findByRole("alert")).toHaveTextContent("Already runs origin's main.");
    expect(screen.queryByRole("group", { name: "Confirm Update" })).toBeNull();
    expect(post).not.toHaveBeenCalled();
    // The POST refuses.
    read.mockResolvedValue(INFO);
    await userEvent.click(within(rows[0]!).getByRole("button", { name: "Update" }));
    await userEvent.click(within(await screen.findByRole("group", { name: "Confirm Update" })).getByRole("button", { name: "Update" }));
    expect(await within(rows[0]!).findByRole("alert")).toHaveTextContent("Already updating.");
    expect(screen.queryByRole("group", { name: "Confirm Update" })).toBeNull();
  });
});
