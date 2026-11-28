// The service worker of Fitling on the web (phase 7): the app and its rules stay on the device, so the app opens
// without a connection, as on the iPhone. The build fills in the files, the build id and the version of the media
// (scripts/serviceWorker.mjs). Supabase and every other host are never touched: what the server says always comes
// from the server.
const build = "__BUILD__";
const shell = [/*__SHELL__*/];
const shellCache = `fitling-shell-${build}`;
// Their own version, from their content: a new build of the app alone keeps them (UNFORGET S50).
const mediaCache = `fitling-media-${"__MEDIA__"}`;
/** Partners, exercise sheets and recipe photos: kept once shown (37 MB in all, so never all at once). */
const media = /\/(partners|exercises|recipes)\//;
/** How long the page waits for the server before it opens from the device (wifi without internet). */
const navigationTimeout = 4_000;

/** A file whose address holds its version: the rules (?v=) and the bundle Vite names after its content. */
const versioned = (file) => file.includes("?v=") || file.startsWith("assets/");

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      // The page past the browser's own cache: one from before a deploy would otherwise be kept as this build's page.
      // A file with its version in its address is the same wherever it comes from: a build before that had it hands
      // it over, else the copy the page just downloaded is kept, not downloaded again (4 MB of rules, UNFORGET A14).
      const cache = await caches.open(shellCache);
      const fresh = [];
      for (const file of shell) {
        const kept = versioned(file) ? await caches.match(file, found) : undefined;
        if (kept) await cache.put(file, kept);
        else fresh.push(new Request(file, { cache: versioned(file) ? "force-cache" : "reload" }));
      }
      await cache.addAll(fresh);
      await self.skipWaiting();
    })(),
  );
});

// A new build takes over at once. The shell of the build before stays one round longer, for a page that is still open
// on it and has yet to load a part (the scanner); older shells and media of another version go. Every file of a build
// has its build in its name or address, so old rules never meet new code.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      const before = names.filter((name) => name.startsWith("fitling-shell-") && name !== shellCache).at(-1);
      for (const name of names) {
        if (name.startsWith("fitling-") && name !== shellCache && name !== mediaCache && name !== before) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

// Kept answers are found past Vary. Matched on Vary, the script and style kept at install were not found without a
// connection (S51: Chrome 157 with vite preview, which sends "Vary: Origin"; Vite loads both with crossorigin). What is
// kept here is the same whoever asks for it; the address, with its version, still has to match.
const found = { ignoreVary: true };

async function fromCache(request, cacheName, keep) {
  const cache = await caches.open(cacheName);
  // This build first; a page still on the build before finds its own files in that one.
  const kept = (await cache.match(request, found)) ?? (await caches.match(request, found));
  if (kept) return kept;
  // Media are kept across builds: their first copy comes past the browser's own cache, not from just before a deploy.
  const response = await fetch(request, keep ? { cache: "no-cache" } : undefined);
  if (keep && response.ok) await cache.put(request, response.clone());
  return response;
}

/**
 * The page from the server when there is one, checked past the browser's cache so a new build shows at once; without
 * a connection the one kept, and also when the server does not answer within `navigationTimeout` while one is kept.
 * Without a kept page the server is waited for, however long it takes.
 */
async function page(request) {
  const kept = () => caches.match(self.registration.scope, { ...found, cacheName: shellCache });
  const network = fetch(request, { cache: "no-cache" });
  // Answered from the device first, the network's answer may still fail later: nobody waits for it then.
  network.catch(() => undefined);
  const late = Symbol("late");
  let timer;
  const waited = new Promise((resolve) => {
    timer = setTimeout(() => resolve(late), navigationTimeout);
  });
  try {
    const first = await Promise.race([network, waited]);
    if (first !== late) return first;
    return (await kept()) ?? (await network);
  } catch {
    return (await kept()) ?? Response.error();
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (request.mode === "navigate") {
    event.respondWith(page(request));
    return;
  }
  event.respondWith(fromCache(request, media.test(url.pathname) ? mediaCache : shellCache, media.test(url.pathname)));
});

// A reminder of the partner (send-reminders): its name as the title, what it says as the text. Every push shows
// something: a browser that gets pushes it never sees may stop sending them.
self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data ? event.data.json() : undefined;
  } catch {
    message = undefined;
  }
  const icon = "icons/icon-192.png";
  const readable = typeof message?.title === "string" && typeof message?.body === "string";
  event.waitUntil(
    readable
      ? self.registration.showNotification(message.title, { body: message.body, icon })
      : self.registration.showNotification("Fitling", { icon }),
  );
});

// Tapping it opens the app, or brings it to the front when it is open.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => client.url.startsWith(self.registration.scope));
      if (open) await open.focus();
      else await self.clients.openWindow(self.registration.scope);
    })(),
  );
});
