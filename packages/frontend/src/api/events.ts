import { useEffect, useRef } from "react";
import type { HiveEvent } from "@hive/shared";
import { api } from "./client";

type Listener = (event: HiveEvent) => void;

const listeners = new Set<Listener>();
const openListeners = new Set<() => void>();
let source: EventSource | null = null;

/** This page's id on the event stream. The server counts a tab as in front from the presence posted under it. */
export const TAB_ID = crypto.randomUUID();

let lastPosted: boolean | null = null;

function inFront(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Tell the server whether the page is in front. A failed post is dropped: the next change or reconnect posts again. */
function postPresence(onlyIfChanged: boolean) {
  const value = inFront();
  if (onlyIfChanged && value === lastPosted) return;
  lastPosted = value;
  void api.presence({ tab: TAB_ID, inFront: value }).catch(() => {});
}

// One EventSource for the page's whole life. Closing and reopening it on every route change (twice under
// StrictMode) lost events in practice, so it stays open and reconnects on its own if the hive restarts.
function ensureSource() {
  if (source || typeof EventSource === "undefined") return;
  source = new EventSource(`/api/events?tab=${encodeURIComponent(TAB_ID)}`);
  const changed = () => postPresence(true);
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);
  source.onopen = () => {
    // The server forgets a tab whose stream closed, so every (re)connect says where the page stands.
    postPresence(false);
    for (const listener of openListeners) listener();
  };
  source.onmessage = (message) => {
    let event: HiveEvent;
    try {
      event = JSON.parse(message.data) as HiveEvent;
    } catch {
      return;
    }
    for (const listener of listeners) listener(event);
  };
}

/** Subscribe to the one shared event stream. Returns the unsubscribe function. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  ensureSource();
  return () => {
    listeners.delete(listener);
  };
}

/** Called each time the stream (re)connects, so a page can refetch what it may have missed. */
export function onStreamOpen(listener: () => void): () => void {
  openListeners.add(listener);
  ensureSource();
  return () => {
    openListeners.delete(listener);
  };
}

/** Call `handler` for every event; the handler may change between renders. */
export function useHiveEvents(handler: Listener) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((event) => ref.current(event)), []);
}

/** Call `handler` each time the event stream (re)connects. */
export function useStreamOpen(handler: () => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => onStreamOpen(() => ref.current()), []);
}
