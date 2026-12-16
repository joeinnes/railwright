import { useRef } from "react";
import type { TrackPlacement } from "./track-model.js";
import type { Edit } from "./railway-history.js";

export function TrackOperations({
  piece,
  save,
}: {
  piece: TrackPlacement;
  save: (changes: NonNullable<Edit["operations"]>) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label="Block signal"
        aria-pressed={!!piece.signal}
        onClick={() => save({ id: piece.id, signal: !piece.signal })}
      >
        {piece.signal ? "✓ Signal" : "+ Signal"}
      </button>
      <button
        type="button"
        aria-label="Station"
        className="station-trigger"
        aria-pressed={!!piece.station}
        onClick={() => {
          input.current!.value = piece.station ?? "";
          dialog.current!.showModal();
          input.current!.select();
        }}
      >
        {piece.station || "+ Station"}
      </button>
      <dialog
        className="station-editor"
        ref={dialog}
        aria-label="Platform details"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const station = input.current!.value.trim();
            if (!station) return;
            save({ id: piece.id, station });
            dialog.current!.close();
          }}
        >
          <label>
            Station name
            <input
              ref={input}
              maxLength={32}
              required
              pattern=".*\S.*"
              placeholder="Village Green"
            />
          </label>
          <p>
            Stop within 18 mm of the platform marker in Driver Mode to board
            passengers.
          </p>
          <div>
            {piece.station && (
              <button
                className="danger"
                type="button"
                onClick={() => {
                  save({ id: piece.id, station: undefined });
                  dialog.current!.close();
                }}
              >
                Remove station
              </button>
            )}
            <button type="button" onClick={() => dialog.current!.close()}>
              Cancel
            </button>
            <button className="save-station" type="submit">
              Save station
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
