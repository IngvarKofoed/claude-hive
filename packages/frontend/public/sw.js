// The hive's page worker. Plain JavaScript, served at /sw.js with scope /. It does two things:
//
// - Notifications (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md): it shows each push, and opens
//   the page it names on a click: Home for a wait, Settings for the test.
// - The badge (docs/specs/2026-12-22-home-s-count-as-a-badge-on-the-iphone-ap.md): each push carries its backend's
//   count of Home for this device, which the worker keeps per backend in a cache of its own, `hive-badge`, and sets
//   the app's badge to the sum. The open page writes the same map.
// - The page's copy (docs/specs/2026-12-19-the-app-opens-with-its-backend-down.md): at a Tailscale name only, it keeps
//   the last page the hive's backend answered with in one cache, `hive-page`, so the app opens within NAV_WAIT_MS
//   while that backend is down. A navigation comes from the network first, and from the copy after NAV_WAIT_MS. A
//   hashed /assets/ file comes from the cache first. A copy is saved only whole: its HTML goes under `/` once every
//   /assets/ file it names is cached. Nothing under /api/ is ever handled, so no backend's data is kept on the device.

const CACHE = "hive-page";
// How long a navigation waits for the network before it takes the copy.
const NAV_WAIT_MS = 3000;
// The key the copy's HTML is kept under: every route of the page is the same index.html.
const COPY = "/";
// index.html's marker, `<meta name="hive-page" content="1">`: HTML without it isn't the hive's page.
const MARKER = /<meta\s+name=["']hive-page["']\s+content=["']1["']/i;
// The page's files outside /assets/, served from the network first and kept for when it's down.
const PAGE_FILES = new Set([
  "/favicon.svg",
  "/manifest.webmanifest",
  "/app-icon.svg",
  "/app-icon-192.png",
  "/app-icon-512.png",
  "/apple-touch-icon.png",
  "/apple-touch-icon-120.png",
]);

// The badge's cache, and the key its map of { <backend label>: count } is kept under: the page writes the same.
const BADGE_CACHE = "hive-badge";
const BADGE_KEY = "/badge";

// Set once the origin served another app's page: from then on the worker passes every request through.
let gone = false;

// The rule `canPointElsewhere` (api/backend.ts) applies to the page, and not localhost: https at a name, never at an
// IPv4 or IPv6 literal. Anywhere else the page lists only its own backend, and the worker keeps nothing.
function keepsCopy() {
  const { protocol, hostname } = self.location;
  if (protocol !== "https:") return false;
  return !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) && !hostname.startsWith("[") && !hostname.includes(":") && hostname !== "localhost";
}

function isHtml(response) {
  return (response.headers.get("Content-Type") || "").toLowerCase().includes("text/html");
}

function openCache() {
  return self.caches.open(CACHE);
}

// The cached answer for a path, or undefined, also when the cache can't be read.
function cached(path) {
  return openCache()
    .then((cache) => cache.match(path))
    .catch(() => undefined);
}

// Waits NAV_WAIT_MS for the network's answer, then takes the cached one. An answer in time is used whatever its status.
// With nothing cached, it goes on waiting for the network, and a network failure fails the request, as without a worker.
function networkFirst(answer, fallback) {
  return new Promise((resolve, reject) => {
    let done = false;
    const fallBack = (failure) => {
      fallback().then((hit) => {
        if (done) return;
        if (hit) {
          done = true;
          resolve(hit);
        } else if (failure) {
          done = true;
          reject(failure.error);
        }
      });
    };
    const timer = setTimeout(() => fallBack(null), NAV_WAIT_MS);
    answer.then(
      ({ response }) => {
        clearTimeout(timer);
        if (done) return;
        done = true;
        resolve(response);
      },
      (error) => {
        clearTimeout(timer);
        if (!done) fallBack({ error });
      },
    );
  });
}

// The /assets/ paths a text names in the attributes or url() values `pattern` matches, resolved against `base`.
function assetPaths(text, pattern, base) {
  const paths = new Set();
  for (const match of text.matchAll(pattern)) {
    try {
      const url = new URL(match[1], base);
      if (url.origin === self.location.origin && url.pathname.startsWith("/assets/")) paths.add(url.pathname);
    } catch {
      // Not a URL: not a file of the page.
    }
  }
  return paths;
}

