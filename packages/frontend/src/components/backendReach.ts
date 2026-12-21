// Whether each backend answers, and which version it runs (docs/specs/2026-12-19-several-backends-in-one-page.md, Reach
// and version). The checks run for every backend while the page has more than one, and not at all for a page with only
// its own. Each reads `GET /api/health` at its first use and on every stream open, with a 10 s abort. A backend is
// unreachable when its last health read got no answer, or its stream hasn't been open for 10 s (the clock runs from the
// first use until the first open, and from each stream error until the next open). A request to it that fails without
// an answer only starts a health read. An HTTP error status is an answer.
import { useSyncExternalStore } from "react";
import { BACKENDS, type Backend } from "../api/backend";
import { apiFor, HttpError, onRequestFailed } from "../api/client";
import { onStreamDown, onStreamOpen } from "../api/events";
import { orderedBackends, useOrderedBackends } from "./backendOrder";

export type Reach = "checking" | "ok" | "unreachable";

export interface BackendReach {
  reach: Reach;
  version: string | null;
}

/** How long a health read may take, and how long the stream may stay closed, before the backend reads as unreachable. */
export const REACH_TIMEOUT_MS = 10_000;

const OK: BackendReach = { reach: "ok", version: null };
const CHECKING: BackendReach = { reach: "checking", version: null };

interface Check {
  backend: Backend;
  state: BackendReach;
  answered: boolean;
  version: string | null;
  healthFailed: boolean;
  streamDead: boolean;
  inFlight: boolean;
  downTimer: ReturnType<typeof setTimeout> | null;
  /** A test's fixed state, which no read changes. */
  fixed: boolean;
  offs: (() => void)[];
}

/** Keyed by the backend's base. */
const checks = new Map<string, Check>();
const listeners = new Set<() => void>();
let failedOff: (() => void) | null = null;

function notify() {
  for (const listener of [...listeners]) listener();
}

function publish(check: Check) {
  if (check.fixed) return;
  const reach = check.healthFailed || check.streamDead ? "unreachable" : check.answered ? "ok" : "checking";
  if (check.state.reach === reach && check.state.version === check.version) return;
  check.state = { reach, version: check.version };
  notify();
}

function readHealth(check: Check) {
  if (check.inFlight) return;
  check.inFlight = true;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REACH_TIMEOUT_MS);
  apiFor(check.backend)
    .health(abort.signal)
    .then((health) => {
      check.answered = true;
      check.healthFailed = false;
      check.version = health.version;
    })
    .catch((err: unknown) => {
      if (err instanceof HttpError) {
        // An error status is an answer, with no version in it.
        check.answered = true;
        check.healthFailed = false;
      } else check.healthFailed = true;
    })
    .finally(() => {
      clearTimeout(timer);
      check.inFlight = false;
      publish(check);
    });
}

function startClock(check: Check) {
  if (check.downTimer || check.streamDead) return;
  check.downTimer = setTimeout(() => {
    check.downTimer = null;
    check.streamDead = true;
    publish(check);
  }, REACH_TIMEOUT_MS);
}

function newCheck(backend: Backend): Check {
  return {
    backend,
    state: { reach: "checking", version: null },
    answered: false,
    version: null,
    healthFailed: false,
    streamDead: false,
    inFlight: false,
    downTimer: null,
    fixed: false,
    offs: [],
  };
}

function checkOf(backend: Backend): Check {
  let check = checks.get(backend.base);
  if (check) return check;
  check = newCheck(backend);
  checks.set(backend.base, check);
  const c = check;
  startClock(c);
  c.offs.push(
    onStreamOpen(() => {
      if (c.downTimer) clearTimeout(c.downTimer);
      c.downTimer = null;
      c.streamDead = false;
      publish(c);
      readHealth(c);
    }, backend),
    onStreamDown(() => startClock(c), backend),
  );
  if (!failedOff) {
    failedOff = onRequestFailed((failed) => {
      const found = checks.get(failed.base);
      if (found) readHealth(found);
    });
  }
  readHealth(c);
  return c;
}

/** Whether the page runs reach checks at all: only with more than one backend. */
function checking(): boolean {
  return BACKENDS.length > 1;
}

/** Start every backend's checks, which a page with several runs from load. */
export function startReachChecks() {
  if (!checking()) return;
  for (const backend of BACKENDS) checkOf(backend);
}

startReachChecks();

function reachOf(backend: Backend): BackendReach {
  if (!checking()) return OK;
  return checks.get(backend.base)?.state ?? CHECKING;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A backend's reach and version; always ok, with no version, for a page with only its own. */
export function useBackendReach(backend: Backend): BackendReach {
  return useSyncExternalStore(subscribe, () => reachOf(backend));
}

let snapshot: { key: string; list: { backend: Backend; reach: BackendReach }[] } | null = null;

function everyReach(): { backend: Backend; reach: BackendReach }[] {
  const list = orderedBackends().map((backend) => ({ backend, reach: reachOf(backend) }));
  const key = list.map((e) => `${e.backend.base} ${e.reach.reach} ${e.reach.version}`).join("\n");
  if (snapshot?.key !== key) snapshot = { key, list };
  return snapshot.list;
}

/**
 * Every backend's reach, in the display order (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md), for
 * BackendLine's version and Updating rows under the header and OfflineChips' chips in its bar
 * (docs/specs/2026-12-21-quieter-can-t-reach-line.md). The order is part of the snapshot's key, so a move re-renders it.
 */
export function useEveryReach(): { backend: Backend; reach: BackendReach }[] {
  useOrderedBackends();
  return useSyncExternalStore(subscribe, everyReach);
}

/** Tests: fix a backend's reach, as the fixtures' `setReach` does. */
export function setReachForTest(backend: Backend, reach: BackendReach) {
  let check = checks.get(backend.base);
  if (!check) {
    check = newCheck(backend);
    checks.set(backend.base, check);
  }
  check.fixed = true;
  check.state = reach;
  notify();
}

/** Tests: forget every check, its timers and listeners. */
export function resetReachForTest() {
  for (const check of checks.values()) {
    if (check.downTimer) clearTimeout(check.downTimer);
    for (const off of check.offs) off();
  }
  checks.clear();
  failedOff?.();
  failedOff = null;
  snapshot = null;
  notify();
}
