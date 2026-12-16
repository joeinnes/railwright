import { useEffect, useReducer } from "react";
import type { Driver } from "./driver.js";
import {
  trainSpeedMmPerSecond as rate,
  type TrackPlacement,
} from "./track-model.js";
import "./driver.css";

export function DriverCab({
  driver: d,
  pieces,
  exit,
}: {
  driver: Driver;
  pieces: TrackPlacement[];
  exit: () => void;
}) {
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(refresh, 100);
    function key(e: KeyboardEvent) {
      if (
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
  const { limit = 5, next, ahead = Infinity } = d.route ?? {};
  const warning =
    next !== undefined &&
    d.speed > rate(next) &&
    ahead < d.speed * 1.2 + (d.speed ** 2 - rate(next) ** 2) / 160;
  const angle = (v: number) => -125 + 250 * Math.sqrt(v / rate(5));
  return (
    <section
      aria-label="Driver cab"
      className="driver-cab"
      onClick={() => refresh()}
    >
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
            : next === undefined
              ? "Clear ahead"
              : next === 0
                ? "End of line"
                : "Limit " + next + " ahead"}
          <small>
            {next !== undefined
              ? Math.ceil(ahead) + " mm · " + (next || "Stop")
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
          disabled={!!(d.speed || d.throttle)}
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
  );
}
