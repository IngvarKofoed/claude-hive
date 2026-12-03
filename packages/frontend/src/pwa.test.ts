/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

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

  it("sets the title and a theme color", () => {
    expect(doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute("content")).toBe("Claude Hive");
    expect(doc.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBeTruthy();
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
