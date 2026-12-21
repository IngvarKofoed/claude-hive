import { render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { api, apiFor } from "../api/client";
import { installBackends, MAC, STUDIO } from "./backendFixtures";
import { BackendScope, listWords, useBackend } from "./backendScope";
import { useClient } from "./device";

const inScope = (backend: typeof STUDIO) => ({ children }: { children: ReactNode }) => (
  <BackendScope backend={backend}>{children}</BackendScope>
);

describe("useBackend", () => {
  it("is the page's own backend outside any scope, with the exported api and unnamed paths", () => {
    const { result } = renderHook(() => useBackend());
    expect(result.current.backend.own).toBe(true);
    expect(result.current.api).toBe(api);
    expect(result.current.path("/cards/c1")).toBe("/cards/c1");
    expect(result.current.reach).toBe("ok");
    expect(result.current.cantReach).toBeNull();
  });

  it("names the machine in paths when the backend has a label", () => {
    installBackends([MAC, STUDIO]);
    expect(renderHook(() => useBackend()).result.current.path("/cards/c1")).toBe("/on/mac/cards/c1");
    const studio = renderHook(() => useBackend(), { wrapper: inScope(STUDIO) }).result.current;
    expect(studio.backend).toBe(STUDIO);
    expect(studio.api).toBe(apiFor(STUDIO));
    expect(studio.path("/projects/p1/chat")).toBe("/on/studio/projects/p1/chat");
  });

  it("says Can't reach <machine>. while its backend can't be reached", () => {
    const fx = installBackends([MAC, STUDIO]);
    const { result } = renderHook(() => useBackend(), { wrapper: inScope(STUDIO) });
    expect(result.current.cantReach).toBeNull();
    fx.setReach(STUDIO, "unreachable");
    expect(result.current.reach).toBe("unreachable");
    expect(result.current.cantReach).toBe("Can't reach studio.");
    fx.setReach(STUDIO, "ok");
    expect(result.current.cantReach).toBeNull();
  });

  it("names the hive by its name, the label after it when another hive shows the same", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setName(STUDIO, "Studio Mac");
    fx.setReach(STUDIO, "unreachable");
    const { result } = renderHook(() => useBackend(), { wrapper: inScope(STUDIO) });
    expect(result.current.machine).toBe("Studio Mac");
    expect(result.current.cantReach).toBe("Can't reach Studio Mac.");
    expect(result.current.path("/cards/c1")).toBe("/on/studio/cards/c1");
    fx.setName(MAC, "studio mac");
    expect(result.current.cantReach).toBe("Can't reach Studio Mac (studio).");
  });
});

describe("BackendScope", () => {
  it("has no element of its own as a page's scope, and never goes inert", () => {
    const fx = installBackends([MAC, STUDIO]);
    fx.setReach(STUDIO, "unreachable");
    const { container } = render(
      <BackendScope backend={STUDIO}>
        <button>Send</button>
      </BackendScope>,
    );
    expect(container.firstElementChild?.tagName).toBe("BUTTON");
    expect(container.querySelector("[inert]")).toBeNull();
  });

  it("wraps a row in one element that goes inert and data-unreachable while its backend can't be reached", () => {
    const fx = installBackends([MAC, STUDIO]);
    const { container } = render(
      <ul>
        <BackendScope backend={STUDIO} rows as="li">
          <span>flux</span>
        </BackendScope>
      </ul>,
    );
    const row = container.querySelector("li")!;
    expect(row.hasAttribute("inert")).toBe(false);
    expect(row.hasAttribute("data-unreachable")).toBe(false);
    fx.setReach(STUDIO, "unreachable");
    expect(row.hasAttribute("inert")).toBe(true);
    expect(row.hasAttribute("data-unreachable")).toBe(true);
    expect(screen.getByText("flux").parentElement).toBe(row);
  });

  it("makes useClient() a device inside another backend's scope", () => {
    installBackends([MAC, STUDIO]);
    expect(renderHook(() => useClient()).result.current.kind).toBe("mac");
    expect(renderHook(() => useClient(), { wrapper: inScope(STUDIO) }).result.current.kind).toBe("device");
    expect(renderHook(() => useClient(), { wrapper: inScope(MAC) }).result.current.kind).toBe("mac");
  });
});

describe("listWords", () => {
  it("joins names in words", () => {
    expect(listWords([])).toBe("");
    expect(listWords(["Mac"])).toBe("Mac");
    expect(listWords(["Mac", "studio"])).toBe("Mac and studio");
    expect(listWords(["Mac", "studio", "lab"])).toBe("Mac, studio and lab");
  });
});
