// BTSPath service worker: makes the site work offline and installable.
//
// There are two kinds of caches:
// - APP: the site itself (HTML, CSS, JS, data). Its name contains VERSION, so a new VERSION = a new, clean copy.
//   Network first: always fresh when online, cached copy when offline.
// - FILES: course and exam PDFs, and the quizzes a student keeps offline. Its name NEVER changes,
//   so students do not lose their files when the site is updated.
//
// Change VERSION every time you change files in assets/ or data/.

const VERSION = "btspath-v34";
const APP = `${VERSION}-app`;
const FILES = "btspath-files"; // same name in assets/js/offline.js
const KEEP = [APP, FILES];

const SHELL = [
  "./", "index.html", "manifest.webmanifest",
  "assets/css/style.css",
  "assets/js/app.js", "assets/js/store.js", "assets/js/quiz.js", "assets/js/icons.js",
  "assets/js/config.js", "assets/js/subnet.js", "assets/js/terminal.js", "assets/js/offline.js",
  "assets/js/workshop.js", "assets/js/lib/sql-wasm.js", "assets/js/lib/sql-wasm.wasm",
  "assets/fonts/atkinson-400.woff2", "assets/fonts/atkinson-700.woff2", "assets/fonts/bricolage-700.woff2", "assets/fonts/jetbrains.woff2",
  "assets/img/logo.svg", "assets/img/icon-192.png",
  "data/manifest.json", "data/exams.json", "data/topics.json", "data/quizzes/index.json", "data/labs/index.json",
  "data/db/workshop.json", "data/db/access.json", "data/db/base_bts.sql", "data/db/td_exemple.sql",
];

self.addEventListener("install", (e) => {
  // one put() per file (cache.addAll fails as a whole if two installs overlap)
  e.waitUntil(caches.open(APP).then((c) => Promise.all(SHELL.map((url) =>
    fetch(url, { cache: "reload" }).then((res) => { if (res.ok) return c.put(url, res); })))));
  // No skipWaiting() here: the new version waits until the student clicks "Reload" (see app.js).
});

self.addEventListener("message", (e) => {
  if (e.data === "skip-waiting") self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    // only our own caches: other sites can share the same address (github.io)
    const old = (await caches.keys()).filter((k) => k.startsWith("btspath-") && !KEEP.includes(k));
    for (const name of old) {
      if (name.endsWith("-files")) await moveFiles(name); // V1 kept PDFs in "btspath-vN-files"
      await caches.delete(name);
    }
    await self.clients.claim();
    refreshSavedQuizzes().catch(() => {});
  })());
});

async function moveFiles(name) {
  const from = await caches.open(name), to = await caches.open(FILES);
  for (const req of await from.keys()) {
    if (await to.match(req)) continue;
    const res = await from.match(req);
    if (res) await to.put(req, res);
  }
}

// Quizzes kept offline may have changed in this version: download them again.
async function refreshSavedQuizzes() {
  const c = await caches.open(FILES);
  for (const req of await c.keys()) {
    if (!req.url.includes("/data/")) continue;
    const res = await fetch(req.url, { cache: "reload" });
    if (res.ok) await c.put(req, res);
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin !== location.origin) return;

  if (url.pathname.includes("/resources/") || url.pathname.includes("/pdf/")) { // pdf/ = PDF copies of the PowerPoint courses
    if (req.cache === "reload") return; // offline.js wants a fresh copy: do not answer from the cache
    // PDF viewers sometimes ask for byte ranges: answer from cache if we have the whole file.
    if (req.headers.has("range")) {
      e.respondWith(caches.match(url.href, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
      return;
    }
    e.respondWith(cacheFirst(req, FILES));
    return;
  }
  e.respondWith(networkFirst(req));
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) {
    // a full disk must not stop the student from opening the file
    cache.put(req, res.clone()).catch(() => {});
  }
  return res;
}

async function networkFirst(req) {
  try {
    // no-cache = ask the server if the file changed. Without it, the browser can reuse old files for some minutes
    // after an update, and mix old and new code.
    const res = await fetch(req, { cache: "no-cache" });
    if (res.ok && res.status === 200) (await caches.open(APP)).put(req, res.clone()).catch(() => {});
    return res;
  } catch {
    const hit = (await (await caches.open(APP)).match(req, { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true }));
    if (hit) return hit;
    if (req.mode === "navigate") return (await caches.open(APP)).match("index.html");
    throw new Error("offline");
  }
}
