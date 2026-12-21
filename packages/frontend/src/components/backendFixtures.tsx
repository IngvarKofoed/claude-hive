// A test helper for pages over several backends (docs/specs/2026-12-19-several-backends-in-one-page.md): it swaps the
// page's list for two or three backends, gives each other backend its own spied API object, and drives each backend's
// stream (an event, an open, an error) and reach, so every two-backend test is written the same way. Importing it
// registers an afterEach that puts the page's own single backend back.
//
//   const fx = installBackends();             // mac (own) and studio
//   fx.api(STUDIO).forYou.mockResolvedValue({ items: [...] });
//   vi.spyOn(api, "forYou").mockResolvedValue(...);   // the page's own, as in any test
//   fx.emit(STUDIO, { type: "card.updated", ... });
//   fx.setReach(STUDIO, "unreachable");
//   fx.setName(STUDIO, "Studio Mac");          // what the hive says its name is
import { act } from "@testing-library/react";
import { afterEach, vi, type MockInstance } from "vitest";
import type { HiveEvent } from "@hive/shared";
import { BACKENDS, ORDER_KEY, type Backend } from "../api/backend";
import { apiFor, type Api } from "../api/client";
import { emitDown, emitEvent, emitOpen } from "../api/events";
import { NAMES_KEY, resetBackendNamesForTest, setBackendInfoForTest } from "./backendNames";
import { resetOrderForTest } from "./backendOrder";
import { resetReachForTest, setReachForTest, type Reach } from "./backendReach";

const TAILNET = "tail4a2b.ts.net";
const PORT = "4327";

function other(label: string): Backend {
  const name = `${label}.${TAILNET}`;
  const origin = `https://${name}:${PORT}`;
  return { label, name, origin, base: `${origin}/api`, own: false };
}

/** The page's own backend, at its Tailscale name. */
export const MAC: Backend = {
  label: "mac",
  name: `mac.${TAILNET}`,
  origin: `https://mac.${TAILNET}:${PORT}`,
  base: "/api",
  own: true,
};
export const STUDIO: Backend = other("studio");
export const LAPTOP: Backend = other("laptop");

/** Each method of an Api object, spied, as `vi.spyOn` gives it. */
export type SpiedApi = {
  [K in keyof Api]: Api[K] extends (...args: infer A) => infer R ? MockInstance<(...args: A) => R> & Api[K] : Api[K];
};

export interface BackendsFixture {
  backends: Backend[];
  /** Another backend's API object, every method spied and rejecting until stubbed. The page's own is `api` itself. */
  api: (backend: Backend) => SpiedApi;
  /** An event on a backend's stream, inside act. */
  emit: (backend: Backend, event: HiveEvent) => void;
  /** A backend's stream (re)connects, inside act. */
  open: (backend: Backend) => void;
  /** A backend's stream reports an error, inside act. */
  down: (backend: Backend) => void;
  /** Fix a backend's reach, inside act. Every backend starts ok. */
  setReach: (backend: Backend, reach: Reach, version?: string | null) => void;
  /** What a hive says its name is, inside act; null for none. Its reads leave it be, its `backend.updated` changes it. */
  setName: (backend: Backend, name: string | null) => void;
}

/** The methods that build a URL and call nothing, left as they are. */
const URL_BUILDERS = new Set(["imageUrl", "mockupHref", "mockupPageHref", "scratchHref"]);

const original = BACKENDS.slice();
let spies: MockInstance[] = [];

/** Put the page's own single backend back, as it was at load. */
export function restoreBackends() {
  for (const spy of spies) spy.mockRestore();
  spies = [];
  BACKENDS.splice(0, BACKENDS.length, ...original);
  resetReachForTest();
  localStorage.removeItem(NAMES_KEY);
  localStorage.removeItem(ORDER_KEY);
  resetBackendNamesForTest();
  resetOrderForTest();
}

afterEach(restoreBackends);

/**
 * Use `list` as the page's backends for this test, its first the page's own. Call it before rendering, in the test or
 * its beforeEach.
 */
export function installBackends(list: Backend[] = [MAC, STUDIO]): BackendsFixture {
  restoreBackends();
  BACKENDS.splice(0, BACKENDS.length, ...list);
  for (const backend of list) setReachForTest(backend, { reach: "ok", version: null });
  for (const backend of list) {
    if (backend.own) continue;
    const target = apiFor(backend) as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(target)) {
      if (typeof value !== "function" || URL_BUILDERS.has(key)) continue;
      const spy = vi
        .spyOn(target as Record<string, (...args: unknown[]) => unknown>, key)
        .mockRejectedValue(new Error(`${backend.label}: api.${key} isn't stubbed`));
      spies.push(spy as unknown as MockInstance);
    }
    // Every hive answers its name read, unnamed, so a test that doesn't care logs no rejection.
    (apiFor(backend) as unknown as SpiedApi).backendInfo.mockResolvedValue({ name: null, label: backend.label });
  }
  return {
    backends: list,
    api: (backend) => apiFor(backend) as unknown as SpiedApi,
    emit: (backend, event) => act(() => emitEvent(backend, event)),
    open: (backend) => act(() => emitOpen(backend)),
    down: (backend) => act(() => emitDown(backend)),
    setReach: (backend, reach, version = null) => act(() => setReachForTest(backend, { reach, version })),
    setName: (backend, name) => act(() => setBackendInfoForTest(backend, { name, label: backend.label })),
  };
}