// What the copy is kept with: its type, and the page's framing rules as its backend sent them (app.ts forbids framing on
// every page, so a page opened from the copy can't be framed and clickjacked either), or the backend's own values when
// an answer carried none.
function copyHeaders(response) {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "X-Frame-Options": response.headers.get("X-Frame-Options") || "DENY",
    "Content-Security-Policy": response.headers.get("Content-Security-Policy") || "frame-ancestors 'none'",
  };
}

const ATTRIBUTE = /\s(?:src|href)\s*=\s*["']([^"']+)["']/gi;
const CSS_URL = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;

async function saveNow(html, headers) {
  if (!MARKER.test(html)) throw new Error("Not the hive's page.");
  const cache = await openCache();
  const named = assetPaths(html, ATTRIBUTE, self.location.origin);
  // 1–2: every file the page names, in the cache before the page is. A file that isn't there any more fails the save.
  await Promise.all(
    [...named].map(async (path) => {
      if (await cache.match(path)) return;
      const response = await self.fetch(path);
      if (response.status !== 200 || isHtml(response)) throw new Error(`${path} isn't there.`);
      await cache.put(path, response);
    }),
  );
  // 3: the copy itself, as a fresh answer, so a redirect the fetch followed never reaches a navigation.
  await cache.put(COPY, new Response(html, { headers }));
  // 4: drop every /assets/ file neither the page nor its stylesheets name. The fonts the device fetched stay.
  const keep = new Set(named);
  for (const path of named) {
    if (!path.endsWith(".css")) continue;
    const sheet = await cache.match(path);
    if (!sheet) continue;
    const base = new URL(path, self.location.origin).href;
    for (const font of assetPaths(await sheet.text(), CSS_URL, base)) keep.add(font);
  }
  for (const key of await cache.keys()) {
    const path = new URL(key.url).pathname;
    if (path.startsWith("/assets/") && !keep.has(path)) await cache.delete(key);
  }
}

// One save at a time: a newer one waits for the one before it, so the copy ends as the newest HTML.
let saving = Promise.resolve();
function saveCopy(html, headers) {
  const save = saving.then(() => saveNow(html, headers));
  saving = save.catch(() => {});
  return save;
}

async function saveCopyOf(path) {
  const response = await self.fetch(path);
  if (response.status !== 200 || !isHtml(response)) throw new Error(`${path} answered ${response.status}.`);
  await saveCopy(await response.text(), copyHeaders(response));
}

// The origin now serves another app, as when a port a card's Try it app had is used again: the worker removes its
// cache and itself, so that app never gets the hive's files.
function forget() {
  gone = true;
  return Promise.all([self.caches.delete(CACHE), self.caches.delete(BADGE_CACHE), self.registration.unregister()]);
}

// What a page's HTML answer leaves behind: a copy when it's the hive's page, and no worker when it isn't.
async function keepPage(html) {
  const text = await html.text();
  if (MARKER.test(text)) await saveCopy(text, copyHeaders(html));
  else await forget();
}

function onNavigate(event, request) {
  // The clone is made as the answer arrives, before the page starts reading its body.
  const answer = self.fetch(request).then((response) => ({
    response,
    html: response.status === 200 && isHtml(response) ? response.clone() : null,
  }));
  event.waitUntil(answer.then(({ html }) => html && keepPage(html)).catch(() => {}));
  event.respondWith(networkFirst(answer, () => cached(COPY)));
}

function onPageFile(event, request, path) {
  const answer = self.fetch(request).then((response) => ({
    response,
    keep: response.status === 200 && !isHtml(response) ? response.clone() : null,
  }));
  event.waitUntil(
    answer
      .then(({ keep }) => keep && openCache().then((cache) => cache.put(path, keep)))
      .catch(() => {}),
  );
  event.respondWith(networkFirst(answer, () => cached(path)));
}

function onAsset(event, request, path) {
  // A hashed name's content never changes, so the cache comes first. The backend answers a file it doesn't have with
  // index.html and a 200: an answer in text/html is that page, never the file, and is never kept.
  const answer = cached(path).then((hit) => {
    if (hit) return { response: hit, keep: null };
    return self.fetch(request).then((response) => ({
      response,
      keep: response.status === 200 && !isHtml(response) ? response.clone() : null,
    }));
  });
  event.waitUntil(
    answer
      .then(({ keep }) => keep && openCache().then((cache) => cache.put(path, keep)))
      .catch(() => {}),
  );
  event.respondWith(answer.then(({ response }) => response));
}

