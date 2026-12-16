import { ServiceTicket } from "./ServiceTicket.js";
import { startAmbience } from "./ambience.js";
import type { Weather } from "./service-drive.js";
import { useEffect, useReducer } from "react";
import type { Driver } from "./driver.js";
import {
  trainSpeedMmPerSecond as rate,
  type TrackPlacement,
} from "./track-model.js";
import "./driver.css";

export function DriverCab({
  driver: d,
  weather,
  setWeather,
  scope,
  pieces,
  exit,
}: {
  driver: Driver;
  weather: Weather;
  setWeather: (next: Weather) => void;
  scope: string;
  pieces: TrackPlacement[];
  exit: () => void;
}) {
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(refresh, 100);
    function key(e: KeyboardEvent) {
      if (
        d.run?.complete ||
        d.run?.failure ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement)?.tagName)
      )
        return;
      if (e.code === "KeyH") d.whistle();
      else if (
        e.code === "Space" &&
        (e.target as HTMLElement)?.tagName !== "BUTTON"
      ) {
        e.preventDefault();
        d.emergency();
      } else return;
      refresh();
    }
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", key);
      d.mute();
    };
  }, [d]);
  const run = d.run;
  const context = d.sound;
  const finished = !!(run?.failure || run?.complete);
  useEffect(() => {
    if (context && context.state !== "closed" && !finished)
      return startAmbience(context, weather);
  }, [context, weather, finished]);
  if (run && finished)
    return <ServiceTicket run={run} scope={scope} exit={exit} />;
  const stop = run?.service.stops[run.index];
  const clock = (seconds: number) =>
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0");
  const { limit = 5, next, ahead = Infinity } = d.route ?? {};
  const warning =
    next !== undefined &&
    d.speed > rate(next) &&
    ahead < d.speed * 1.2 + (d.speed ** 2 - rate(next) ** 2) / 160;
  const { station, signal } = d.operations;
  const red = signal?.aspect === "red";
  const stopAdvice = d.dwell
    ? "Boarding · " +
      Math.ceil(d.dwell) +
      " s · " +
      Math.round(d.stopError) +
      " mm off"
    : d.servedHere
      ? d.signalHold
        ? "Awaiting signal"
        : d.stopError <= 3
          ? "Precise stop · +8"
          : "Ready · +6"
      : station && d.atPlatform
        ? Math.abs(station.distance) < 0.5
          ? "On target · stop"
          : Math.round(Math.abs(station.distance)) +
            " mm " +
            (station.distance < 0 ? "past" : "short") +
            " · stop"
        : station
          ? Math.ceil(station.distance) + " mm · stop within 18 mm"
          : "No stop ahead";
  const angle = (v: number) => -125 + 250 * Math.sqrt(v / rate(5));
  return (
    <>
      <div className="cab-route">
        {run && stop && (
          <div>
            <strong>
              {run.service.name} · {run.index + 1}/{run.service.stops.length}
            </strong>
            <span>
              {pieces.find((piece) => piece.id === stop.pieceId)?.station} · due{" "}
              {clock(stop.seconds)} · {clock(run.elapsed)} elapsed
            </span>
          </div>
        )}
        <select
          aria-label="Weather"
          value={weather}
          onChange={(event) => setWeather(event.target.value as Weather)}
        >
          <option value="clear">Clear</option>
          <option value="rain">Rain</option>
          <option value="mist">Mist</option>
        </select>
      </div>
      <section
        aria-label="Driver cab"
        className="driver-cab"
        onClick={() => refresh()}
      >
        <div className="driver-service">
          <div>
            <strong title={station?.name}>
              {station?.name || "Next station"}
            </strong>
            <span>{stopAdvice}</span>
          </div>
          {signal && (
            <div className="driver-signal" data-aspect={signal.aspect}>
              <strong>
                {signal.aspect} · {Math.ceil(signal.distance)} mm
              </strong>
              <span>
                {d.signalHold
                  ? "Held at red"
                  : d.signalBrake
                    ? "Auto braking"
                    : red
                      ? "Stop ahead"
                      : signal.aspect === "amber"
                        ? "Caution"
                        : "Proceed"}
              </span>
            </div>
          )}
          <output aria-label="Passengers boarded">{d.passengers} aboard</output>
        </div>
        <div className="driver-dial">
          <svg viewBox="-50 -50 100 100" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <g key={n} transform={`rotate(${angle(rate(n))})`}>
                <path d="M0 -44v6" stroke="currentColor" strokeWidth="2" />
                <text
                  transform={`translate(0 -30) rotate(${-angle(rate(n))})`}
                  textAnchor="middle"
                  y="4"
                  fill="currentColor"
                >
                  {n}
                </text>
              </g>
            ))}
            <path
              d="M-2 5L0 -40L2 5Z"
              fill="#c13c1c"
              transform={`rotate(${angle(d.speed)})`}
            />
            <circle r="4" fill="#483322" />
          </svg>
          <output aria-label="Actual speed">{Math.round(d.speed)} mm/s</output>
        </div>
        <div className="driver-info" data-warning={warning}>
          <strong aria-label="Speed limit">{limit}</strong>
          <div>
            {warning
              ? "Brake now"
              : red
                ? d.signalHold
                  ? "Held at red"
                  : d.signalBrake
                    ? "Auto braking"
                    : "Red ahead"
                : next === undefined
                  ? "Clear ahead"
                  : next === 0
                    ? "End of line"
                    : "Limit " + next + " ahead"}
            <small>
              {next !== undefined
                ? Math.ceil(ahead) + " mm · " + (next || "Stop")
                : d.dwell
                  ? "Boarding"
                  : d.brake
                    ? "Braking"
                    : d.throttle
                      ? "Power"
                      : d.speed
                        ? "Coasting"
                        : "Ready"}
            </small>
          </div>
        </div>
        <div className="driver-levers">
          {(["throttle", "brake"] as const).map((k) => (
            <label key={k}>
              {k} {d[k]}
              <input
                type="range"
                aria-label={k === "brake" ? "Brake" : "Power"}
                min={0}
                max={5}
                disabled={k === "throttle" && (!!d.dwell || d.signalHold)}
                value={d[k]}
                onChange={(e) => {
                  d[k] = +e.target.value;
                  if (d[k]) d[k === "brake" ? "throttle" : "brake"] = 0;
                  refresh();
                }}
              />
            </label>
          ))}
        </div>
        <div className="driver-buttons">
          <button
            disabled={!!(d.speed || d.throttle || d.dwell)}
            onClick={() => d.turn(pieces)}
          >
            {d.reverse ? "Forward" : "Reverse"}
          </button>
          <button aria-pressed={d.light} onClick={() => (d.light = !d.light)}>
            Lamp
          </button>
          <button
            aria-pressed={!!d.sound}
            onClick={() => (d.sound ? d.mute() : d.enable())}
          >
            {d.sound ? "Mute" : "Sound"}
          </button>
          <button disabled={!d.sound} onClick={() => d.whistle()}>
            Whistle
          </button>
          <button className="emergency" onClick={() => d.emergency()}>
            Emergency
          </button>
          <button onClick={exit}>Exit cab</button>
        </div>
      </section>
    </>
  );
}
