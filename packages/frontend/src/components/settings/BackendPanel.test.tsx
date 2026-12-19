import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevicesInfo } from "@hive/shared";

const state = vi.hoisted(() => ({ saveBackends: vi.fn() }));
vi.mock("../../api/backend", async () => ({
  ...(await vi.importActual<typeof import("../../api/backend")>("../../api/backend")),
  saveBackends: state.saveBackends,
}));

import { api } from "../../api/client";
import { installBackends, LAPTOP, MAC, STUDIO } from "../backendFixtures";
import { BackendPanel } from "./BackendPanel";

const NAMED = { protocol: "https:", hostname: "mac.tail4a2b.ts.net", port: "4327" };
const LOCAL = { protocol: "http:", hostname: "localhost", port: "4327" };
const devices = (...urls: string[]): DevicesInfo => ({
  addresses: urls.map((url) => ({ url })),
  certificate: null,
  certificateProblem: null,
  listenProblems: [],
  tailscaleCertificate: null,
  tailscaleCertificateProblem: null,
});

beforeEach(() => state.saveBackends.mockClear());
afterEach(() => vi.restoreAllMocks());

describe("BackendPanel on a page that can't list others", () => {
  it("has no field or list, and names the Tailscale address from GET /api/devices", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(devices("https://100.64.0.1:4327", "https://mac.tail4a2b.ts.net:4327"));
    render(<BackendPanel page={LOCAL} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    const link = await screen.findByRole("link", { name: "https://mac.tail4a2b.ts.net:4327" });
    expect(link).toHaveAttribute("href", "https://mac.tail4a2b.ts.net:4327");
    expect(
      screen.getByText(/This page shows only this Mac's hive\. To see every backend, open the hive at/),
    ).toBeInTheDocument();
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
  it("lists the page's own first, with no Remove, and the field with its placeholder", () => {
    installBackends([MAC]);
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("mac.tail4a2b.ts.net");
    expect(rows[0]).toHaveTextContent("This page's own backend");
    expect(within(rows[0]!).queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "studio, or studio.tail4a2b.ts.net");
  });

  it("lists the others with their reach and Remove, which saves the list without them", async () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    fx.setReach(STUDIO, "ok", "v0.4.0-1-gabc");
    fx.setReach(LAPTOP, "unreachable");
    render(<BackendPanel page={NAMED} />);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("This page's own backend"),
      expect.stringContaining("Answers · v0.4.0-1-gabc"),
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
    expect(screen.getByRole("alert")).toHaveTextContent("That's this page's own backend");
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
