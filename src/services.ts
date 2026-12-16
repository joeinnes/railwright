import type { Driver } from "./driver.js";
import {
  getActivePathIndex,
  routePaths,
  type TrackPlacement,
} from "./track-model.js";

export type Service = {
  id: string;
  name: string;
  direction: 1 | -1;
  stops: { pieceId: string; seconds: number }[];
};

function nonblank(value: unknown, limit = Infinity): value is string {
  return typeof value === "string" && value.length <= limit && !!value.trim();
}

function structureError(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return "Invalid service.";
  const { id, name, direction, stops } = value as Partial<Service>;
  if (!nonblank(id, 64)) return "Use a service ID of 1–64 characters.";
  if (!nonblank(name, 48)) return "Enter a service name of 1–48 characters.";
  if (direction !== 1 && direction !== -1)
    return "Choose a departure direction.";
  if (!Array.isArray(stops) || stops.length < 2 || stops.length > 20)
    return "Choose between 2 and 20 stops.";
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i];
    if (
      !stop ||
      typeof stop !== "object" ||
      Array.isArray(stop) ||
      !nonblank(stop.pieceId)
    )
      return `Choose a station for stop ${i + 1}.`;
    if (i && stop.pieceId === stops[i - 1].pieceId)
      return "Consecutive stops must use different stations.";
    if (!i && stop.seconds !== 0)
      return "The first arrival must be at 0 seconds.";
    if (
      !Number.isInteger(stop.seconds) ||
      stop.seconds > 3600 ||
      (i && stop.seconds <= stops[i - 1].seconds)
    )
      return "Use increasing whole arrival times up to 3600 seconds.";
  }
}

export function isService(value: unknown): value is Service {
  return structureError(value) === undefined;
}

type Segment = {
  id: string;
  pathIndex: number;
  direction: 1 | -1;
  length: number;
  station?: string;
};

// Restart the bounded route walk at each scheduled stop, carrying the actual
// entry direction across reversed joins. This permits any number of laps.
function itinerary(
  service: Service,
  pieces: TrackPlacement[],
): Segment[] | string {
  const stations = new Map(
    pieces.filter((p) => nonblank(p.station)).map((p) => [p.id, p]),
  );
  const path: Segment[] = [];
  let direction = service.direction;
  for (const [i, stop] of service.stops.entries()) {
    const target = stations.get(stop.pieceId);
    if (!target) return `Stop ${i + 1} needs a named station.`;
    const from = i ? stations.get(service.stops[i - 1].pieceId)! : target;
    let reached = false;
    for (const step of routePaths(
      from,
      getActivePathIndex(from),
      direction,
      0.5,
      pieces,
    )) {
      if (i && step.midpoint === 0) continue;
      reached = step.active && step.piece.id === target.id;
      path.push({
        id: step.piece.id,
        pathIndex: step.pathIndex,
        direction: step.direction,
        length: step.length,
        station: reached ? target.station!.trim() : undefined,
      });
      if (reached) {
        direction = step.direction;
        break;
      }
    }
    if (!reached)
      return `Cannot reach ${target.station} from ${from.station} on the selected route.`;
  }
  return path;
}

export function validateService(
  value: unknown,
  pieces: TrackPlacement[],
): string | undefined {
  if (!isService(value)) return structureError(value);
  const path = itinerary(value, pieces);
  if (typeof path === "string") return path;
}

type StopResult = {
  name: string;
  arrival: number;
  target: number;
  errorMm: number;
  points: number;
};

export class ServiceRun {
  elapsed = 0;
  index = 0;
  complete = false;
  score = 0;
  results: StopResult[] = [];
  failure?: string;
  private path: Segment[] = [];
  private cursor = 0;
  private passengers = 0;
  private arrival?: number;
  private peakBrake = 0;
  private previousSpeed = 0;

  constructor(
    readonly service: Service,
    pieces: TrackPlacement[],
  ) {
    const path = structureError(service) ?? itinerary(service, pieces);
    if (typeof path === "string") this.failure = path;
    else this.path = path;
  }

  /** Observe a fresh driver's state immediately after each step. */
  tick(dt: number, driver: Driver): void {
    if (this.complete || this.failure || !Number.isFinite(dt) || dt <= 0)
      return;
    const before = this.elapsed;
    this.elapsed += dt;
    const boarded = driver.passengers > this.passengers;
    this.passengers = driver.passengers;
    if (this.previousSpeed > 0 || driver.speed > 0)
      this.peakBrake = Math.max(this.peakBrake, driver.brake);
    this.previousSpeed = driver.speed;

    const train = driver.train;
    let segment = this.path[this.cursor];
    while (
      segment &&
      (segment.id !== train.pieceId || segment.pathIndex !== train.pathIndex)
    ) {
      if (
        segment.station &&
        segment.id === this.service.stops[this.index].pieceId
      ) {
        this.failure = `Missed ${segment.station}.`;
        return;
      }
      segment = this.path[++this.cursor];
    }
    if (!segment || train.direction !== segment.direction || train.derailed) {
      this.failure = "Train left the scheduled route.";
      return;
    }
    const stop = this.service.stops[this.index];
    if (!segment.station || segment.id !== stop.pieceId) return;
    const past = (train.progress - 0.5) * segment.direction * segment.length;
    if (past > 18 + 1e-9) {
      this.failure = `Missed ${segment.station}.`;
      return;
    }
    if (driver.operations.station?.id !== stop.pieceId || !driver.servedHere)
      return;
    // Boarding starts at the beginning of the frame. Dwell time counts towards
    // the next arrival, but never makes the current arrival three seconds late.
    this.arrival ??= before;
    if (!boarded || driver.dwell > 0) return;

    const target = stop.seconds;
    const arrival = this.arrival;
    const errorMm = driver.stopError;
    // 50 for timing (10 s tolerance), 30 for centring, 20 for smooth braking.
    const timing = Math.max(0, 50 - 5 * Math.abs(arrival - target));
    const precision = Math.max(0, 30 * (1 - errorMm / 18));
    const smooth = this.peakBrake >= 5 ? 0 : this.peakBrake >= 4 ? 10 : 20;
    const points = Math.round(timing + precision + smooth);
    this.results.push({
      name: segment.station,
      arrival,
      target,
      errorMm,
      points,
    });
    this.index++;
    this.score = Math.round(
      this.results.reduce((sum, result) => sum + result.points, 0) / this.index,
    );
    this.complete = this.index === this.service.stops.length;
    this.arrival = undefined;
    this.peakBrake = 0;
  }
}
