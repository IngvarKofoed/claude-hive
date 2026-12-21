import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { APP_VERSION } from "@hive/shared";
import { ORDER_KEY } from "../api/backend";
import { installBackends, LAPTOP, MAC, STUDIO } from "./backendFixtures";
import { markUpdating, resetHiveUpdatesForTest } from "./hiveUpdates";
import { OfflineIcon } from "./OfflineIcon";

function show() {
  return render(
    <MemoryRouter>
      <OfflineIcon />
    </MemoryRouter>,
  );
}

afterEach(resetHiveUpdatesForTest);

describe("OfflineIcon", () => {
  it("draws nothing, not even its status region, with only the page's own backend", () => {
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows one link to Settings → Hives for an unreachable backend, inside a status region", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    show();
    const link = screen.getByRole("link", {
      name: "Can't reach studio. Open Settings → Hives",
    });
    expect(link).toHaveAttribute("href", "/settings#hives");
    expect(link).toHaveAttribute(
      "title",
      "Can't reach studio. Open Settings → Hives",
    );
    expect(screen.getByRole("status")).toContainElement(link);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps an empty status region while every backend is up", () => {
    installBackends([MAC, STUDIO]);
    show();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("names every hive that is down in one link, in the hives' order, with no visible text but the hidden words", () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    localStorage.setItem(
      ORDER_KEY,
      JSON.stringify([LAPTOP.name, MAC.name, STUDIO.name]),
    );
    fx.setReach(STUDIO, "unreachable");
    fx.setReach(LAPTOP, "unreachable");
    show();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute(
      "aria-label",
      "Can't reach laptop and studio. Open Settings → Hives",
    );
    expect(links[0]).toHaveAttribute(
      "title",
      "Can't reach laptop and studio. Open Settings → Hives",
    );
    expect(links[0]!.textContent).toBe("Can't reach laptop and studio");
  });

  it("names a hive by its name", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    fx.setReach(STUDIO, "unreachable");
    show();
    expect(
      screen.getByRole("link", {
        name: "Can't reach Studio Mac. Open Settings → Hives",
      }),
    ).toBeInTheDocument();
  });

  it("shows no icon while checking or when the backend answers, on any version, and drops it when it's back", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "checking");
    show();
    expect(screen.queryByRole("link")).toBeNull();
    fx.setReach(STUDIO, "ok", APP_VERSION);
    expect(screen.queryByRole("link")).toBeNull();
    fx.setReach(STUDIO, "ok", "v0.0.1");
    expect(screen.queryByRole("link")).toBeNull();
    fx.setReach(STUDIO, "unreachable");
    expect(screen.getByRole("link")).toBeInTheDocument();
    fx.setReach(STUDIO, "ok", APP_VERSION);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows no icon for a backend that is updating", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    show();
    act(() => markUpdating(STUDIO, "t0"));
    expect(screen.queryByRole("link")).toBeNull();
  });
});
