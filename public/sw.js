/**
 * TECH//NEXUS service worker.
 *
 * Scope is deliberately narrow: cache the app shell and static assets so the
 * PWA opens instantly and degrades to a readable offline screen. Article data
 * is user-scoped and changes constantly, so navigations are always network-first
 * — a cached feed that silently shows yesterday's news would be worse than an
 * honest offline notice.
 */
const VERSION = "technexus-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;

const SHELL_ASSETS = ["/offline", "/icon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses — they are user-scoped and time-sensitive.
  if (url.pathname.startsWith("/api/")) return;

  // Navigations: network-first, falling back to the offline shell.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match("/offline");
        return (
          cached ??
          new Response("<h1>Offline</h1>", {
            status: 503,
            headers: { "content-type": "text/html" },
          })
        );
      }),
    );
    return;
  }

  // Build output and icons: cache-first, they are content-hashed or stable.
  if (url.pathname.startsWith("/_next/static/") || /\.(svg|png|woff2?|ico)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

/**
 * Push notification handling.
 *
 * The delivery path (VAPID keys, a push service, subscription storage) is not
 * wired up — this is the client half of that architecture, ready for it.
 */
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "TECH//NEXUS", body: event.data.text() };
  }

  event.waitUntil(
    self.registration.showNotification(payload.title ?? "TECH//NEXUS", {
      body: payload.body ?? "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: payload.tag ?? "technexus",
      data: { url: payload.url ?? "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url ?? "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(target) && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
