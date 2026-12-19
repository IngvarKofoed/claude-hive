// Whether the backend the page points at answers, and which version it runs (docs/specs/2026-12-19-the-page-talks-to-a-backend-at-any-addre.md,
// The line under the header). It runs only while `BACKEND` is `other`: reads `GET /api/health` at load and on every
// stream open, with a 10 s abort. Unreachable means the last health read got no answer, or the stream hasn't been open
// for 10 s (the clock runs from load until the first open, and from each stream error until the next open). A request
// that fails without an answer only starts a health read. An HTTP error status is an answer.
import { useSyncExternalStore } from "react";
import { BACKEND } from "../api/backend";
import { api, HttpError, onRequestFailed } from "../api/client";
import { onStreamDown, onStreamOpen } from "../api/events";

export interface BackendReach {
  reach: "checking" | "ok" | "unreachable";
  version: string | null;
}

/** How long a health read may take, and how long the stream may stay closed, before the backend reads as unreachable. */
export const REACH_TIMEOUT_MS = 10_000;

const OWN: BackendReach = { reach: "ok", version: null };

let state: BackendReach = BACKEND.kind === "other" ? { reach: "checking", version: null } : OWN;
const listeners = new Set<() => void>();

let answered = false;
let version: string | null = null;
let healthFailed = false;
let streamDead = false;
let inFlight = false;
let downTimer: ReturnType<typeof setTimeout> | null = null;

function publish() {
  const reach = healthFailed || streamDead ? "unreachable" : answered ? "ok" : "checking";
  if (state.reach === reach && state.version === version) return;
  state = { reach, version };
  for (const listener of listeners) listener();
}

function readHealth() {
  if (inFlight) return;
  inFlight = true;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REACH_TIMEOUT_MS);
  api
    .health(abort.signal)
    .then((health) => {
      answered = true;
      healthFailed = false;
      version = health.version;
    })
    .catch((err: unknown) => {
      if (err instanceof HttpError) {
        // An error status is an answer, with no version in it.
        answered = true;
        healthFailed = false;
      } else healthFailed = true;
    })
    .finally(() => {
      clearTimeout(timer);
      inFlight = false;
      publish();
    });
}

function startClock() {
  if (downTimer || streamDead) return;
  downTimer = setTimeout(() => {
    downTimer = null;
    streamDead = true;
    publish();
  }, REACH_TIMEOUT_MS);
}

function start() {
  startClock();
  onStreamOpen(() => {
    if (downTimer) clearTimeout(downTimer);
    downTimer = null;
    streamDead = false;
    publish();
    readHealth();
  });
  onStreamDown(startClock);
  onRequestFailed(readHealth);
  readHealth();
}

if (BACKEND.kind === "other") start();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The reach and version of the backend the page points at; always ok, with no version, for the page's own. */
export function useBackendReach(): BackendReach {
  return useSyncExternalStore(subscribe, () => state);
}
