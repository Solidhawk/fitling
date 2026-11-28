import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { workerSource } from "./serviceWorker.mjs";

// web/sw.js itself, run with a stand-in for the browser around it: its caches, the network, notifications and the
// app's windows. Playwright can reach a worker's push and its install only partly (offline.spec.ts).

const template = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const scope = "https://example.test/fitling/";

function key(request) {
  return typeof request === "string" ? new URL(request, scope).href : request.url;
}

afterEach(() => {
  vi.useRealTimers();
});

/**
 * One build's worker in a browser that already has the caches in `earlier` (name → urls), with the media of version
 * `media`; `answer` stands in for the network (by default it answers at once).
 */
function worker({ files = ["./", "assets/index-new.js"], earlier = {}, media = "m1", answer } = {}) {
  const listeners = {};
  const stores = new Map(Object.entries(earlier).map(([name, urls]) => [name, new Map(urls.map((url) => [key(url), `${name} ${url}`]))]));
  const shown = [];
  const opened = [];
  const windows = [];
  const fetched = [];
  const store = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const entries = stores.get(name);
    return {
      match: async (request) => entries.get(key(request)),
      put: async (request, response) => entries.set(key(request), response),
      addAll: async (requests) => {
        for (const request of requests) {
          fetched.push({ url: key(request), cache: request.cache });
          entries.set(key(request), `network ${key(request)}`);
        }
      },
    };
  };
  const caches = {
    open: async (name) => store(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (request, options) => {
      for (const [name, entries] of stores) {
        if (options?.cacheName && options.cacheName !== name) continue;
        if (entries.has(key(request))) return entries.get(key(request));
      }
      return undefined;
    },
  };
  const self = {
    location: new URL(`${scope}sw.js`),
    registration: { scope, showNotification: async (title, options) => shown.push([title, options]) },
    clients: {
      claim: async () => undefined,
      matchAll: async () => windows,
      openWindow: async (url) => opened.push(url),
    },
    skipWaiting: async () => undefined,
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
  };
  class ScopedRequest extends Request {
    constructor(input, init) {
      super(typeof input === "string" ? new URL(input, self.location) : input, init);
    }
  }
  const network = async (request, init) => {
    fetched.push({ url: key(request), cache: init?.cache ?? request.cache });
    return answer ? answer(key(request)) : `network ${key(request)}`;
  };
  const source = workerSource(template, files, { contents: [], media });
  new Function("self", "caches", "fetch", "Request", "Response", source)(self, caches, network, ScopedRequest, Response);

  /** Fires an event and waits for what the worker hands to waitUntil or respondWith. */
  async function fire(type, event = {}) {
    const waits = [];
    listeners[type]({ ...event, waitUntil: (promise) => waits.push(promise), respondWith: (promise) => waits.push(promise) });
    return (await Promise.all(waits))[0];
  }
  return { fire, stores, shown, opened, windows, fetched };
}

test("installKeepsFreshCopiesOfThisBuild", async () => {
  const sw = worker({ files: ["./", "assets/index-new.js", "fitling-core.wasm.gz?v=abc"] });
  await sw.fire("install");
  // The page past the browser's own cache: one from before a deploy would otherwise be kept as this build's page. A
  // file with its version in its address may come from that cache: the page has just downloaded it (UNFORGET A14).
  expect(sw.fetched).toEqual([
    { url: scope, cache: "reload" },
    { url: `${scope}assets/index-new.js`, cache: "force-cache" },
    { url: `${scope}fitling-core.wasm.gz?v=abc`, cache: "force-cache" },
  ]);
});

// The rules of a new build that did not change them are on the device already: taken over from the build before,
// not downloaded again (4 MB, review of Fable 5.2 on PR #74).
test("anUnchangedVersionedFileComesFromTheBuildBefore", async () => {
  const files = ["./", "assets/index-new.js", "fitling-core.wasm.gz?v=abc"];
  const sw = worker({ files, earlier: { "fitling-shell-old": ["fitling-core.wasm.gz?v=abc"] } });
  await sw.fire("install");
  expect(sw.fetched.map((request) => request.url)).toEqual([scope, `${scope}assets/index-new.js`]);
  const [, shell] = [...sw.stores].find(([name]) => name.startsWith("fitling-shell-") && name !== "fitling-shell-old");
  expect(shell.get(`${scope}fitling-core.wasm.gz?v=abc`)).toBe("fitling-shell-old fitling-core.wasm.gz?v=abc");
});

test("thePageComesFreshFromTheServerAndFromTheDeviceWithoutIt", async () => {
  const sw = worker();
  await sw.fire("install");
  const page = { method: "GET", url: scope, mode: "navigate" };
  expect(await sw.fire("fetch", { request: page })).toBe(`network ${scope}`);
  expect(sw.fetched.at(-1)).toEqual({ url: scope, cache: "no-cache" });
});

