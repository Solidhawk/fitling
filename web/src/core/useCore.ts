import { useEffect, useState, useSyncExternalStore } from "react";
import { type FitlingCore, loadCore } from "./fitlingCore";

let loading: Promise<FitlingCore> | undefined;
let loaded = false;

/** How far the download of the rules is, from 0 to 1; undefined while the size is not known (UNFORGET A14). */
let progress: number | undefined;
const listeners = new Set<() => void>();

function report(next: number | undefined) {
  progress = next;
  for (const listener of listeners) listener();
}

/** The body of the response, reporting how much of it came in. */
async function download(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  const total = Number(response.headers.get("Content-Length")) || undefined;
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(await response.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let received = 0;
  report(total ? 0 : undefined);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    // A server that packs the file again on the way sends more than its length says: never past the end.
    if (total) report(Math.min(received / total, 1));
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/**
 * The rules, loaded once: the gzipped WebAssembly (3.8 MB instead of 13), unpacked in the browser. A server
 * that already unpacked it (Content-Encoding) hands over the plain module, which starts with "\0asm".
 */
export function core(): Promise<FitlingCore> {
  loading ??= (async () => {
    // The rules of this build: their version in the address, the copy the service worker keeps for it.
    const response = await fetch(`${import.meta.env.BASE_URL}fitling-core.wasm.gz?v=${__CORE_VERSION__}`);
    if (!response.ok) throw new Error(`fitling-core: ${response.status}`);
    const bytes = await download(response);
    const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
    const wasm = isGzip
      ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
      : bytes.buffer;
    const rules = await loadCore(wasm);
    loaded = true;
    report(1);
    return rules;
  })().catch((error: unknown) => {
    // Not kept: the next call downloads again.
    loading = undefined;
    report(undefined);
    throw error;
  });
  return loading;
}

/** How far the rules came in, for the screen that waits for them; undefined while that is not known. */
export function useCoreProgress(): number | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => progress,
  );
}

/** The rules for a screen: undefined until loaded. */
export function useCore(): FitlingCore | undefined {
  const [loaded, setLoaded] = useState<FitlingCore>();
  useEffect(() => {
    let current = true;
    // A failure is shown by the app (useCoreFailure); the screen keeps waiting.
    core().then(
      (value) => current && setLoaded(value),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return loaded;
}

/**
 * Whether the rules are there, or could not be downloaded (a weak connection, a browser without DecompressionStream),
 * and a way to try again. The app then shows "no connection" instead of a screen that waits for ever.
 */
export function useCoreFailure(active: boolean): { loaded: boolean; failed: boolean; retry: () => void } {
  const [isLoaded, setLoaded] = useState(loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    let current = true;
    core().then(
      () => {
        if (!current) return;
        setLoaded(true);
        setFailed(false);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [active, attempt]);
  return { loaded: isLoaded, failed, retry: () => setAttempt((count) => count + 1) };
}
