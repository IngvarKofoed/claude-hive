/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// public/sw.js against a fake ServiceWorkerGlobalScope. Vitest runs from the package folder.
const source = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
const ORIGIN = "https://mac.tail1234.ts.net:4317";
const NAV_WAIT_MS = 3000;

type Handler = (event: Record<string, unknown>) => void;
type Answer = Response | Promise<Response> | (() => Response | Promise<Response>);
let handlers: Record<string, Handler>;
let showNotification: ReturnType<typeof vi.fn>;
let matchAll: ReturnType<typeof vi.fn>;
let openWindow: ReturnType<typeof vi.fn>;
let unregister: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;
let waited: Promise<unknown>[];
let stores: Map<string, FakeCache>;
// The Badging API on the worker's navigator; a test may take it away.
let badgeApi: { setAppBadge?: ReturnType<typeof vi.fn>; clearAppBadge?: ReturnType<typeof vi.fn> };
// What the network answers, by path. A path with no answer fails, as a backend that's down does.
let server: Map<string, Answer>;

// The Cache API as the worker uses it: keys resolve against the worker's origin, as a real cache's do.
class FakeCache {
  entries = new Map<string, Response>();
  private key(k: string | { url: string }) {
    return new URL(typeof k === "string" ? k : k.url, ORIGIN).href;
  }
  async match(k: string | { url: string }) {
    return this.entries.get(this.key(k))?.clone();
  }
  async put(k: string | { url: string }, response: Response) {
    this.entries.set(this.key(k), response);
  }
  async keys() {
    return [...this.entries.keys()].map((url) => ({ url }));
  }
  async delete(k: string | { url: string }) {
    return this.entries.delete(this.key(k));
  }
  paths() {
    return [...this.entries.keys()].map((url) => new URL(url).pathname).sort();
  }
}

const caches = {
  open: async (name: string) => {
    if (!stores.has(name)) stores.set(name, new FakeCache());
    return stores.get(name)!;
  },
  delete: async (name: string) => stores.delete(name),
};

function load(origin = ORIGIN) {
  handlers = {};
  const location = new URL(origin);
  const clients = { matchAll, openWindow, claim: vi.fn().mockResolvedValue(undefined) };
  const self = {
    location: { origin: location.origin, protocol: location.protocol, hostname: location.hostname },
    registration: { showNotification, unregister },
    clients,
    caches,
    fetch: fetchMock,
    skipWaiting: vi.fn(),
    navigator: badgeApi,
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
  };
  new Function("self", source)(self);
}

beforeEach(() => {
  waited = [];
  stores = new Map();
  server = new Map();
  showNotification = vi.fn().mockResolvedValue(undefined);
  matchAll = vi.fn().mockResolvedValue([]);
  openWindow = vi.fn().mockResolvedValue(null);
  unregister = vi.fn().mockResolvedValue(true);
  badgeApi = { setAppBadge: vi.fn().mockResolvedValue(undefined), clearAppBadge: vi.fn().mockResolvedValue(undefined) };
  fetchMock = vi.fn(async (input: string | { url: string }) => {
    const path = new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname;
    const answer = server.get(path);
    if (!answer) throw new TypeError("Failed to fetch");
    return typeof answer === "function" ? answer() : answer;
  });
  load();
});

afterEach(() => {
  vi.useRealTimers();
});

function ev(extra: Record<string, unknown>) {
  return { waitUntil: (p: Promise<unknown>) => void waited.push(p), ...extra };
}

// Every waitUntil promise, those added while waiting included.
async function settle() {
  for (let seen = -1; seen !== waited.length; ) {
    seen = waited.length;
    await Promise.all(waited);
  }
}

