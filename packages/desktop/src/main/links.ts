import { onOrigin } from "./config.js";

interface NavEvent {
  preventDefault(): void;
}

export interface LinkTarget {
  setWindowOpenHandler(handler: (details: { url: string }) => { action: "deny" }): void;
  on(event: "will-navigate", listener: (event: NavEvent, url: string) => void): void;
}

/**
 * Every new window goes to the default browser, and so does any navigation away from the page's origin. Navigation
 * within the origin (`/on/<machine>/…`) stays in the window.
 */
export function guardLinks(target: LinkTarget, origin: string, openExternal: (url: string) => unknown): void {
  target.setWindowOpenHandler(({ url }) => {
    void openExternal(url);
    return { action: "deny" };
  });
  target.on("will-navigate", (event, url) => {
    if (onOrigin(url, origin)) return;
    event.preventDefault();
    void openExternal(url);
  });
}
