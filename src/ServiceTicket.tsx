import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ServiceRun } from "./services.js";
import "./service-ticket.css";

export function ServiceTicket({
  run,
  exit,
  scope,
}: {
  run: ServiceRun;
  exit: () => void;
  scope: string;
}) {
  const { service, score, complete, failure } = run;
  const key =
    "railwright:best:" +
    JSON.stringify([
      scope,
      service.id,
      service.name,
      service.direction,
      service.stops.map((s) => [s.pieceId, s.seconds]),
    ]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [best, setBest] = useState<number | null>();
  useEffect(() => {
    const ticket = dialog.current!;
    ticket.showModal();
    return () => ticket.close();
  }, []);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      const previous =
        raw !== null &&
        raw.trim() &&
        Number.isFinite(+raw) &&
        +raw >= 0 &&
        +raw <= 100
          ? +raw
          : null;
      if (complete && !failure && (previous === null || score > previous)) {
        localStorage.setItem(key, String(score));
        setBest(score);
      } else setBest(previous);
    } catch {
      setBest(undefined);
    }
  }, [key, score, complete, failure]);
  return createPortal(
    <dialog
      className="service-ticket"
      aria-label="Service ticket"
      onKeyDown={(event) => event.stopPropagation()}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        exit();
      }}
    >
      <header>
        Railwright ·{" "}
        {failure || !complete ? "Service incomplete" : "Service complete"}
      </header>
      <h2>{service.name}</h2>
      {failure && <p role="alert">{failure}</p>}
      <div className="ticket-score">
        <strong data-testid="service-score">{score} / 100</strong>
        <span data-testid="service-best">
          Personal best ·{" "}
          {best === undefined
            ? "Storage unavailable"
            : best === null
              ? "No completed run"
              : best + " / 100"}
        </span>
      </div>
      <p>
        {run.results.length} of {service.stops.length} stops ·{" "}
        {run.elapsed.toFixed(1)} s elapsed
      </p>
      {!!run.results.length && (
        <table aria-label="Stop results">
          <thead>
            <tr>
              <th>Station</th>
              <th>Due</th>
              <th>Arrival</th>
              <th>Offset</th>
              <th>Pts</th>
            </tr>
          </thead>
          <tbody>
            {run.results.map((r, i) => (
              <tr key={i}>
                <th scope="row">{r.name}</th>
                <td>{r.target}s</td>
                <td>{r.arrival.toFixed(1)}s</td>
                <td>{r.errorMm.toFixed(1)} mm</td>
                <td>{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={exit}>
        Exit service
      </button>
    </dialog>,
    document.body,
  );
}