const html = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", ...extra } });
// The framing rules the backend sets on every page (packages/backend/src/app.ts).
const NO_FRAMING = { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" };
// The page as the backend answers it.
const hivePage = (body: string) => html(body, 200, NO_FRAMING);
const file = (body: string, type: string, status = 200) => new Response(body, { status, headers: { "Content-Type": type } });
const js = (body: string) => file(body, "text/javascript; charset=utf-8");
const css = (body: string) => file(body, "text/css; charset=utf-8");

const page = (build: string, marker = true) =>
  `<!doctype html><html><head>${marker ? '<meta name="hive-page" content="1" />' : ""}` +
  `<link rel="icon" href="/favicon.svg" />` +
  `<script type="module" crossorigin src="/assets/index-${build}.js"></script>` +
  `<link rel="stylesheet" crossorigin href="/assets/index-${build}.css"></head><body><div id="root"></div></body></html>`;
const sheet = (fonts: string[]) => fonts.map((f) => `@font-face{src:url(/assets/${f}) format("woff2")}`).join("");

// A backend that serves build `build` of the page, with its stylesheet naming `fonts`.
function serve(build: string, fonts: string[] = ["inter-latin-400-a.woff2"]) {
  server.set("/", () => hivePage(page(build)));
  server.set(`/assets/index-${build}.js`, () => js(`/* ${build} */`));
  server.set(`/assets/index-${build}.css`, () => css(sheet(fonts)));
  for (const font of fonts) server.set(`/assets/${font}`, () => file(font, "font/woff2"));
}

// A copy of build `build` already kept, as an earlier open left it.
async function keepCopy(build: string, fonts: string[] = ["inter-latin-400-a.woff2"]) {
  const cache = await caches.open("hive-page");
  await cache.put("/", html(page(build)));
  await cache.put(`/assets/index-${build}.js`, js(`/* ${build} */`));
  await cache.put(`/assets/index-${build}.css`, css(sheet(fonts)));
  for (const font of fonts) await cache.put(`/assets/${font}`, file(font, "font/woff2"));
}

const copyText = async () => (await (await caches.open("hive-page")).match("/"))?.text();
const cachedPaths = () => stores.get("hive-page")?.paths() ?? [];

// Dispatches a fetch event and returns what it was answered with, or null when it passed through.
function dispatch(path: string, init: { method?: string; mode?: string; origin?: string } = {}) {
  let responded: Promise<Response> | null = null;
  const request = { method: init.method ?? "GET", mode: init.mode ?? "no-cors", url: new URL(path, init.origin ?? ORIGIN).href };
  handlers.fetch!(ev({ request, respondWith: (p: Promise<Response>) => (responded = p) }));
  return responded as Promise<Response> | null;
}
const navigate = (path = "/") => dispatch(path, { mode: "navigate" });

async function install() {
  handlers.install!(ev({}));
  await settle();
}

describe("sw.js navigations", () => {
  it("serves the network's answer within 3 s, whatever its status", async () => {
    await keepCopy("old");
    server.set("/", () => html("Bad gateway", 502));
    const answer = await navigate()!;
    expect(answer.status).toBe(502);
    await settle();
    expect(await copyText()).toBe(page("old"));
  });

  it("keeps a 200 page with the marker as the copy once its /assets/ files are cached", async () => {
    serve("new");
    const answer = await navigate()!;
    expect(await answer.text()).toBe(page("new"));
    await settle();
    expect(await copyText()).toBe(page("new"));
    expect(cachedPaths()).toEqual(["/", "/assets/index-new.css", "/assets/index-new.js"]);
  });

  it("serves the copy at once when the network fails", async () => {
    await keepCopy("old");
    vi.useFakeTimers();
    const answer = navigate()!;
    let served: Response | null = null;
    void answer.then((r) => (served = r));
    await vi.advanceTimersByTimeAsync(0);
    expect(served).not.toBeNull();
    expect(await served!.text()).toBe(page("old"));
  });

  it("serves the copy after 3 s with no answer, and keeps the late answer through waitUntil", async () => {
    await keepCopy("old");
    serve("new");
    let answerNow!: () => void;
    const late = new Promise<void>((r) => (answerNow = r));
    server.set("/", () => late.then(() => html(page("new"))));
    vi.useFakeTimers();
    const respondWith = vi.fn();
    handlers.fetch!(ev({ request: { method: "GET", mode: "navigate", url: `${ORIGIN}/` }, respondWith }));
    expect(respondWith).toHaveBeenCalledTimes(1);
    let served: Response | null = null;
    void (respondWith.mock.calls[0]![0] as Promise<Response>).then((r) => (served = r));
    await vi.advanceTimersByTimeAsync(NAV_WAIT_MS - 1);
    expect(served).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(await served!.text()).toBe(page("old"));
    answerNow();
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    await settle();
    expect(await copyText()).toBe(page("new"));
    expect(respondWith).toHaveBeenCalledTimes(1);
  });

  it("with no copy, waits past 3 s for the network's late answer", async () => {
    let answerNow!: () => void;
    const late = new Promise<void>((r) => (answerNow = r));
    server.set("/", () => late.then(() => html("late", 200)));
    vi.useFakeTimers();
    let served: Response | null = null;
    void navigate()!.then((r) => (served = r));
    await vi.advanceTimersByTimeAsync(NAV_WAIT_MS * 3);
    expect(served).toBeNull();
    answerNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(await served!.text()).toBe("late");
  });

  it("with no copy, a network failure fails the navigation", async () => {
    await expect(navigate()!).rejects.toThrow("Failed to fetch");
  });

  it("with no copy, a network failure after 3 s still fails the navigation", async () => {
    let failNow!: () => void;
    const late = new Promise<void>((r) => (failNow = r));
    server.set("/", () => late.then(() => Promise.reject(new TypeError("Failed to fetch"))));
    vi.useFakeTimers();
    const answer = navigate()!;
    const outcome = answer.then(
      () => "served",
      (e: Error) => e.message,
    );
    await vi.advanceTimersByTimeAsync(NAV_WAIT_MS);
    failNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(await outcome).toBe("Failed to fetch");
  });

  it("serves the / copy for a card's address while the network is down", async () => {
    await keepCopy("old");
    const answer = await navigate("/on/studio/cards/1")!;
    expect(await answer.text()).toBe(page("old"));
  });

  it("deletes its cache and unregisters on a 200 page without the marker, and uses the page as it is", async () => {
    await keepCopy("old");
    await caches.open("hive-badge");
    server.set("/", () => html(page("other", false)));
    const answer = await navigate()!;
    expect(await answer.text()).toBe(page("other", false));
    await settle();
    expect(stores.has("hive-page")).toBe(false);
    expect(stores.has("hive-badge")).toBe(false);
    expect(unregister).toHaveBeenCalledTimes(1);
    // From then on, the worker passes everything through.
    expect(navigate()).toBeNull();
    expect(dispatch("/assets/index-other.js")).toBeNull();
  });
});

describe("sw.js saving a copy", () => {
  it("leaves the old copy and its files when a file the page names answers 404", async () => {
    await keepCopy("old");
    serve("new");
    server.set("/assets/index-new.js", () => file("Not found", "text/plain", 404));
    await navigate()!;
    await settle();
    expect(await copyText()).toBe(page("old"));
    expect(cachedPaths()).toContain("/assets/index-old.js");
    expect(cachedPaths()).toContain("/assets/index-old.css");
    expect(cachedPaths()).toContain("/assets/inter-latin-400-a.woff2");
  });

  it("leaves the old copy when a file the page names answers with the fallback page", async () => {
    await keepCopy("old");
    serve("new");
    server.set("/assets/index-new.css", () => html(page("new")));
    await navigate()!;
    await settle();
    expect(await copyText()).toBe(page("old"));
    expect(cachedPaths()).toContain("/assets/index-old.js");
    expect(cachedPaths()).not.toContain("/assets/index-new.css");
  });

  it("drops the /assets/ files neither the page nor its stylesheet name, and keeps the fonts it names", async () => {
    await keepCopy("old", ["inter-latin-400-a.woff2", "inter-greek-400-g.woff2"]);
    serve("new", ["inter-latin-400-a.woff2", "mono-latin-400-m.woff2"]);
    // The device fetched one of the new stylesheet's fonts while the old page ran.
    await (await caches.open("hive-page")).put("/assets/mono-latin-400-m.woff2", file("m", "font/woff2"));
    await navigate()!;
    await settle();
    expect(await copyText()).toBe(page("new"));
    expect(cachedPaths()).toEqual([
      "/",
      "/assets/index-new.css",
      "/assets/index-new.js",
      "/assets/inter-latin-400-a.woff2",
      "/assets/mono-latin-400-m.woff2",
    ]);
  });

  it("runs two saves one after the other, and ends on the newer page", async () => {
    serve("one");
    serve("two");
    let releaseOne!: () => void;
    const held = new Promise<void>((r) => (releaseOne = r));
    server.set("/assets/index-one.js", () => held.then(() => js("one")));
    server.set("/", () => html(page("one")));
    await navigate()!;
    server.set("/", () => html(page("two")));
    await navigate()!;
    await new Promise((r) => setTimeout(r, 0));
    // The second save hasn't started: it waits for the first, still fetching its script.
    expect(fetchMock.mock.calls.map(([input]) => (typeof input === "string" ? input : input.url))).not.toContain("/assets/index-two.js");
    releaseOne();
    await settle();
    expect(await copyText()).toBe(page("two"));
    // A save fetches only what the page names: its fonts come when the page asks for them.
    expect(cachedPaths()).toEqual(["/", "/assets/index-two.css", "/assets/index-two.js"]);
  });
});

describe("sw.js the page's files", () => {
  it("serves a cached /assets/ file without fetching it", async () => {
    await keepCopy("old");
    const answer = await dispatch("/assets/index-old.js")!;
    expect(await answer.text()).toBe("/* old */");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches a missing /assets/ file and keeps a 200", async () => {
    server.set("/assets/inter-latin-700-b.woff2", () => file("b", "font/woff2"));
    const answer = await dispatch("/assets/inter-latin-700-b.woff2")!;
    expect(await answer.text()).toBe("b");
    await settle();
    expect(cachedPaths()).toEqual(["/assets/inter-latin-700-b.woff2"]);
  });

  it("doesn't keep an /assets/ answer in text/html, or one that isn't a 200", async () => {
    server.set("/assets/index-gone.js", () => html(page("new")));
    server.set("/assets/index-err.js", () => file("oops", "text/javascript", 500));
    expect((await dispatch("/assets/index-gone.js")!).status).toBe(200);
    expect((await dispatch("/assets/index-err.js")!).status).toBe(500);
    await settle();
    expect(cachedPaths()).toEqual([]);
  });

  it("serves the favicon, manifest and icons from the network within 3 s, and keeps a 200", async () => {
    server.set("/favicon.svg", () => file("<svg>new</svg>", "image/svg+xml"));
    server.set("/manifest.webmanifest", () => file("{}", "application/manifest+json"));
    server.set("/app-icon-192.png", () => file("png", "image/png"));
    expect(await (await dispatch("/favicon.svg")!).text()).toBe("<svg>new</svg>");
    expect(await (await dispatch("/manifest.webmanifest")!).text()).toBe("{}");
    expect(await (await dispatch("/app-icon-192.png")!).text()).toBe("png");
    await settle();
    expect(cachedPaths()).toEqual(["/app-icon-192.png", "/favicon.svg", "/manifest.webmanifest"]);
  });

  it("serves the favicon from the cache when the network fails, or doesn't answer in 3 s", async () => {
    await (await caches.open("hive-page")).put("/favicon.svg", file("<svg>kept</svg>", "image/svg+xml"));
    expect(await (await dispatch("/favicon.svg")!).text()).toBe("<svg>kept</svg>");
    server.set("/favicon.svg", () => new Promise<Response>(() => {}));
    vi.useFakeTimers();
    let served: Response | null = null;
    void dispatch("/favicon.svg")!.then((r) => (served = r));
    await vi.advanceTimersByTimeAsync(NAV_WAIT_MS);
    expect(await served!.text()).toBe("<svg>kept</svg>");
  });

  it("handles every file in public/ but sw.js", () => {
    const files = readdirSync(resolve(process.cwd(), "public")).filter((name) => name !== "sw.js");
    for (const name of files) {
      server.set(`/${name}`, () => file(name, "application/octet-stream"));
      expect(dispatch(`/${name}`), name).not.toBeNull();
    }
  });
});

describe("sw.js passes through", () => {
  it("the backends' data, the worker itself, another origin and a POST", () => {
    expect(dispatch("/api/board")).toBeNull();
    expect(dispatch("/api/events?tab=1", { mode: "cors" })).toBeNull();
    expect(dispatch("/sw.js")).toBeNull();
    expect(dispatch("/", { mode: "navigate", origin: "https://studio.tail1234.ts.net:4317" })).toBeNull();
    expect(dispatch("/assets/index-old.js", { origin: "https://studio.tail1234.ts.net:4317" })).toBeNull();
    expect(dispatch("/", { mode: "navigate", method: "POST" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  for (const origin of ["http://mac.tail1234.ts.net:4317", "https://100.101.102.103:4317", "https://[::1]:4317", "https://localhost:4317", "http://localhost:4317"]) {
    it(`everything at ${origin}, and install keeps no copy there`, async () => {
      load(origin);
      serve("new");
      expect(dispatch("/", { mode: "navigate", origin })).toBeNull();
      expect(dispatch("/assets/index-new.js", { origin })).toBeNull();
      expect(dispatch("/favicon.svg", { origin })).toBeNull();
      await install();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(stores.size).toBe(0);
    });
  }
});

// The copy is a page like the one it was saved from: framed, it would let a same-site page clickjack the other
// backends' lane actions through it.
describe("sw.js the copy's framing rules", () => {
  const framing = (response: Response) => ({
    xfo: response.headers.get("X-Frame-Options"),
    csp: response.headers.get("Content-Security-Policy"),
  });

  it("keeps the page's X-Frame-Options and CSP, and a navigation served from the copy carries them", async () => {
    serve("new");
    server.set("/", () => html(page("new"), 200, { "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "frame-ancestors 'self'" }));
    await navigate()!;
    await settle();
    server.delete("/");
    const answer = await navigate("/on/studio/cards/1")!;
    expect(await answer.text()).toBe(page("new"));
    expect(framing(answer)).toEqual({ xfo: "SAMEORIGIN", csp: "frame-ancestors 'self'" });
  });

  it("keeps the backend's own deny values from install's copy", async () => {
    serve("new");
    await install();
    server.delete("/");
    const answer = await navigate()!;
    expect(await answer.text()).toBe(page("new"));
    expect(framing(answer)).toEqual({ xfo: "DENY", csp: "frame-ancestors 'none'" });
  });

  it("forbids framing when the answer it was saved from carried no framing rules", async () => {
    serve("new");
    server.set("/", () => html(page("new")));
    await navigate()!;
    await settle();
    server.delete("/");
    const answer = await navigate()!;
    expect(framing(answer)).toEqual({ xfo: "DENY", csp: "frame-ancestors 'none'" });
    expect(answer.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  });
});

describe("sw.js install", () => {
  it("keeps a copy of / at once", async () => {
    serve("new");
    await install();
    expect(await copyText()).toBe(page("new"));
    expect(cachedPaths()).toEqual(["/", "/assets/index-new.css", "/assets/index-new.js"]);
  });

  it("still installs when the copy can't be fetched", async () => {
    await install();
    expect(stores.get("hive-page")?.paths() ?? []).toEqual([]);
  });
});

async function push(data: unknown) {
  handlers.push!(ev({ data }));
  await Promise.all(waited);
}

describe("sw.js push", () => {
  it("shows the payload", async () => {
    await push({ json: () => ({ title: "T", body: "B", path: "/cards/1", tag: "g" }) });
    expect(showNotification).toHaveBeenCalledWith("T", { body: "B", tag: "g", icon: "/app-icon-192.png", data: { path: "/cards/1" } });
  });

  it("still shows a notification for an empty payload", async () => {
    await push(null);
    expect(showNotification).toHaveBeenCalledWith("Claude Hive", {
      body: "Open the hive to see what it needs.",
      icon: "/app-icon-192.png",
      data: { path: "/" },
    });
  });

  it("still shows a notification for a broken payload", async () => {
    await push({
      json: () => {
        throw new Error("not json");
      },
    });
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification.mock.calls[0]![0]).toBe("Claude Hive");
  });
});

// docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md
describe("sw.js the badge", () => {
  const note = (badge?: unknown) => ({ json: () => ({ title: "T", body: "B", path: "/", ...(badge === undefined ? {} : { badge }) }) });
  const stored = async () => {
    const hit = await stores.get("hive-badge")?.match("/badge");
    return hit ? hit.json() : undefined;
  };

  it("sums the latest count from each backend, a second push from one replacing its entry", async () => {
    await push(note({ backend: "studio", count: 2 }));
    expect(badgeApi.setAppBadge).toHaveBeenLastCalledWith(2);
    await push(note({ backend: "laptop", count: 1 }));
    expect(badgeApi.setAppBadge).toHaveBeenLastCalledWith(3);
    await push(note({ backend: "studio", count: 4 }));
    expect(badgeApi.setAppBadge).toHaveBeenLastCalledWith(5);
    expect(await stored()).toEqual({ studio: 4, laptop: 1 });
    expect(showNotification).toHaveBeenCalledTimes(3);
  });

  it("adds to the map the open page wrote", async () => {
    const cache = await caches.open("hive-badge");
    await cache.put("/badge", new Response(JSON.stringify({ own: 2 })));
    await push(note({ backend: "laptop", count: 1 }));
    expect(badgeApi.setAppBadge).toHaveBeenLastCalledWith(3);
  });

  it("clears the badge when the only entry goes to 0", async () => {
    await push(note({ backend: "own", count: 1 }));
    await push(note({ backend: "own", count: 0 }));
    expect(badgeApi.clearAppBadge).toHaveBeenCalledTimes(1);
    expect(await stored()).toEqual({ own: 0 });
  });

  it("clears the badge and deletes the map for null", async () => {
    await push(note({ backend: "own", count: 3 }));
    await push(note(null));
    expect(badgeApi.clearAppBadge).toHaveBeenCalled();
    expect(stores.has("hive-badge")).toBe(false);
  });

  it("leaves the badge alone for a note without one, or with one that doesn't read", async () => {
    await push(note());
    for (const bad of [{ backend: "own", count: -1 }, { backend: "own", count: 1.5 }, { backend: 5, count: 1 }, "3"]) {
      await push(note(bad));
    }
    expect(badgeApi.setAppBadge).not.toHaveBeenCalled();
    expect(badgeApi.clearAppBadge).not.toHaveBeenCalled();
    expect(stores.has("hive-badge")).toBe(false);
    expect(showNotification).toHaveBeenCalledTimes(5);
  });

  it("still shows the notification when the Badging API is missing or throws, or the cache fails", async () => {
    badgeApi = {};
    load();
    await push(note({ backend: "own", count: 1 }));
    badgeApi = { setAppBadge: vi.fn().mockRejectedValue(new Error("no")), clearAppBadge: vi.fn() };
    load();
    await push(note({ backend: "own", count: 2 }));
    const open = caches.open;
    caches.open = async () => {
      throw new Error("quota");
    };
    try {
      await push(note({ backend: "own", count: 3 }));
    } finally {
      caches.open = open;
    }
    expect(showNotification).toHaveBeenCalledTimes(3);
  });
});

describe("sw.js notificationclick", () => {
  const click = async (path: unknown) => {
    const close = vi.fn();
    handlers.notificationclick!(ev({ notification: { close, data: { path } } }));
    await Promise.all(waited);
    return close;
  };

  it("posts the path to an open window and focuses it", async () => {
    const focus = vi.fn().mockResolvedValue(undefined);
    const postMessage = vi.fn();
    matchAll.mockResolvedValue([{ focused: false, focus: vi.fn(), postMessage: vi.fn() }, { focused: true, focus, postMessage }]);
    const close = await click("/cards/1?x=2#h");
    expect(close).toHaveBeenCalled();
    expect(matchAll).toHaveBeenCalledWith({ type: "window", includeUncontrolled: true });
    expect(postMessage).toHaveBeenCalledWith({ type: "hive-open", path: "/cards/1?x=2#h" });
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("opens a window when none is open", async () => {
    await click("/cards/1");
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/cards/1`);
  });

  it("opens a window on its own origin with the backend down, and that navigation gets the copy", async () => {
    await keepCopy("old");
    await click("/on/studio/cards/1");
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/on/studio/cards/1`);
    expect(await (await navigate("/on/studio/cards/1")!).text()).toBe(page("old"));
  });

  it("refuses a path on another origin and falls back to the start page", async () => {
    await click("https://evil.example/steal");
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
  });
});
