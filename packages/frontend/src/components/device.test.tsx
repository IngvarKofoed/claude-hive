import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { DeviceProvider, useClient } from "./device";

const state = vi.hoisted(() => ({ backend: { kind: "own" } as { kind: "own" } | { kind: "other"; name: string; origin: string } }));
vi.mock("../api/backend", async () => ({
  ...(await vi.importActual<typeof import("../api/backend")>("../api/backend")),
  get BACKEND() {
    return state.backend;
  },
}));

function Who() {
  return <p>{useClient().kind}</p>;
}

const app = () => (
  <DeviceProvider>
    <Who />
  </DeviceProvider>
);

afterEach(() => vi.restoreAllMocks());

describe("DeviceProvider", () => {
  it("gives the Mac", async () => {
    vi.spyOn(api, "device").mockResolvedValue({ kind: "mac" });
    render(app());
    expect(await screen.findByText("mac")).toBeInTheDocument();
  });

  it("gives a device", async () => {
    vi.spyOn(api, "device").mockResolvedValue({ kind: "device" });
    render(app());
    expect(await screen.findByText("device")).toBeInTheDocument();
  });

  it("takes a failed read for the Mac", async () => {
    vi.spyOn(api, "device").mockRejectedValue(new Error("down"));
    render(app());
    expect(await screen.findByText("mac")).toBeInTheDocument();
  });

  it("renders nothing while it reads who the page is", () => {
    vi.spyOn(api, "device").mockReturnValue(new Promise(() => {}));
    const { container } = render(app());
    expect(container).toBeEmptyDOMElement();
  });

  it("renders as a device at once while another backend is set, without reading GET /api/device", () => {
    state.backend = { kind: "other", name: "studio.tail4a2b.ts.net", origin: "https://studio.tail4a2b.ts.net" };
    try {
      const read = vi.spyOn(api, "device").mockReturnValue(new Promise(() => {}));
      render(app());
      expect(screen.getByText("device")).toBeInTheDocument();
      expect(read).not.toHaveBeenCalled();
    } finally {
      state.backend = { kind: "own" };
    }
  });
});
