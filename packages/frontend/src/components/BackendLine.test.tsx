import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { act } from "@testing-library/react";
import { markUpdating, resetHiveUpdatesForTest } from "./hiveUpdates";
import { APP_VERSION } from "@hive/shared";
import { BackendLine } from "./BackendLine";
import { installBackends, LAPTOP, MAC, STUDIO } from "./backendFixtures";

function show() {
  return render(
    <MemoryRouter>
      <BackendLine />
    </MemoryRouter>,
  );
}

afterEach(resetHiveUpdatesForTest);

describe("BackendLine", () => {
  it("says a hive is updating in place of can't reach, whatever the machine", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    show();
    act(() => markUpdating(STUDIO, "t0"));
    expect(screen.getByRole("status")).toHaveTextContent("Updating studio. It's back in a minute or so.");
    expect(screen.queryByText(/Can't reach studio/)).toBeNull();
  });

  it("says the page reloads when it has only its own backend", () => {
    show();
    act(() => markUpdating(MAC, "t0"));
    expect(screen.getByRole("status")).toHaveTextContent("Updating this hive. The page reloads once it's back.");
  });

  it("shows nothing on a page with only its own backend", () => {
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing while a backend is checked, or answers on the same version", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "checking");
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
    fx.setReach(STUDIO, "ok", APP_VERSION);
    expect(container).toBeEmptyDOMElement();
  });

  it("names an unreachable backend, with the second line, Open it and a link to Settings → Hives", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    show();
    expect(screen.getByRole("alert")).toHaveTextContent("Can't reach studio.");
    expect(screen.getByText(/It may be off, off your tailnet.*Its cards show as they were\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("href", STUDIO.origin);
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings#hives");
    expect(screen.queryByRole("button", { name: "Use this page's own backend" })).toBeNull();
  });

  it("names a hive by its name, not its label", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    fx.setReach(STUDIO, "unreachable");
    show();
    expect(screen.getByRole("alert")).toHaveTextContent("Can't reach Studio Mac.");
    fx.setReach(STUDIO, "ok", "v0.0.1");
    expect(screen.getByRole("status")).toHaveTextContent("Studio Mac runs v0.0.1");
  });

  it("shows both versions when a backend runs another one", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "ok", "v0.0.1");
    show();
    expect(screen.getByRole("status")).toHaveTextContent(
      `studio runs v0.0.1, and this page ${APP_VERSION}. Some things may not work until both run the same version.`,
    );
  });

  it("has one row per backend with a problem, in list order", () => {
    const fx = installBackends([MAC, STUDIO, LAPTOP]);
    fx.setReach(LAPTOP, "unreachable");
    fx.setReach(STUDIO, "ok", "v0.0.1");
    fx.setReach(MAC, "ok", APP_VERSION);
    show();
    const rows = [...document.querySelectorAll("[role=alert], [role=status]")].map((r) => r.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/^studio runs v0\.0\.1/);
    expect(rows[1]).toMatch(/^Can't reach laptop\./);
  });
});
