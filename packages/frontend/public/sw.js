// The hive's notification worker (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md): shows each push
// and opens the page it names on a click: Home for a wait, Settings for the test. Plain JavaScript, served at /sw.js
// with scope /. No fetch handler and no cache.

self.addEventListener("install", () => {
  // A new worker takes over at once, so a changed sw.js reaches the app the next time it opens.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// iOS ends a subscription that gets pushes it doesn't show, so every push shows one, whatever it carried.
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
  event.waitUntil(self.registration.showNotification(title, options));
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
