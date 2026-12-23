// Offline cache for the app shell, plus reminder notifications. API calls always go to the network so tasks are never served stale.
const CACHE = "quadrant-v22";
const ASSETS = ["./", "index.html", "theme.js", "sync.js", "routes.js", "icons.js", "goals.js", "today.js", "task-form.js", "dictation.js", "app.js", "manifest.webmanifest", "icon.svg", "fonts/atkinson-hyperlegible-next-latin.woff2", "fonts/familjen-grotesk-latin.woff2"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).pathname.startsWith("/api/")) return;
  // Offline, every page address (/work, /personal/goals, …) opens the same cached app shell.
  const offline = () => caches.match(e.request).then(hit => hit || (e.request.mode === "navigate" ? caches.match("./") : undefined));
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(offline));
});

function readPush(data) {
  try { return data.json(); } catch { return { title: "Quadrant", body: data ? data.text() : "" }; }
}

// Every push must show a notification: iOS withdraws the permission from sites that receive pushes silently.
self.addEventListener("push", e => {
  const { title, body, url } = readPush(e.data);
  e.waitUntil(self.registration.showNotification(title || "Quadrant", { body: body || "", icon: "icon.svg", badge: "icon.svg", data: { url: url || "/" } }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
    const open = windows.find(w => w.url.startsWith(self.location.origin));
    return open ? open.focus() : self.clients.openWindow(target);
  }));
});
