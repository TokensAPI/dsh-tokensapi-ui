import { useSyncExternalStore } from "react";
import { productVersion, type ProductIdentity } from "../../shared/product-identity.ts";

let version: string | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setVersion(next: string | undefined): void {
  if (next === version) return;
  version = next;
  for (const listener of listeners) listener();
}

/** Installed product version for the sidebar wordmark; undefined where the shell does not report one. */
export function useProductVersion(): string | undefined {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

/**
 * Read the product identity once per connection. A Host that does not serve the
 * channel (an older plugin build, or DSH 0.2.1 without the variable) leaves the
 * version unknown, and the wordmark shows the name alone.
 */
export function observeProductIdentity(options: {
  read: () => Promise<ProductIdentity>;
  onConnectionReset: (listener: () => void) => () => void;
}): () => void {
  let revision = 0;
  const load = (): void => {
    const current = ++revision;
    options.read()
      .then((identity) => { if (current === revision) setVersion(productVersion(identity?.version)); })
      .catch(() => { /* unknown version: name only */ });
  };
  load();
  const stop = options.onConnectionReset(load);
  return () => {
    revision++;
    stop();
  };
}

/** `major.minor.patch` of a release version, for the space beside the wordmark. */
export function shortVersion(version: string): string {
  return /^\d+\.\d+\.\d+/u.exec(version)?.[0] ?? version;
}

/** Test seam. */
export function resetProductIdentity(): void {
  setVersion(undefined);
}
