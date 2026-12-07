/**
 * The page's theme (docs/specs/2026-11-29-dark-theme-chosen-in-settings.md): Light, Dark or Match system, kept in this
 * browser. `<html data-theme>` always carries the resolved "light" or "dark", which tokens.css's dark block keys on:
 * Match system never reaches CSS.
 *
 * Its twin is the pre-paint script at the top of index.html's <head>. It repeats readTheme and resolveTheme so the
 * built page's first paint is already in the stored theme, before any module loads, and sets the theme-color too, so
 * the iPhone's status bar is in the header's color from the first frame
 * (docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md). A change to how the choice is read or resolved
 * goes in both.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";

export const THEME_KEY = "hive.theme";

export type ThemeChoice = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

// Storage can be missing, refuse or hold something else: then the page matches the system, and the choice still
// works for the visit.
export function readTheme(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

export function storeTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Remembered for this visit only.
  }
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): ResolvedTheme {
  if (choice === "system") return systemDark ? "dark" : "light";
  return choice;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** macOS's appearance, or null where the browser can't tell (jsdom has no matchMedia). */
function darkQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(DARK_QUERY);
}

function applyTheme(resolved: ResolvedTheme) {
  document.documentElement.dataset.theme = resolved;
}

export type ThemeColorToken = "--color-surface" | "--color-page";

/** The token the theme-color follows: the header's background, unless Home's header is clear on the phone. */
let themeColorToken: ThemeColorToken = "--color-surface";

/**
 * The browser chrome's color, which iOS draws the status bar in, so it matches the page. index.html's pre-paint script
 * sets the first value; from then on the meta follows `--color-surface`, the header's background, or `--color-page`
 * while Home's header is clear on the phone, so the band meets the comb with no seam (see setThemeColorToken).
 * Created when missing.
 */
function applyThemeColor() {
  const color = getComputedStyle(document.documentElement).getPropertyValue(themeColorToken).trim();
  if (!color) return;
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = color;
}

/**
 * Points the theme-color at `token` and applies it at once. Header sets `--color-page` while Home's header is clear on
 * the phone, and `--color-surface` otherwise. A theme change reads whichever token is current, so the order React runs
 * the two effects in doesn't matter.
 */
export function setThemeColorToken(token: ThemeColorToken) {
  themeColorToken = token;
  applyThemeColor();
}

export interface ThemeValue {
  /** What you picked: Light, Dark or Match system. */
  choice: ThemeChoice;
  /** What the page shows now. */
  resolved: ResolvedTheme;
  /** Whether macOS is dark now, whatever the choice. */
  systemDark: boolean;
  setChoice: (choice: ThemeChoice) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme is used outside a ThemeProvider");
  return value;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(readTheme);
  const [systemDark, setSystemDark] = useState(() => darkQuery()?.matches ?? false);
  const resolved = resolveTheme(choice, systemDark);

  // Followed the whole time, so Settings can say what macOS is now under Light and Dark too.
  useEffect(() => {
    const query = darkQuery();
    if (!query) return;
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  // Before paint, so a change from macOS or another tab lands in the frame React renders it.
  useLayoutEffect(() => {
    applyTheme(resolved);
    applyThemeColor();
  }, [resolved]);

  // Another tab picked a theme, or cleared the site's storage (key null).
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_KEY || event.key === null) setChoiceState(readTheme());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // The page changes in the click's own frame, before React re-renders.
  const setChoice = useCallback(
    (next: ThemeChoice) => {
      storeTheme(next);
      applyTheme(resolveTheme(next, systemDark));
      applyThemeColor();
      setChoiceState(next);
    },
    [systemDark],
  );

  const value = useMemo(() => ({ choice, resolved, systemDark, setChoice }), [choice, resolved, systemDark, setChoice]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
