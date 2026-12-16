import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { validateService, type Service } from "./services.js";
import type { TrackPlacement } from "./track-model.js";
import "./service-menu.css";

type Props = {
  pieces: TrackPlacement[];
  services: Service[];
  save?: (next: Service[]) => Promise<void>;
  start: (service: Service) => void;
  guest?: boolean;
  scope: string;
};

export function ServiceMenu(props: Props) {
  return <Menu key={props.scope} {...props} />;
}

function Menu({ pieces, services, save, start, guest = false }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, edit] = useState<Service>();
  const [removing, confirm] = useState<string>();
  const [pending, busy] = useState(false);
  const [error, report] = useState("");
  const owner = !guest && !!save;
  const stations = open ? pieces.filter((p) => p.station?.trim()) : [];
  const names = new Map(
    stations.map((p, i) => [
      p.id,
      p.station!.trim() +
        (stations.some(
          (q) => q.id !== p.id && q.station?.trim() === p.station?.trim(),
        )
          ? " (" + (i + 1) + ")"
          : ""),
    ]),
  );
  const problem = open && draft && validateService(draft, pieces);
  function reset() {
    edit(undefined);
    confirm(undefined);
    report("");
  }
  async function persist(next: Service[]) {
    if (!owner || !save || pending) return;
    busy(true);
    report("");
    try {
      await save(next);
      reset();
    } catch {
      report("Could not save services. Please try again.");
    } finally {
      busy(false);
    }
  }
  function reorder(i: number, j: number) {
    if (!draft) return;
    const stops = draft.stops.map((stop) => ({ ...stop }));
    [stops[i].pieceId, stops[j].pieceId] = [stops[j].pieceId, stops[i].pieceId];
    edit({ ...draft, stops });
  }
  return (
    <>
      <button
        type="button"
        className="services-trigger"
        aria-haspopup="dialog"
        onClick={() => {
          reset();
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        Services
      </button>
      {createPortal(
        <dialog
          aria-label="Services"
          onClose={() => setOpen(false)}
          onKeyDown={(event) => event.stopPropagation()}
          className="service-menu"
          ref={dialog}
          onCancel={(e) => {
            if (pending) e.preventDefault();
          }}
        >
          <header>
            <h2>{owner && draft ? "Timetable" : "Services"}</h2>
            <button
              type="button"
              disabled={pending}
              aria-label="Close services"
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </header>
          {error && <p role="alert">{error}</p>}
          {owner && draft ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (problem) return;
                const service = { ...draft, name: draft.name.trim() };
                void persist(
                  services.some((s) => s.id === draft.id)
                    ? services.map((s) => (s.id === draft.id ? service : s))
                    : [...services, service],
                );
              }}
            >
              <fieldset disabled={pending}>
                <label>
                  Service name
                  <input
                    required
                    autoFocus
                    maxLength={48}
                    value={draft.name}
                    onChange={(e) => edit({ ...draft, name: e.target.value })}
                  />
                </label>
                <label>
                  Direction
                  <select
                    value={draft.direction}
                    onChange={(e) =>
                      edit({
                        ...draft,
                        direction: e.target.value === "1" ? 1 : -1,
                      })
                    }
                  >
                    <option value="1">Forward</option>
                    <option value="-1">Reverse</option>
                  </select>
                </label>
                <p>
                  Enter arrival times in seconds from departure. Moving a
                  station keeps the timetable in place.
                </p>
                {draft.stops.map((stop, i) => (
                  <div className="service-stop" key={i}>
                    <label>
                      Stop {i + 1}
                      <select
                        required
                        value={stop.pieceId}
                        onChange={(e) =>
                          edit({
                            ...draft,
                            stops: draft.stops.map((s, k) =>
                              k === i ? { ...s, pieceId: e.target.value } : s,
                            ),
                          })
                        }
                      >
                        {!names.has(stop.pieceId) && (
                          <option value={stop.pieceId}>Choose station</option>
                        )}
                        {[...names].map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Arrival {i + 1}
                      <input
                        type="number"
                        aria-label={`Arrival ${i + 1} (seconds)`}
                        disabled={!i}
                        min={i ? 1 : 0}
                        max={3600}
                        required
                        value={Number.isNaN(stop.seconds) ? "" : stop.seconds}
                        onChange={(e) =>
                          edit({
                            ...draft,
                            stops: draft.stops.map((s, k) =>
                              k === i
                                ? { ...s, seconds: e.target.valueAsNumber }
                                : s,
                            ),
                          })
                        }
                      />
                    </label>
                    <div>
                      <button
                        type="button"
                        disabled={!i}
                        aria-label={`Move stop ${i + 1} up`}
                        onClick={() => reorder(i, i - 1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={i === draft.stops.length - 1}
                        aria-label={`Move stop ${i + 1} down`}
                        onClick={() => reorder(i, i + 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        disabled={draft.stops.length <= 2}
                        aria-label={`Remove stop ${i + 1}`}
                        onClick={() =>
                          edit({
                            ...draft,
                            stops: draft.stops
                              .filter((_, k) => k !== i)
                              .map((s, k) => (k ? s : { ...s, seconds: 0 })),
                          })
                        }
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={draft.stops.length >= 20}
                  onClick={() => {
                    const last = draft.stops.at(-1)!;
                    edit({
                      ...draft,
                      stops: [
                        ...draft.stops,
                        {
                          pieceId:
                            stations.find((p) => p.id !== last.pieceId)?.id ??
                            "",
                          seconds: Math.min(3600, last.seconds + 30),
                        },
                      ],
                    });
                  }}
                >
                  Add stop
                </button>
                {problem && <p role="status">{problem}</p>}
                <footer>
                  <button type="button" onClick={reset}>
                    Cancel
                  </button>
                  <button
                    className="primary"
                    disabled={!!problem}
                    type="submit"
                  >
                    Save service
                  </button>
                </footer>
              </fieldset>
            </form>
          ) : (
            <>
              {!services.length && <p>No services scheduled yet.</p>}
              {owner && (
                <>
                  <p>
                    To add a station, open Track, select a piece and choose +
                    Station. Each service needs two stations.
                  </p>
                  <button
                    className="primary"
                    disabled={
                      pending || stations.length < 2 || services.length >= 12
                    }
                    onClick={() => {
                      reset();
                      edit({
                        id: crypto.randomUUID(),
                        name: "",
                        direction: 1,
                        stops: stations
                          .slice(0, 2)
                          .map((p, i) => ({ pieceId: p.id, seconds: i * 30 })),
                      });
                    }}
                  >
                    New service
                  </button>
                  {services.length >= 12 && (
                    <p>All 12 service slots are in use.</p>
                  )}
                </>
              )}
              {open &&
                services.map((service) => {
                  const invalid = validateService(service, pieces);
                  return (
                    <article key={service.id}>
                      <h3>{service.name}</h3>
                      <p>
                        {service.direction === 1 ? "Forward" : "Reverse"} ·{" "}
                        {service.stops
                          .map(
                            (s) =>
                              (names.get(s.pieceId) ?? "Missing station") +
                              " (" +
                              s.seconds +
                              "s)",
                          )
                          .join(" → ")}
                      </p>
                      {invalid && <p role="status">{invalid}</p>}
                      <footer>
                        <button
                          className="primary"
                          disabled={pending || !!invalid}
                          aria-label={"Start " + service.name}
                          onClick={() => {
                            dialog.current?.close();
                            start(service);
                          }}
                        >
                          Start
                        </button>
                        {owner &&
                          (removing === service.id ? (
                            <>
                              <button disabled={pending} onClick={reset}>
                                Cancel
                              </button>
                              <button
                                disabled={pending}
                                onClick={() =>
                                  void persist(
                                    services.filter((s) => s.id !== service.id),
                                  )
                                }
                              >
                                Confirm removal
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                disabled={pending}
                                aria-label={"Edit " + service.name}
                                onClick={() => {
                                  reset();
                                  edit(service);
                                }}
                              >
                                Edit
                              </button>
                              <button
                                disabled={pending}
                                aria-label={"Remove " + service.name}
                                onClick={() => {
                                  reset();
                                  confirm(service.id);
                                }}
                              >
                                Remove
                              </button>
                            </>
                          ))}
                      </footer>
                    </article>
                  );
                })}
            </>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
