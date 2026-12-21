import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { APP_VERSION } from "@hive/shared";
import { ORDER_KEY } from "../api/backend";
import { installBackends, LAPTOP, MAC, STUDIO } from "./backendFixtures";
import { markUpdating, resetHiveUpdatesForTest } from "./hiveUpdates";
import { OfflineChips } from "./OfflineChips";

function show() {
  return render(
    <MemoryRouter>
      <OfflineChips />
    </MemoryRouter>,
  );
}

afterEach(resetHiveUpdatesForTest);

describe("OfflineChips", () => {
  it("draws nothing, not even its status region, with only the page's own backend", () => {
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a chip for an unreachable backend, linking to Settings → Hives, inside a status region", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    show();
    const chip = screen.getByRole("link", { name: "studio offline. Open Settings → Hives" });
    expect(chip).toHaveAttribute("href", "/settings#hives");
    expect(chip).toHaveTextContent("studio offline");
    expect(chip).toHaveAttribute("title", "Can't reach studio. Open Settings → Hives");
    expect(screen.getByRole("status")).toContainElement(chip);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps an empty status region while every backend is up", () => {
    installBackends([MAC, STUDIO]);
    show();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shows one chip per backend that is down, in the hives' order", () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    localStorage.setItem(ORDER_KEY, JSON.stringify([LAPTOP.name, MAC.name, STUDIO.name]));
    fx.setReach(STUDIO, "unreachable");
    fx.setReach(LAPTOP, "unreachable");
    show();
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["laptop offline", "studio offline"]);
  });

  it("names a hive by its name", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    fx.setReach(STUDIO, "unreachable");
    show();
    expect(screen.getByRole("link", { name: "Studio Mac offline. Open Settings → Hives" })).toHaveTextContent(
      "Studio Mac offline",
    );
  });

  it("shows no chip while checking or when the backend answers, on any version, and drops it when it's back", () => {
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

  it("shows no chip for a backend that is updating", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    show();
    act(() => markUpdating(STUDIO, "t0"));
    expect(screen.queryByRole("link")).toBeNull();
  });
});
