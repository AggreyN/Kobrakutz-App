// Service worker: makes the app installable and quick to open.
// Pages and files: try the network first (so updates show right away), fall back to the cache offline.
// /api is never cached, so times and bookings are always live.
const CACHE = "kobrakutz-v6";
const SHELL = ["/", "/index.html", "/confirm.html", "/booked.html", "/account.html", "/reviews.html", "/about.html", "/faq.html", "/privacy.html",
  "/css/style.css", "/js/app.js", "/js/config.js", "/js/book.js", "/js/cuts.js", "/js/confirm.js", "/js/booked.js", "/js/account.js",
  "/js/about.js", "/js/faq.js", "/js/privacy.js", "/js/reviews.js", "/js/vendor/supabase.js", "/icons/icon-192.png",
  "/icons/instagram.svg", "/icons/tiktok.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match("/index.html")))
  );
});