self.addEventListener("install", (event) => {
  // A new worker takes over at once, so a changed sw.js reaches the app the next time it opens.
  self.skipWaiting();
  // The first copy, so the first open with this worker already leaves one. A failure never fails the install.
  if (keepsCopy()) event.waitUntil(saveCopyOf(COPY).catch(() => {}));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  if (gone || !keepsCopy()) return;
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  // Another origin is another backend: its answers are its own, and pass through.
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  // The backends' data, and the browser's own update check of this worker, always go to the network.
  if (path === "/api" || path.startsWith("/api/") || path === "/sw.js") return;
  if (request.mode === "navigate") onNavigate(event, request);
  else if (path.startsWith("/assets/")) onAsset(event, request, path);
  else if (PAGE_FILES.has(path)) onPageFile(event, request, path);
});

// The app's badge set to a count: cleared at 0. A browser without the Badging API has neither call.
function showBadge(count) {
  const nav = self.navigator;
  if (!nav) return undefined;
  if (count > 0) return typeof nav.setAppBadge === "function" ? nav.setAppBadge(count) : undefined;
  return typeof nav.clearAppBadge === "function" ? nav.clearAppBadge() : undefined;
}

async function readBadges() {
  const cache = await self.caches.open(BADGE_CACHE);
  const hit = await cache.match(BADGE_KEY);
  if (!hit) return {};
  try {
    const map = await hit.json();
    return map && typeof map === "object" && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

// A note's badge: an object sets its backend's entry and shows the sum of every entry's whole count; null deletes
// the map and clears the badge; anything else, as from an older backend, leaves both alone.
async function applyBadge(badge) {
  if (badge === null) {
    await self.caches.delete(BADGE_CACHE);
    await showBadge(0);
    return;
  }
  if (!badge || typeof badge !== "object") return;
  const { backend, count } = badge;
  if (typeof backend !== "string" || !backend || !Number.isInteger(count) || count < 0) return;
  const map = await readBadges();
  map[backend] = count;
  const cache = await self.caches.open(BADGE_CACHE);
  await cache.put(BADGE_KEY, new Response(JSON.stringify(map), { headers: { "Content-Type": "application/json" } }));
  let sum = 0;
  for (const value of Object.values(map)) if (Number.isInteger(value) && value > 0) sum += value;
  await showBadge(sum);
}

// One badge change at a time, so two pushes close together both land in the map.
let badging = Promise.resolve();
function updateBadge(badge) {
  const run = badging.then(() => applyBadge(badge));
  badging = run.catch(() => {});
  return badging;
}

// iOS ends a subscription that gets pushes it doesn't show, so every push shows one, whatever it carried: the badge
// goes first, and a failure in it never stops the notification.
self.addEventListener("push", (event) => {
  let note = {};
  try {
    note = event.data ? event.data.json() : {};
  } catch {
    note = {};
  }
  if (!note || typeof note !== "object") note = {};
  const title = typeof note.title === "string" && note.title ? note.title : "Claude Hive";
  const body = typeof note.body === "string" && note.body ? note.body : "Open the hive to see what it needs.";
  const path = typeof note.path === "string" && note.path ? note.path : "/";
  const options = { body, icon: "/app-icon-192.png", data: { path } };
  if (typeof note.tag === "string" && note.tag) options.tag = note.tag;
  let badged;
  try {
    badged = "badge" in note ? updateBadge(note.badge) : Promise.resolve();
  } catch {
    badged = Promise.resolve();
  }
  event.waitUntil(badged.catch(() => {}).then(() => self.registration.showNotification(title, options)));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const own = self.location.origin;
  let url;
  try {
    url = new URL((event.notification.data && event.notification.data.path) || "/", own);
  } catch {
    url = null;
  }
  // Another origin is refused: the click opens the hive's own start page instead.
  if (!url || url.origin !== own) url = new URL("/", own);
  const path = url.pathname + url.search + url.hash;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const win = windows.find((w) => w.focused) || windows[0];
      if (win) {
        win.postMessage({ type: "hive-open", path });
        return win.focus();
      }
      return self.clients.openWindow(url.href);
    }),
  );
});
