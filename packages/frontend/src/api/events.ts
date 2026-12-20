import { useEffect, useRef } from "react";
import type { HiveEvent } from "@hive/shared";
import { idleActive, onIdleChange } from "../components/idle";
import { isTouchApp, thisDevice } from "../components/pushDevice";
import { BACKENDS, ownBackend, type Backend } from "./backend";
import { apiFor } from "./client";
import { useScopeBackend } from "./scope";

type Listener = (event: HiveEvent) => void;

/**
 * One backend's stream (docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope): its listeners, its
 * one `EventSource` once anything listens, and what the page last told it about being in front.
 */
interface Stream {
  backend: Backend;
  listeners: Set<Listener>;
  openListeners: Set<() => void>;
  downListeners: Set<() => void>;
  source: EventSource | null;
  open: boolean;
  lastPosted: boolean | null;
}

/** Keyed by the backend's base, which is unique per backend. */
const streams = new Map<string, Stream>();

function streamOf(backend: Backend): Stream {
  let stream = streams.get(backend.base);
  if (!stream) {
    stream = {
      backend,
      listeners: new Set(),
      openListeners: new Set(),
      downListeners: new Set(),
      source: null,
      open: false,
      lastPosted: null,
    };
    streams.set(backend.base, stream);
  }
  return stream;
}

/** This page's id on every backend's stream. Each backend counts the tab as in front from the presence posted under it. */
export const TAB_ID = crypto.randomUUID();

let heartbeat: ReturnType<typeof setInterval> | null = null;
let watching = false;

/** How often an in-front page says so again: the server counts an iPhone app's report for 60 s. */
const PRESENCE_EVERY_MS = 30_000;

/**
 * The page is visible and focused, and either the installed app on a touch device or Chrome's idle detector reads you
 * active and the screen unlocked (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md, Stay quiet and
 * presence). A browser without the detector never counts.
 */
function inFront(): boolean {
  return document.visibilityState === "visible" && document.hasFocus() && (isTouchApp() || idleActive());
}

function postTo(stream: Stream, value: boolean, onlyIfChanged: boolean): Promise<void> {
  if (onlyIfChanged && value === stream.lastPosted) return Promise.resolve();
  stream.lastPosted = value;
  const device = thisDevice()?.id;
  return apiFor(stream.backend)
    .presence({ tab: TAB_ID, inFront: value, ...(device ? { device } : {}) }, value ? undefined : { keepalive: true })
    .then(() => {}, () => {});
}

/**
 * Says where the page stands to every backend whose stream is open, under the device id it has now, and resolves once
 * each post has answered. The Mac app calls it right after it gets its id, so the backend knows which stream is the
 * app's before its first test notification (docs/specs/2026-12-20-claude-hive-as-a-mac-app-with-native-not.md).
 */
export function reportPresence(): Promise<void> {
  const value = inFront();
  const posts = [...streams.values()].filter((s) => s.source && s.open).map((s) => postTo(s, value, false));
  return Promise.all(posts).then(() => {});
}

/**
 * Tell every backend whose stream has opened whether the page is in front. A failed post is dropped: the next change,
 * beat or reconnect posts again. While in front, the report repeats every 30 s; the one on going hidden is sent with
 * keepalive, so it still goes out as iOS suspends the app.
 */
function postPresence(onlyIfChanged: boolean) {
  const value = inFront();
  if (value && !heartbeat) heartbeat = setInterval(() => postPresence(false), PRESENCE_EVERY_MS);
  if (!value && heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
  for (const stream of streams.values()) if (stream.source && stream.open) void postTo(stream, value, onlyIfChanged);
}

function watchFront() {
  if (watching) return;
  watching = true;
  const changed = () => postPresence(true);
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);
  // The idle detector's change reports at once.
  onIdleChange(changed);
}

/** The stream (re)connected: say where the page stands to that backend, then tell its listeners. */
export function emitOpen(backend: Backend) {
  const stream = streamOf(backend);
  stream.open = true;
  // The server forgets a tab whose stream closed, so every (re)connect says where the page stands.
  if (stream.source) {
    const value = inFront();
    if (value && !heartbeat) heartbeat = setInterval(() => postPresence(false), PRESENCE_EVERY_MS);
    void postTo(stream, value, false);
  }
  for (const listener of [...stream.openListeners]) listener();
}

/** The stream reported an error, as it does on every failed (re)connect while it's down. */
export function emitDown(backend: Backend) {
  const stream = streamOf(backend);
  stream.open = false;
  for (const listener of [...stream.downListeners]) listener();
}

/** An event arrived on a backend's stream. The stream's own dispatch, which tests drive too. */
export function emitEvent(backend: Backend, event: HiveEvent) {
  for (const listener of [...streamOf(backend).listeners]) listener(event);
}

// One EventSource per backend for the page's whole life. Closing and reopening it on every route change (twice under
// StrictMode) lost events in practice, so it stays open and reconnects on its own if the hive restarts.
function ensureSource(backend: Backend) {
  const stream = streamOf(backend);
  if (stream.source || typeof EventSource === "undefined") return;
  const source = new EventSource(`${backend.base}/events?tab=${encodeURIComponent(TAB_ID)}`);
  stream.source = source;
  watchFront();
  source.onopen = () => emitOpen(backend);
  source.onerror = () => emitDown(backend);
  source.onmessage = (message) => {
    let event: HiveEvent;
    try {
      event = JSON.parse(message.data) as HiveEvent;
    } catch {
      return;
    }
    emitEvent(backend, event);
  };
}

/** Subscribe to a backend's event stream, the page's own when left out. Returns the unsubscribe function. */
export function subscribe(listener: Listener, backend: Backend = ownBackend()): () => void {
  const stream = streamOf(backend);
  stream.listeners.add(listener);
  ensureSource(backend);
  return () => {
    stream.listeners.delete(listener);
  };
}

/** Every backend's events, each with the backend it came from. Returns the unsubscribe function. */
export function subscribeEvery(listener: (event: HiveEvent, backend: Backend) => void): () => void {
  const offs = BACKENDS.map((backend) => subscribe((event) => listener(event, backend), backend));
  return () => {
    for (const off of offs) off();
  };
}

/** Called each time a backend's stream (re)connects, so a page can refetch what it may have missed. */
export function onStreamOpen(listener: () => void, backend: Backend = ownBackend()): () => void {
  const stream = streamOf(backend);
  stream.openListeners.add(listener);
  ensureSource(backend);
  return () => {
    stream.openListeners.delete(listener);
  };
}

/** Called each time a backend's stream reports an error, which it does on every failed (re)connect while it's down. */
export function onStreamDown(listener: () => void, backend: Backend = ownBackend()): () => void {
  const stream = streamOf(backend);
  stream.downListeners.add(listener);
  ensureSource(backend);
  return () => {
    stream.downListeners.delete(listener);
  };
}

/** Call `handler` for every event of the enclosing scope's backend; the handler may change between renders. */
export function useHiveEvents(handler: Listener) {
  const backend = useScopeBackend();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((event) => ref.current(event), backend), [backend]);
}

/** Call `handler` each time the enclosing scope's backend's stream (re)connects. */
export function useStreamOpen(handler: () => void) {
  const backend = useScopeBackend();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => onStreamOpen(() => ref.current(), backend), [backend]);
}
