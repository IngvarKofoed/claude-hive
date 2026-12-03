import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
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
});
