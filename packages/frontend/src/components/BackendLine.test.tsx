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

  it("draws nothing for an unreachable backend: OfflineChips shows it in the bar", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Can't reach/)).toBeNull();
  });

  it("names a hive by its name, not its label, in the version row", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    fx.setReach(STUDIO, "ok", "v0.0.1");
    show();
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
    fx.setReach(LAPTOP, "ok", "v0.0.2");
    fx.setReach(STUDIO, "ok", "v0.0.1");
    fx.setReach(MAC, "ok", APP_VERSION);
    show();
    const rows = [...document.querySelectorAll("[role=alert], [role=status]")].map((r) => r.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/^studio runs v0\.0\.1/);
    expect(rows[1]).toMatch(/^laptop runs v0\.0\.2/);
  });
});