test("aPageStillOnTheBuildBeforeKeepsItsFiles", async () => {
  const sw = worker({
    earlier: {
      "fitling-shell-oldest": ["./", "assets/index-oldest.js"],
      "fitling-shell-before": ["./", "assets/index-before.js", "assets/scan-before.js"],
      "fitling-media-before": ["partners/owl.png"],
    },
  });
  await sw.fire("install");
  await sw.fire("activate");
  // The build before stays one round, for a page still open on it; older shells and earlier media go.
  expect([...sw.stores.keys()].filter((name) => !name.startsWith("fitling-media-"))).toEqual(
    expect.arrayContaining(["fitling-shell-before"]),
  );
  expect(sw.stores.has("fitling-shell-oldest")).toBe(false);
  expect(sw.stores.has("fitling-media-before")).toBe(false);
  // That page loads the scanner it had not loaded yet: from its own build, not a 404 of the new site.
  const part = { method: "GET", url: `${scope}assets/scan-before.js`, mode: "cors" };
  expect(await sw.fire("fetch", { request: part })).toBe(`fitling-shell-before assets/scan-before.js`);
});

test("aPushShowsTheNameAndWhatThePartnerSays", async () => {
  const sw = worker();
  await sw.fire("push", { data: { json: () => ({ title: "Uiltje", body: "Nog niets gegeten vandaag?" }) } });
  expect(sw.shown).toEqual([["Uiltje", { body: "Nog niets gegeten vandaag?", icon: "icons/icon-192.png" }]]);
});

test("everyPushShowsSomething", async () => {
  // A browser that gets pushes it never sees may stop sending them (userVisibleOnly).
  const sw = worker();
  await sw.fire("push", {
    data: {
      json: () => {
        throw new SyntaxError("not JSON");
      },
    },
  });
  await sw.fire("push", {});
  expect(sw.shown).toEqual([
    ["Fitling", { icon: "icons/icon-192.png" }],
    ["Fitling", { icon: "icons/icon-192.png" }],
  ]);
});

test("tappingTheReminderOpensTheApp", async () => {
  const sw = worker();
  const closed = [];
  const notification = { close: () => closed.push(true) };
  await sw.fire("notificationclick", { notification });
  expect(sw.opened).toEqual([scope]);
  const focused = [];
  sw.windows.push({ url: `${scope}?tab=partner`, focus: async () => focused.push(true) });
  await sw.fire("notificationclick", { notification });
  expect(focused).toEqual([true]);
  expect(sw.opened).toEqual([scope]);
  expect(closed).toEqual([true, true]);
});

// The partners, exercise sheets and recipe photos (up to 37 MB) are kept across builds while they stay the same: a new
// build of the app alone does not fetch them all again (UNFORGET S50).
test("theMediaStayWhenOnlyTheAppChanges", async () => {
  const sw = worker({ earlier: { "fitling-media-m1": ["partners/owl.png"], "fitling-media-m0": ["partners/owl.png"] } });
  await sw.fire("install");
  await sw.fire("activate");
  expect(sw.stores.has("fitling-media-m1")).toBe(true);
  expect(sw.stores.has("fitling-media-m0")).toBe(false);
  const owl = { method: "GET", url: `${scope}partners/owl.png`, mode: "no-cors" };
  expect(await sw.fire("fetch", { request: owl })).toBe("fitling-media-m1 partners/owl.png");
});

// A network that does not answer (wifi without internet): after four seconds the app opens from the device, as it
// does without a connection, instead of a white screen that waits (UNFORGET S50).
test("aNetworkThatDoesNotAnswerOpensTheKeptPage", async () => {
  vi.useFakeTimers();
  const sw = worker({ answer: () => new Promise(() => {}) });
  await sw.fire("install");
  const page = { method: "GET", url: scope, mode: "navigate" };
  const answered = sw.fire("fetch", { request: page });
  let settled = false;
  void answered.then(() => {
    settled = true;
  });
  // Not before the four seconds: until then the server may still answer.
  await vi.advanceTimersByTimeAsync(3_999);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  // The page kept at install (the stand-in labels what it fetched then "network").
  expect(await answered).toBe(`network ${scope}`);
});

// Without a kept page there is nothing better than the network: a slow answer is still waited for.
test("aSlowNetworkIsWaitedForWithoutAKeptPage", async () => {
  vi.useFakeTimers();
  const sw = worker({ answer: (url) => new Promise((resolve) => setTimeout(() => resolve(`slow ${url}`), 6_000)) });
  const page = { method: "GET", url: scope, mode: "navigate" };
  const answered = sw.fire("fetch", { request: page });
  await vi.advanceTimersByTimeAsync(6_000);
  expect(await answered).toBe(`slow ${scope}`);
});

// The media are kept across builds: the first copy comes past the browser's own cache, so a picture changed in a deploy
// is not kept from just before it (review of PR #57).
test("mediaComeFreshFromTheServerTheFirstTime", async () => {
  const sw = worker();
  await sw.fire("install");
  const owl = { method: "GET", url: `${scope}partners/owl.png`, mode: "no-cors" };
  expect(await sw.fire("fetch", { request: owl })).toBe(`network ${scope}partners/owl.png`);
  expect(sw.fetched.at(-1)).toEqual({ url: `${scope}partners/owl.png`, cache: "no-cache" });
});
