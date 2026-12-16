import {
  advanceTrain,
  getWorldPaths,
  trainSpeedMmPerSecond,
  type TrackPlacement,
  type TrainPlacement,
} from "./track-model.js";

// Driver.step checkpoints at 0.5 s. Leave room for a late frame, quantization
// and a little network jitter, but don't animate a distant re-placement.
const interval = 0.5;
const maxTravel = trainSpeedMmPerSecond(5) * (interval + 0.15);

function samePath(a: TrainPlacement, b: TrainPlacement) {
  return a.pieceId === b.pieceId && a.pathIndex === b.pathIndex && a.direction === b.direction;
}

// Walk the same route as the driver. Measuring along the rail keeps mixed
// lengths, ramps, curves and reversed joints at a consistent playback speed.
function travel(from: TrainPlacement, to: TrainPlacement, pieces: TrackPlacement[]) {
  let current = from;
  let total = 0;
  while (total <= maxTravel) {
    const piece = pieces.find((p) => p.id === current.pieceId);
    const path = piece && getWorldPaths(piece)[current.pathIndex];
    if (!path) return;
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      length += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }
    if (!(length > 0)) return;
    if (samePath(current, to)) {
      const remaining = (to.progress - current.progress) * current.direction * length;
      return remaining >= 0 && total + remaining <= maxTravel ? total + remaining : undefined;
    }
    const end = current.direction === 1 ? 1 : 0;
    total += Math.abs(end - current.progress) * length;
    if (total > maxTravel) return;
    // Step just over the joint to resolve the active branch, then count
    // the next path from its exact entrance.
    const next = advanceTrain({ ...current, progress: end }, pieces, 0.001);
    if (next.pieceId === current.pieceId) return;
    current = { ...next, progress: next.direction === 1 ? 0 : 1 };
  }
}

export class RemoteTrainMotion {
  private sample?: TrainPlacement;
  private segment?: {
    from: TrainPlacement;
    distance: number;
    elapsed: number;
    pieces: TrackPlacement[];
  };
  private displayed?: TrainPlacement;

  frame(train: TrainPlacement, pieces: TrackPlacement[], delta: number, freePlay: TrainPlacement) {
    const previous = this.sample;
    this.sample = train;
    // A Free Play stop can reach us before its final saved position. Keep
    // the existing simulator's displayed pose until the checkpoint arrives.
    if (train.derailed || (train.speed ?? 0) > 0 || (previous?.speed ?? 0) > 0) {
      this.segment = undefined;
      this.displayed = freePlay;
      return freePlay;
    }
    if (!previous || previous.id !== train.id || previous.derailed) {
      this.segment = undefined;
    } else if (!samePath(previous, train) || previous.progress !== train.progress) {
      const from = this.displayed ?? previous;
      const distance = travel(from, train, pieces);
      this.segment = distance ? { from, distance, elapsed: 0, pieces } : undefined;
    }
    // A track edit can remove the source path or redirect the active branch.
    // Never continue along a route that no longer reaches the checkpoint.
    if (this.segment && this.segment.pieces !== pieces) {
      const distance = travel(this.segment.from, train, pieces);
      if (!distance) this.segment = undefined;
      else {
        this.segment.pieces = pieces;
        this.segment.distance = distance;
      }
    }
    const segment = this.segment;
    if (segment) {
      segment.elapsed += delta;
      if (segment.elapsed < interval) {
        const pose = advanceTrain(
          segment.from,
          pieces,
          (segment.distance * segment.elapsed) / interval,
        );
        this.displayed = {
          ...train,
          pieceId: pose.pieceId,
          pathIndex: pose.pathIndex,
          direction: pose.direction,
          progress: pose.progress,
        };
        return this.displayed;
      }
      this.segment = undefined;
    }
    this.displayed = freePlay;
    return freePlay;
  }
}
