import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { BackendScope } from "./backendScope";
import { MAC, STUDIO, installBackends } from "./backendFixtures";
import { DeviceProvider, useClient } from "./device";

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

  it("is a device from the first render at a Tailscale name, without reading /api/device", () => {
    const read = vi.spyOn(api, "device").mockReturnValue(new Promise(() => {}));
    render(
      <DeviceProvider page={{ protocol: "https:", hostname: "mac.tail4a2b.ts.net" }}>
        <Who />
      </DeviceProvider>,
    );
    expect(screen.getByText("device")).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });

  it("reads only the page's own backend, and is a device inside another backend's scope", async () => {
    installBackends([MAC, STUDIO]);
    vi.spyOn(api, "device").mockResolvedValue({ kind: "mac" });
    render(
      <DeviceProvider>
        <Who />
        <BackendScope backend={STUDIO}>
          <Who />
        </BackendScope>
      </DeviceProvider>,
    );
    expect(await screen.findByText("mac")).toBeInTheDocument();
    expect(screen.getByText("device")).toBeInTheDocument();
  });
});
