import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readTheme,
  resolveTheme,
  setThemeColorToken,
  storeTheme,
  THEME_KEY,
  ThemeProvider,
  useTheme,
  type ThemeChoice,
} from "./theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** A matchMedia whose dark query the test switches, firing its change listeners as macOS would. */
function fakeSystem(dark: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const query = {
    matches: dark,
    media: DARK_QUERY,
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
  };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn(() => query),
  });
  return {
    set(next: boolean) {
      query.matches = next;
      act(() => listeners.forEach((listener) => listener({ matches: next, media: DARK_QUERY } as MediaQueryListEvent)));
    },
  };
}

function noSystem() {
  delete (window as { matchMedia?: unknown }).matchMedia;
}

function Probe() {
  const { choice, resolved, systemDark, setChoice } = useTheme();
  return (
    <div>
      <p data-testid="choice">{choice}</p>
      <p data-testid="resolved">{resolved}</p>
      <p data-testid="system">{systemDark ? "dark" : "light"}</p>
      {(["light", "dark", "system"] as ThemeChoice[]).map((c) => (
        <button key={c} onClick={() => setChoice(c)}>
          {c}
        </button>
      ))}
    </div>
  );
}

const theme = () => document.documentElement.dataset.theme;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  noSystem();
});

afterEach(() => {
  vi.restoreAllMocks();
  noSystem();
});

describe("readTheme and storeTheme", () => {
  it("reads system for a missing key, an unknown value and a storage that throws", () => {
    expect(readTheme()).toBe("system");
    localStorage.setItem(THEME_KEY, "sepia");
    expect(readTheme()).toBe("system");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readTheme()).toBe("system");
  });

  it("reads light and dark as stored", () => {
    storeTheme("light");
    expect(readTheme()).toBe("light");
    storeTheme("dark");
    expect(readTheme()).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
  });

  it("swallows a storage that refuses", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(() => storeTheme("dark")).not.toThrow();
  });
});

describe("resolveTheme", () => {
  it.each([
    ["light", false, "light"],
    ["light", true, "light"],
    ["dark", false, "dark"],
    ["dark", true, "dark"],
    ["system", false, "light"],
    ["system", true, "dark"],
  ] as const)("%s with a dark system %s is %s", (choice, systemDark, expected) => {
    expect(resolveTheme(choice, systemDark)).toBe(expected);
  });
});

describe("ThemeProvider", () => {
  it("writes the stored choice on mount", () => {
    localStorage.setItem(THEME_KEY, "dark");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(theme()).toBe("dark");
    expect(screen.getByTestId("choice")).toHaveTextContent("dark");
  });

  it("changes the page in the same call, stores the choice, and follows Light then Dark again", async () => {
    let set: ((choice: ThemeChoice) => void) | null = null;
    function Grab() {
      set = useTheme().setChoice;
      return null;
    }
    render(
      <ThemeProvider>
        <Grab />
        <Probe />
      </ThemeProvider>,
    );
    expect(theme()).toBe("light");

    // Outside act, so React hasn't re-rendered yet: the attribute was written by the call itself.
    set!("dark");
    expect(theme()).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    await act(async () => {});
    expect(screen.getByTestId("choice")).toHaveTextContent("dark");

    await userEvent.click(screen.getByRole("button", { name: "light" }));
    expect(theme()).toBe("light");
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
    await userEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(theme()).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
  });

  it("follows macOS under Match system", () => {
    const system = fakeSystem(false);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(theme()).toBe("light");
    system.set(true);
    expect(theme()).toBe("dark");
    expect(screen.getByTestId("system")).toHaveTextContent("dark");
    system.set(false);
    expect(theme()).toBe("light");
  });

  it("keeps an explicit Light while still tracking macOS", () => {
    localStorage.setItem(THEME_KEY, "light");
    const system = fakeSystem(false);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    system.set(true);
    expect(screen.getByTestId("system")).toHaveTextContent("dark");
    expect(theme()).toBe("light");
  });

  it("opens in macOS's dark when nothing was chosen", () => {
    fakeSystem(true);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(theme()).toBe("dark");
    expect(screen.getByTestId("choice")).toHaveTextContent("system");
  });

  it("follows another tab's choice and ignores other keys", () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    localStorage.setItem(THEME_KEY, "dark");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "hive.boardLayout", newValue: "project" }));
    });
    expect(theme()).toBe("light");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: THEME_KEY, newValue: "dark" }));
    });
    expect(theme()).toBe("dark");
    expect(screen.getByTestId("choice")).toHaveTextContent("dark");

    // Another tab cleared the site's data.
    localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });
    expect(screen.getByTestId("choice")).toHaveTextContent("system");
    expect(theme()).toBe("light");
  });

  it("renders without matchMedia, and Match system is then light", () => {
    expect(typeof window.matchMedia).toBe("undefined");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
    expect(theme()).toBe("light");
  });

  it("refuses useTheme outside a provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/ThemeProvider/);
  });
});

