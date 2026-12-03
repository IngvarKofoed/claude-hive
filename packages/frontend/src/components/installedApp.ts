/** Whether the page runs as the installed home-screen app, not in a browser tab (Safari's `navigator.standalone`, or the display mode). */
export function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  const standalone =
    typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
  return standalone || nav.standalone === true;
}
