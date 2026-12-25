// Files kept offline: course PDFs, exams and quizzes.
// They live in one cache whose name never changes (sw.js uses the same name).

const CACHE = "btspath-files";
const abs = (path) => new URL(path, document.baseURI).href;

// The Cache API only exists on https:// and localhost.
export const supported = "caches" in window && "serviceWorker" in navigator;

let saved = new Set(); // full addresses of the saved files

export async function refresh() {
  if (!supported) return;
  saved = new Set((await (await caches.open(CACHE)).keys()).map((req) => req.url));
}

// paths: one or more files that go together (e.g. an exam and its solution)
export const isSaved = (paths) => paths.length > 0 && paths.every((p) => saved.has(abs(p)));

export async function save(paths) {
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to delete the files by itself
  const cache = await caches.open(CACHE);
  for (const url of paths.map(abs)) {
    if (saved.has(url)) continue;
    const res = await fetch(url, { cache: "reload" });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    await cache.put(url, res);
    saved.add(url);
  }
}

export async function remove(paths) {
  const cache = await caches.open(CACHE);
  for (const url of paths.map(abs)) { await cache.delete(url); saved.delete(url); }
}

// [{ url, size }] with the size in bytes
export async function list() {
  if (!supported) return [];
  const cache = await caches.open(CACHE);
  return Promise.all((await cache.keys()).map(async (req) => ({ url: req.url, size: (await (await cache.match(req)).blob()).size })));
}

export async function clear() {
  await caches.delete(CACHE);
  saved = new Set();
}

// When a course file is replaced by a new one, its size changes: download it again.
// sizes: Map(path -> size in bytes) from the lists in data/.
export async function updateChanged(sizes) {
  if (!supported || !navigator.onLine) return;
  const expected = new Map([...sizes].map(([path, size]) => [abs(path), size]));
  const cache = await caches.open(CACHE);
  for (const { url, size } of await list()) {
    if (!expected.has(url) || expected.get(url) === size) continue;
    const res = await fetch(url, { cache: "reload" });
    if (res.ok) await cache.put(url, res);
  }
}
