import { useEffect, useMemo, useReducer, useRef } from "react";
import type { JazzClient } from "jazz-tools/react";
import { RailwayHistory, type Edit } from "./railway-history.js";

export function useRailwayHistory(
  db: JazzClient["db"],
  layoutId: string | undefined,
  joinCode: string | undefined,
  actorId: string | undefined,
  enabled: boolean,
  reportError: (error: unknown) => void,
  select: (id: string | undefined) => void,
) {
  const store = useMemo(
    () =>
      layoutId && joinCode && actorId
        ? new RailwayHistory({ db, layoutId, joinCode, actorId })
        : undefined,
    [db, layoutId, joinCode, actorId],
  );
  const current = useRef(store);
  useEffect(() => {
    current.current = store;
    return () => {
      current.current = undefined;
    };
  }, [store]);
  const [, refresh] = useReducer((n) => n + 1, 0);
  const run = (command: Edit | "undo" | "redo", selectCreated = false, onSaved?: () => void) => {
    if (!enabled || !store) return;
    const task = store.run(command);
    if (typeof command === "string") refresh();
    void task.then(
      (id) => {
        if (current.current !== store) return;
        if (selectCreated) select(id);
        onSaved?.();
        refresh();
      },
      (error) => {
        if (current.current !== store) return;
        refresh();
        reportError(error);
      },
    );
    return task;
  };
  const undo = () => run("undo");
  const redo = () => run("redo");
  const canUndo = enabled && !!store?.canUndo;
  const canRedo = enabled && !!store?.canRedo;
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey)
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.closest("input, textarea, select, [role=textbox]"))
      )
        return;
      const key = event.key.toLowerCase();
      if (key !== "z" && !(key === "y" && !event.shiftKey)) return;
      const forward = key === "y" || event.shiftKey;
      if (forward ? !canRedo : !canUndo) return;
      event.preventDefault();
      if (forward) redo();
      else undo();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });
  return { run, undo, redo, canUndo, canRedo, pending: store?.isReplaying };
}

export function UndoRedoControls({
  undo,
  redo,
  canUndo,
  canRedo,
}: Pick<ReturnType<typeof useRailwayHistory>, "undo" | "redo" | "canUndo" | "canRedo">) {
  return (
    <>
      <button
        type="button"
        aria-label="Undo"
        title="Undo (Ctrl/⌘ Z)"
        disabled={!canUndo}
        style={{ width: 38, fontSize: 18, padding: 4 }}
        onClick={undo}
      >
        ↶
      </button>
      <button
        type="button"
        aria-label="Redo"
        title="Redo (Ctrl/⌘ Shift Z)"
        disabled={!canRedo}
        style={{ width: 38, fontSize: 18, padding: 4 }}
        onClick={redo}
      >
        ↷
      </button>
    </>
  );
}
