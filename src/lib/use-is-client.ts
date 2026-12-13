import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** False during SSR and hydration, true afterwards. Gate browser-only state on it. */
export function useIsClient() {
  return useSyncExternalStore(noop, () => true, () => false);
}
