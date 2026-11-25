const cacheName = "pocket-tactician-v28";
const shell = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.mjs",
  "./ui.mjs",
  "./builder.mjs",
  "./player-profiles.mjs",
  "./custom-player.mjs",
  "./custom-form.mjs",
  "./custom-form.css",
  "./squads.mjs",
  "./tactics-note.mjs",
  "./team-workspace.mjs",
  "./matchcast.mjs",
  "./match-pitch.mjs",
  "./matchcast.css",
  "./admin.mjs",
  "./roster-import.mjs",
  "./admin.css",
  "./simulation.mjs",
  "./report.mjs",
  "./views.mjs",
  "./report.css",
  "./manifest.webmanifest",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/stadium.jpg",
];
const appPaths = new Set(
  shell.map((path) => new URL(path, self.registration.scope).pathname),
);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName)
    .then((cache) => cache.addAll(shell))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const oldCaches = (await caches.keys())
      .filter((key) => key !== cacheName && key.startsWith("pocket-tactician-"));
    await Promise.all(oldCaches.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !appPaths.has(url.pathname)) return;

  event.respondWith((async () => {
    const cacheKey = new URL(url.pathname, url.origin).href;
    try {
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(cacheName);
        await cache.put(cacheKey, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      return await caches.match(cacheKey) ?? Response.error();
    }
  })());
});
