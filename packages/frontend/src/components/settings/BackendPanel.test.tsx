import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevicesInfo } from "@hive/shared";

// BACKEND is read once at load, so a test that needs another backend sets it here before it renders.
const state = vi.hoisted(() => ({
  backend: { kind: "own" } as { kind: "own" } | { kind: "other"; name: string; origin: string },
  switchBackend: vi.fn(),
}));
vi.mock("../../api/backend", async () => ({
  ...(await vi.importActual<typeof import("../../api/backend")>("../../api/backend")),
  get BACKEND() {
    return state.backend;
  },
  switchBackend: state.switchBackend,
}));

import { api } from "../../api/client";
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

beforeEach(() => state.switchBackend.mockClear());
afterEach(() => {
  state.backend = { kind: "own" };
  vi.restoreAllMocks();
});

describe("BackendPanel on a page that can't point elsewhere", () => {
  it("has no field, and links the Tailscale address from GET /api/devices", async () => {
    vi.spyOn(api, "devices").mockResolvedValue(devices("https://100.64.0.1:4327", "https://mac.tail4a2b.ts.net:4327"));
    render(<BackendPanel page={LOCAL} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    const link = await screen.findByRole("link", { name: "https://mac.tail4a2b.ts.net:4327" });
    expect(link).toHaveAttribute("href", "https://mac.tail4a2b.ts.net:4327");
    expect(screen.getByText(/This page always talks to the backend that served it\. To use another backend, open the hive at/)).toBeInTheDocument();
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

describe("BackendPanel on a page opened at a name", () => {
  const field = () => screen.getByRole("textbox", { name: "Tailscale name" });

  it("has the field with its placeholder and the note naming the page's host", () => {
    render(<BackendPanel page={NAMED} />);
    expect(field()).toHaveAttribute("placeholder", "studio, or studio.tail4a2b.ts.net");
    expect(screen.getByText("Empty: the backend that served this page, mac.tail4a2b.ts.net.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use this page's own backend" })).toBeNull();
  });

  it("shows the reason for an invalid name and stores nothing", async () => {
    render(<BackendPanel page={NAMED} />);
    await userEvent.type(field(), "studio.other.ts.net");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Give a machine on this tailnet: studio, or studio.tail4a2b.ts.net.");
    expect(state.switchBackend).not.toHaveBeenCalled();
  });

  it("switches to a valid name, completed with the page's suffix, and Enter saves", async () => {
    render(<BackendPanel page={NAMED} />);
    await userEvent.type(field(), "Studio{Enter}");
    expect(state.switchBackend).toHaveBeenCalledWith("studio.tail4a2b.ts.net");
  });

  it("switches to the own backend for an empty field or the page's own name", async () => {
    render(<BackendPanel page={NAMED} />);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(state.switchBackend).toHaveBeenLastCalledWith(null);
    await userEvent.type(field(), "mac");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(state.switchBackend).toHaveBeenLastCalledWith(null);
    expect(state.switchBackend).toHaveBeenCalledTimes(2);
  });

  it("starts with the other backend's name and offers Use this page's own backend beside Save", async () => {
    state.backend = { kind: "other", name: "studio.tail4a2b.ts.net", origin: "https://studio.tail4a2b.ts.net:4327" };
    render(<BackendPanel page={NAMED} />);
    expect(field()).toHaveValue("studio.tail4a2b.ts.net");
    await userEvent.click(screen.getByRole("button", { name: "Use this page's own backend" }));
    expect(state.switchBackend).toHaveBeenCalledWith(null);
  });
});
