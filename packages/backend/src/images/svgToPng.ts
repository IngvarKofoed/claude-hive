// An SVG drawn to PNG on the backend, for a project chat that attaches a scratch SVG to an idea through make_idea or
// make_phases (docs/specs/2026-12-21-a-scratch-folder-for-each-project-chat.md, Into an idea). resvg's WebAssembly build
// loads no external files, runs no script, and draws text only in the fonts handed to it: Inter's .woff2 files, which
// it reads (its .woff files load but draw nothing).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { IMAGE_MAX_EDGE } from "@hive/shared";

const require = createRequire(import.meta.url);

/** Inter's files handed to resvg: Latin and Latin Extended, regular and bold, upright and italic. */
const INTER_FILES = ["latin", "latin-ext"].flatMap((subset) =>
  ["400", "700"].flatMap((weight) => ["normal", "italic"].map((style) => `inter-${subset}-${weight}-${style}.woff2`)));

let ready: Promise<Uint8Array[]> | null = null;

/** Loads resvg's .wasm and Inter once, on first use. */
function load(): Promise<Uint8Array[]> {
  ready ??= (async () => {
    await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
    const files = join(dirname(require.resolve("@fontsource/inter/package.json")), "files");
    return INTER_FILES.map((name) => new Uint8Array(readFileSync(join(files, name))));
  })();
  ready.catch(() => {
    ready = null;
  });
  return ready;
}

/**
 * The SVG as PNG bytes, at most `maxEdge` on its longest side (a small drawing keeps its own size). Throws an Error
 * whose message says why it can't be drawn.
 */
export async function svgToPng(svg: Buffer | string, maxEdge = IMAGE_MAX_EDGE): Promise<Buffer> {
  const fonts = await load();
  const text = typeof svg === "string" ? svg : svg.toString("utf8");
  // WebAssembly reads no system fonts: Inter stands in for every generic family, and for any font the SVG names.
  const font = {
    fontBuffers: fonts, defaultFontFamily: "Inter", sansSerifFamily: "Inter", serifFamily: "Inter",
    monospaceFamily: "Inter", cursiveFamily: "Inter", fantasyFamily: "Inter",
  };
  const draw = (fitTo?: ResvgOptions["fitTo"]) => {
    const resvg = new Resvg(text, { font, ...(fitTo ? { fitTo } : {}) });
    try {
      const { width, height } = resvg;
      if (!(width > 0 && height > 0)) throw new Error("it has no size");
      if (!fitTo && Math.max(width, height) > maxEdge) {
        return draw(width >= height ? { mode: "width", value: maxEdge } : { mode: "height", value: maxEdge });
      }
      const rendered = resvg.render();
      try {
        return Buffer.from(rendered.asPng());
      } finally {
        rendered.free();
      }
    } finally {
      resvg.free();
    }
  };
  try {
    return draw();
  } catch (error) {
    throw new Error(`the SVG can't be drawn: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type ResvgOptions = NonNullable<ConstructorParameters<typeof Resvg>[1]>;