describe("the pre-paint script in index.html", () => {
  const html = import.meta.glob<string>("../../index.html", { query: "?raw", import: "default", eager: true })[
    "../../index.html"
  ]!;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const inline = doc.head.querySelector("script")!;
  const run = () => new Function(inline.textContent ?? "")();

  it("is the first script in <head>, right after the theme-color it sets, ahead of any stylesheet or module script", () => {
    expect(inline).not.toBeNull();
    expect(inline.hasAttribute("src")).toBe(false);
    expect(inline.getAttribute("type")).toBeNull();
    expect(doc.head.firstElementChild?.getAttribute("charset")).toBe("UTF-8");
    expect(doc.head.children[1]?.getAttribute("name")).toBe("theme-color");
    expect(doc.head.children[2]).toBe(inline);
    for (const later of doc.querySelectorAll('link[rel="stylesheet"], script[type="module"]')) {
      expect(inline.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("sets dark for a stored dark and light for a stored light", () => {
    localStorage.setItem(THEME_KEY, "dark");
    run();
    expect(theme()).toBe("dark");
    localStorage.setItem(THEME_KEY, "light");
    fakeSystem(true);
    run();
    expect(theme()).toBe("light");
  });

  it("follows macOS for Match system, and is light with nothing stored and no matchMedia", () => {
    localStorage.setItem(THEME_KEY, "system");
    fakeSystem(true);
    run();
    expect(theme()).toBe("dark");
    localStorage.clear();
    noSystem();
    run();
    expect(theme()).toBe("light");
  });

  it("doesn't throw when storage does", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    fakeSystem(true);
    expect(run).not.toThrow();
    expect(theme()).toBe("dark");
  });
});

describe("theme-color meta", () => {
  const meta = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  afterEach(() => {
    setThemeColorToken("--color-surface");
    meta()?.remove();
    document.documentElement.style.removeProperty("--color-surface");
    document.documentElement.style.removeProperty("--color-page");
  });

  it("takes the header's color for the picked theme, creating the tag when missing", async () => {
    // jsdom doesn't load tokens.css: the test sets the token the way the dark block would.
    document.documentElement.style.setProperty("--color-surface", "#ffffff");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(meta()?.content).toBe("#ffffff");
    document.documentElement.style.setProperty("--color-surface", "#111111");
    await userEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(meta()?.content).toBe("#111111");
    expect(document.head.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
  });

  it("follows a change of macOS's appearance", () => {
    document.documentElement.style.setProperty("--color-surface", "#ffffff");
    const system = fakeSystem(false);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    document.documentElement.style.setProperty("--color-surface", "#222222");
    system.set(true);
    expect(meta()?.content).toBe("#222222");
  });

  // Home's header clear on the phone: the band takes the page's color, so it meets the comb with no seam
  // (docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md, The band's color).
  it("follows the token it's pointed at, at once, and a theme change keeps reading it", async () => {
    const root = document.documentElement.style;
    root.setProperty("--color-surface", "#ffffff");
    root.setProperty("--color-page", "#f6f6f3");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(meta()?.content).toBe("#ffffff");
    setThemeColorToken("--color-page");
    expect(meta()?.content).toBe("#f6f6f3");

    root.setProperty("--color-surface", "#1f1f1f");
    root.setProperty("--color-page", "#181818");
    await userEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(meta()?.content).toBe("#181818");

    setThemeColorToken("--color-surface");
    expect(meta()?.content).toBe("#1f1f1f");
  });

  it("keeps the page's color when the token was set before the provider's effect ran", () => {
    // A child's layout effect runs before its provider's: Header's comes first on mount.
    const root = document.documentElement.style;
    root.setProperty("--color-surface", "#ffffff");
    root.setProperty("--color-page", "#f6f6f3");
    setThemeColorToken("--color-page");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(meta()?.content).toBe("#f6f6f3");
  });
});
