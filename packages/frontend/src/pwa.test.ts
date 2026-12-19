/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mockMedia } from "./test-setup";

// The iPhone home-screen app: manifest, icons and the head's meta
// (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md).
// Vitest runs from the package folder.
const file = (rel: string) => resolve(process.cwd(), rel);
const text = (rel: string) => readFileSync(file(rel), "utf8");

function pngSize(rel: string): { width: number; height: number } {
  const b = readFileSync(file(rel));
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

const publicPath = (href: string) => `public${href}`;

/** A custom property's value in the first tokens.css block whose selector is exactly `selector`. */
function token(selector: string, name: string): string {
  const source = text("src/styles/tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const body = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1]!.trim() === selector)?.[2] ?? "";
  const value = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(body)?.[1]?.trim();
  if (!value) throw new Error(`${name} isn't in tokens.css's ${selector}`);
  return value;
}

const LIGHT_SURFACE = token(":root", "--color-surface");
const DARK_SURFACE = token(':root[data-theme="dark"]', "--color-surface");

describe("manifest", () => {
  const m = JSON.parse(text("public/manifest.webmanifest"));

  it("names the app and sets its scope", () => {
    expect(m.name).toBe("Claude Hive");
    expect(m.short_name).toBe("Claude Hive");
    expect(m.id).toBe("/");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
  });

  // The meta decides the status bar's color alone, following the hive's Theme; a manifest has one color for both themes
  // (docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md).
  it("has no theme_color, and keeps the tile's orange as its background", () => {
    expect(m).not.toHaveProperty("theme_color");
    expect(m.background_color).toBe("#c2410c");
  });

  it("has 192 and 512 icons whose files have those sizes", () => {
    for (const size of [192, 512]) {
      const icon = m.icons.find((i: { sizes: string }) => i.sizes === `${size}x${size}`);
      expect(icon, `icon ${size}`).toBeTruthy();
      expect(icon.type).toBe("image/png");
      expect(pngSize(publicPath(icon.src))).toEqual({ width: size, height: size });
    }
  });
});

describe("index.html", () => {
  const doc = new DOMParser().parseFromString(text("index.html"), "text/html");

  it("links the manifest", () => {
    expect(doc.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest.webmanifest");
  });

  it("links the apple touch icons at 180 and 120", () => {
    for (const size of [180, 120]) {
      const link = doc.querySelector(`link[rel="apple-touch-icon"][sizes="${size}x${size}"]`);
      expect(link, `touch icon ${size}`).toBeTruthy();
      expect(pngSize(publicPath(link!.getAttribute("href")!))).toEqual({ width: size, height: size });
    }
  });

  it("carries the hive-page marker sw.js reads before it keeps a copy", () => {
    const marks = doc.querySelectorAll('meta[name="hive-page"]');
    expect(marks).toHaveLength(1);
    expect(marks[0]!.getAttribute("content")).toBe("1");
  });

  it("sets the title and a theme color", () => {
    expect(doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content")).toBe("Claude Hive");
    expect(doc.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBeTruthy();
  });
});

// iOS draws the status bar in theme-color's color and the page starts under it
// (docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md, The head).
describe("index.html: Cat Door's head", () => {
  const doc = new DOMParser().parseFromString(text("index.html"), "text/html");
  const meta = (name: string) => doc.querySelector(`meta[name="${name}"]`)?.getAttribute("content");

  it("doesn't run the page edge to edge", () => {
    expect(meta("viewport")).toBe("width=device-width, initial-scale=1.0");
    expect(text("index.html")).not.toContain("viewport-fit");
  });

  it("is a home-screen app with iOS's own status bar", () => {
    expect(meta("apple-mobile-web-app-capable")).toBe("yes");
    expect(meta("apple-mobile-web-app-status-bar-style")).toBe("default");
  });

  it("has one theme-color, in the light header's color, ahead of the pre-paint script", () => {
    const colors = doc.querySelectorAll('meta[name="theme-color"]');
    expect(colors).toHaveLength(1);
    expect(colors[0]!.getAttribute("content")).toBe(LIGHT_SURFACE);
    const script = doc.head.querySelector("script:not([src])")!;
    expect(script).not.toBeNull();
    expect(colors[0]!.compareDocumentPosition(script) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("the pre-paint script colors the band from the first frame", () => {
  const doc = new DOMParser().parseFromString(text("index.html"), "text/html");
  const inline = doc.head.querySelector("script:not([src])")!;
  const run = () => new Function(inline.textContent ?? "")();
  const band = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

  function addMeta() {
    const tag = document.createElement("meta");
    tag.name = "theme-color";
    tag.content = LIGHT_SURFACE;
    document.head.appendChild(tag);
  }

  afterEach(() => {
    document.head.querySelectorAll('meta[name="theme-color"]').forEach((tag) => tag.remove());
    delete document.documentElement.dataset.theme;
    localStorage.clear();
  });

  it("reads both colors from tokens.css", () => {
    expect(LIGHT_SURFACE).toMatch(/^#[0-9a-f]{6}$/i);
    expect(DARK_SURFACE).toMatch(/^#[0-9a-f]{6}$/i);
    expect(LIGHT_SURFACE).not.toBe(DARK_SURFACE);
  });

  it("sets the dark header's color for a stored Dark, and the light one for a stored Light", () => {
    addMeta();
    localStorage.setItem("hive.theme", "dark");
    run();
    expect(band()?.content).toBe(DARK_SURFACE);
    localStorage.setItem("hive.theme", "light");
    mockMedia({ "(prefers-color-scheme: dark)": true });
    run();
    expect(band()?.content).toBe(LIGHT_SURFACE);
  });

  it("follows the system under Match system", () => {
    addMeta();
    localStorage.setItem("hive.theme", "system");
    const system = mockMedia({ "(prefers-color-scheme: dark)": false });
    run();
    expect(band()?.content).toBe(LIGHT_SURFACE);
    system.set("(prefers-color-scheme: dark)", true);
    run();
    expect(band()?.content).toBe(DARK_SURFACE);
  });

  it("runs without a theme-color meta", () => {
    localStorage.setItem("hive.theme", "dark");
    expect(band()).toBeNull();
    expect(run).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});

describe("app-icon.svg", () => {
  const app = text("public/app-icon.svg");
  const fav = text("public/favicon.svg");
  const fills = (s: string) => new Set(s.match(/(?:fill|stroke)="#[0-9a-f]{6}"/gi));

  it("has a tile with square corners", () => {
    const rect = new DOMParser().parseFromString(app, "image/svg+xml").querySelector("rect");
    expect(rect).toBeTruthy();
    expect(rect!.hasAttribute("rx")).toBe(false);
  });

  it("uses the favicon's colors", () => {
    for (const f of fills(fav)) expect(app).toContain(f);
  });
});
