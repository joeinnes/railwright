import { useMemo, useSyncExternalStore } from "react";
import type { JazzClient } from "jazz-tools/react";
import type { TrackPieceRow } from "../railway.js";

type Db = JazzClient["db"];

// Jazz can briefly publish the previous row between local deletion and server
// acknowledgement. Track IDs are unique within a database, across all layouts.
function createStore() {
  const listeners = new Set<() => void>();
  let pending = new Map<string, symbol>();
  function publish(next: typeof pending) {
    pending = next;
    listeners.forEach((listener) => listener());
  }
  return {
    snapshot: () => pending,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    track(removed: string[], restored: string[], confirmation: Promise<unknown>) {
      const token = Symbol();
      const next = new Map(pending);
      removed.forEach((id) => next.set(id, token));
      restored.forEach((id) => next.delete(id));
      publish(next);
      const release = () => {
        const remaining = new Map(pending);
        for (const id of removed) {
          if (remaining.get(id) === token) remaining.delete(id);
        }
        if (remaining.size !== pending.size) publish(remaining);
      };
      void confirmation.then(release, release);
    },
  };
}

const stores = new WeakMap<Db, ReturnType<typeof createStore>>();
export function pendingTrackRemovals(db: Db) {
  let store = stores.get(db);
  if (!store) {
    store = createStore();
    stores.set(db, store);
  }
  return store;
}

export function useVisibleTrackRows(db: Db, rows: TrackPieceRow[] | undefined) {
  const store = pendingTrackRemovals(db);
  const pending = useSyncExternalStore(store.subscribe, store.snapshot);
  return useMemo(
    () => pending.size ? rows?.filter(({ id }) => !pending.has(id)) : rows,
    [pending, rows],
  );
}
