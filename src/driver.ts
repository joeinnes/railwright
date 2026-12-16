import {
  advanceTrain,
  driverRoute,
  trainSpeedMmPerSecond as rate,
  type TrackPlacement,
  type TrainPlacement,
} from "./track-model.js";

export function velocity(
  v: number,
  throttle: number,
  brake: number,
  grade: number,
  mass: number,
  dt: number,
) {
  const target = rate(throttle);
  const effort = brake ? -brake * 28 : v < target ? 52 / mass : -10;
  const result = Math.max(0, Math.min(rate(5), v + (effort - grade * 80) * dt));
  // Hold the selected speed on level track. Lowering power lets the train coast.
  if (!brake && throttle && (v - target) * (result - target) <= 0)
    return target;
  return result;
}

type Operations = {
  signal?: { id: string; aspect: "red" | "amber" | "green"; distance: number };
  station?: { id: string; name: string; distance: number };
};

const platformRadius = 18;
const signalMargin = 8;
const serviceBrake = 80; // mm/s²

export class Driver {
  run?: import("./services.js").ServiceRun;
  operations: Operations = {};
  passengers = 0;
  dwell = 0;
  stopError = 0;
  signalBrake = false;
  signalHold = false;
  private served?: string;
  private sinceStop = 0;
  private whistlePending = false;

  get atPlatform() {
    const station = this.operations.station;
    return !!station && Math.abs(station.distance) <= platformRadius;
  }

  get servedHere() {
    return this.atPlatform && this.served === this.operations.station?.id;
  }

  private board(dt: number) {
    const station = this.operations.station;
    if (
      this.sinceStop > 2 * platformRadius ||
      (station &&
        station.id === this.served &&
        station.distance > 2 * platformRadius)
    ) {
      this.served = undefined;
    }
    if (
      !this.speed &&
      !this.dwell &&
      station &&
      this.atPlatform &&
      !this.servedHere
    ) {
      this.served = station.id;
      this.stopError = Math.abs(station.distance);
      this.sinceStop = 0;
      this.dwell = 3;
    }
    if (this.dwell && !this.servedHere) {
      this.dwell = 0;
      this.served = undefined;
    }
    if (this.dwell) {
      this.throttle = 0;
      this.dwell = Math.max(0, this.dwell - dt);
      if (this.dwell < 1e-8) {
        this.dwell = 0;
        this.passengers += this.stopError <= 3 ? 8 : 6;
        this.whistlePending = true;
      }
    }
    if (this.whistlePending && !this.signalHold) {
      this.whistlePending = false;
      this.whistle();
    }
  }

  speed = 0;
  throttle = 0;
  brake = 0;
  reverse = false;
  light = false;
  train: TrainPlacement;
  route: ReturnType<typeof driverRoute>;
  sound?: AudioContext;
  private checkpoint = 0;
  private pulse = 0;
  private failed = false;
  constructor(train: TrainPlacement, pieces: TrackPlacement[]) {
    this.train = { ...train, runningDirection: 1, speed: 0 };
    this.route = driverRoute(this.train, pieces);
  }
  turn(pieces: TrackPlacement[]) {
    if (this.speed || this.throttle || this.dwell) return;
    this.reverse = !this.reverse;
    this.train = {
      ...this.train,
      direction: this.train.direction === 1 ? -1 : 1,
    };
    this.route = driverRoute(this.train, pieces);
  }
  mute() {
    if (this.sound) void this.sound.close();
    this.sound = undefined;
  }
  enable() {
    if (!window.AudioContext) return;
    try {
      const context = (this.sound ??= new AudioContext());
      // Leaving the cab can close a context while autoplay permission is pending.
      void context.resume().catch(() => {
        if (this.sound === context) this.mute();
      });
    } catch {
      // Driving still works when the browser has exhausted its audio contexts.
      this.sound = undefined;
    }
  }
  tone(hz: number, duration: number, volume: number, delay = 0) {
    const ctx = this.sound;
    if (!ctx || ctx.state !== "running") return;
    const oscillator = ctx.createOscillator(),
      gain = ctx.createGain();
    const start = ctx.currentTime + delay;
    oscillator.type = "triangle";
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }
  whistle() {
    this.tone(523, 0.85, 0.12);
    this.tone(659, 0.78, 0.07);
    this.tone(784, 0.85, 0.04);
  }
  emergency() {
    this.throttle = 0;
    this.brake = 5;
    this.tone(1150, 0.46, 0.06);
    this.tone(1185, 0.35, 0.04);
  }
  step(
    pieces: TrackPlacement[],
    dt: number,
    save?: (train: TrainPlacement) => void,
    fail?: (train: TrainPlacement) => void,
  ) {
    if (this.failed) return;
    const signal = this.operations.signal;
    const clearance =
      signal?.aspect === "red"
        ? Math.max(0, signal.distance - signalMargin)
        : Infinity;
    this.signalHold = clearance <= 0.01 && this.speed === 0;
    this.signalBrake = false;
    this.board(dt);
    if (this.signalHold) this.throttle = 0;
    if (this.signalHold || this.dwell) return;
    const prev = this.train;
    const mass =
      prev.style === "freight" ? 1.5 : prev.style === "tram" ? 0.8 : 1;
    const old = this.speed;
    this.speed = velocity(
      old,
      this.throttle,
      this.brake,
      this.route?.grade ?? 0,
      mass,
      dt,
    );
    // Leave enough space after this frame for a full stop at service deceleration.
    // (old + v) * dt / 2 + v² / (2a) <= clearance
    const half = (serviceBrake * dt) / 2;
    const safeSpeed = Math.max(
      0,
      Math.sqrt(
        Math.max(0, half ** 2 + 2 * serviceBrake * clearance - 2 * half * old),
      ) - half,
    );
    if (this.speed > safeSpeed) {
      this.signalBrake = true;
      this.speed = safeSpeed;
    }
    // A signal may have turned red within stopping distance since the last frame.
    const travel = Math.min(clearance, ((old + this.speed) * dt) / 2);
    if (clearance - travel <= 0.01) {
      this.signalHold = true;
      this.speed = this.throttle = 0;
    }
    this.sinceStop += travel;
    if (!travel && old) save?.(this.train);
    if (!travel) return;
    this.train = advanceTrain(prev, pieces, travel);
    if (prev.pieceId !== this.train.pieceId) {
      this.tone(170, 0.085, 0.14);
      this.tone(125, 0.08, 0.09, 0.044);
    }
    this.pulse += travel;
    if (this.pulse >= 36) {
      this.pulse %= 36;
      this.tone(65, 0.16, 0.075);
    }
    this.checkpoint += dt;
    if (prev.pieceId !== this.train.pieceId || this.checkpoint >= 0.5) {
      this.route = driverRoute(this.train, pieces);
    } else if (this.route)
      this.route.ahead = Math.max(0, this.route.ahead - travel);
    if (this.speed > rate(this.route?.limit ?? 5) + 0.001) {
      this.failed = true;
      fail?.(this.train);
      return;
    }
    if (this.route?.next === 0 && this.route.ahead <= 0.0001) {
      this.speed = this.throttle = 0;
      this.brake = 3;
    }
    if (this.checkpoint >= 0.5 || !this.speed) {
      this.checkpoint = 0;
      save?.(this.train);
    }
  }
}
