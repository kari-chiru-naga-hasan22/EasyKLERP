const CACHE_NAME = "easyklerp-shell-v3";
const SHELL_ASSETS = ["/", "/manifest.json", "/icon-192.png", "/icon-512.png"];
const MAX_ENTRIES = 80;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isHtml = (response) => (response.headers.get("content-type") || "").includes("text/html");

async function save(key, response) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, response);
    // Files of old versions are never asked for again, so drop the oldest ones
    const keys = await cache.keys();
    const assets = keys.filter((k) => new URL(k.url).pathname.startsWith("/assets/"));
    await Promise.all(
      assets.slice(0, Math.max(0, assets.length - MAX_ENTRIES)).map((k) => cache.delete(k))
    );
  } catch {
    // Storage is full or blocked: the app still works online
  }
}

// The page itself always comes from the network when possible. An old copy would ask for
// script files that no longer exist after an update, which showed a blank page.
async function openPage(request) {
  try {
    const response = await fetch(request);
    if (response.ok && isHtml(response)) {
      await save("/", response.clone());
    }
    return response;
  } catch (error) {
    const saved = await caches.match("/");
    if (saved) return saved;
    throw error;
  }
}

// File names in /assets/ change with their content, so a saved copy is always right
async function openAsset(request) {
  const saved = await caches.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok && response.type === "basic" && !isHtml(response)) {
    await save(request, response.clone());
  }
  return response;
}

async function openOther(event) {
  const { request } = event;
  const saved = await caches.match(request);
  const update = fetch(request).then(async (response) => {
    if (response.ok && response.type === "basic" && !isHtml(response)) {
      await save(request, response.clone());
    }
    return response;
  });
  if (!saved) return update;
  event.waitUntil(update.catch(() => {}));
  return saved;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // CRITICAL: Never cache POST requests or /api/* endpoints (preserve cookies & live data)
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(openPage(request));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(openAsset(request));
  } else {
    event.respondWith(openOther(event));
  }
});
