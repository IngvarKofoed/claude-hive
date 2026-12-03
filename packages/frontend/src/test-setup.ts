import "@testing-library/jest-dom/vitest";
import { act, cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// jsdom draws no <dialog> modally: showModal and close only set `open`, and close fires `close`, as a browser does.
// A sheet (components/ui/Sheet.tsx) needs nothing more in a test.
if (typeof HTMLDialogElement !== "undefined") {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void; close?: () => void };
  if (typeof proto.showModal !== "function") {
    proto.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }
  if (typeof proto.close !== "function") {
    proto.close = function close(this: HTMLDialogElement) {
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  }
}

type Listener = (event: MediaQueryListEvent) => void;

/**
 * jsdom has no matchMedia. `mockMedia` installs one whose queries match as `matches` says, keyed by the query's text
 * (`PHONE_QUERY`, `TOUCH_QUERY` from components/phone.ts, or "(prefers-reduced-motion: reduce)"); any other query
 * doesn't match. `set` changes one and tells its listeners, inside act(). It's removed after each test.
 */
export function mockMedia(matches: Record<string, boolean>): { set(query: string, value: boolean): void } {
  const state = { ...matches };
  const listeners = new Map<string, Set<Listener>>();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return state[query] ?? false;
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: Listener) => {
        const set = listeners.get(query) ?? new Set<Listener>();
        set.add(listener);
        listeners.set(query, set);
      },
      removeEventListener: (_type: string, listener: Listener) => listeners.get(query)?.delete(listener),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  return {
    set(query, value) {
      state[query] = value;
      act(() => {
        for (const listener of listeners.get(query) ?? []) listener({ matches: value, media: query } as MediaQueryListEvent);
      });
    },
  };
}

afterEach(() => {
  if (typeof window !== "undefined") delete (window as { matchMedia?: unknown }).matchMedia;
});
