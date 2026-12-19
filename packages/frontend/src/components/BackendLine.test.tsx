import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_VERSION } from "@hive/shared";

const state = vi.hoisted(() => ({
  backend: { kind: "own" } as { kind: "own" } | { kind: "other"; name: string; origin: string },
  reach: { reach: "ok", version: null } as { reach: "checking" | "ok" | "unreachable"; version: string | null },
  switchBackend: vi.fn(),
}));
vi.mock("../api/backend", async () => ({
  ...(await vi.importActual<typeof import("../api/backend")>("../api/backend")),
  get BACKEND() {
    return state.backend;
  },
  switchBackend: state.switchBackend,
}));
vi.mock("./backendReach", () => ({ useBackendReach: () => state.reach }));

import { BackendLine } from "./BackendLine";

const OTHER = { kind: "other", name: "studio.tail4a2b.ts.net", origin: "https://studio.tail4a2b.ts.net:4327" } as const;

afterEach(() => {
  state.backend = { kind: "own" };
  state.reach = { reach: "ok", version: null };
  state.switchBackend.mockClear();
});

describe("BackendLine", () => {
  it("shows nothing for the page's own backend, while checking, or when ok on the same version", () => {
    state.reach = { reach: "unreachable", version: null };
    const own = render(<BackendLine />);
    expect(own.container).toBeEmptyDOMElement();
    own.unmount();
    state.backend = OTHER;
    for (const reach of [
      { reach: "checking", version: null },
      { reach: "ok", version: null },
      { reach: "ok", version: APP_VERSION },
    ] as const) {
      state.reach = reach;
      const { container, unmount } = render(<BackendLine />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it("names the address when unreachable, with the second line, Open it and Use this page's own backend", async () => {
    state.backend = OTHER;
    state.reach = { reach: "unreachable", version: null };
    render(<BackendLine />);
    expect(screen.getByText("Can't reach the backend at studio.tail4a2b.ts.net.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "It may be off, off your tailnet, on a version from before this one, or using a certificate this device doesn't trust.",
      ),
    ).toBeInTheDocument();
    const open = screen.getByRole("link", { name: "Open it" });
    expect(open).toHaveAttribute("href", "https://studio.tail4a2b.ts.net:4327");
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", expect.stringContaining("noopener"));
    await userEvent.click(screen.getByRole("button", { name: "Use this page's own backend" }));
    expect(state.switchBackend).toHaveBeenCalledWith(null);
  });

  it("shows both versions when the backend runs another one", async () => {
    state.backend = OTHER;
    state.reach = { reach: "ok", version: "v9.9.9-1-gabc" };
    render(<BackendLine />);
    expect(
      screen.getByText(
        `The backend at studio.tail4a2b.ts.net runs v9.9.9-1-gabc, and this page ${APP_VERSION}. Some things may not work until both run the same version.`,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Use this page's own backend" }));
    expect(state.switchBackend).toHaveBeenCalledWith(null);
  });
});
