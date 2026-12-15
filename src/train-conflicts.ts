import {
  getDefinition,
  getTrainPose,
  getTrainPoseAtOffset,
  type Point3,
  type TrackPlacement,
  type TrainPlacement,
} from "./track-model";

// Conservative envelopes in mm around the workshop models, including wheels,
// headlights and roof fittings. Like AnimatedTrain, each body stays level.
const HALF_WIDTH = 10;
const HEIGHT = 29;
const COACH_OFFSET = -42;

type Axis = Pick<Point3, "x" | "y">;

function body(pose: Point3 & { heading: number }, halfLength: number) {
  const radians = (pose.heading * Math.PI) / 180;
  const forward = { x: Math.cos(radians), y: Math.sin(radians) };
  const side = { x: -forward.y, y: forward.x };
  return { pose, halfLength, forward, side };
}

type Body = ReturnType<typeof body>;

function dot(a: Axis, b: Axis) {
  return a.x * b.x + a.y * b.y;
}

function radius(vehicle: Body, axis: Axis) {
  return vehicle.halfLength * Math.abs(dot(vehicle.forward, axis)) +
    HALF_WIDTH * Math.abs(dot(vehicle.side, axis));
}

function overlap(a: Body, b: Body) {
  if (Math.abs(a.pose.z - b.pose.z) >= HEIGHT) return false;
  const delta = { x: b.pose.x - a.pose.x, y: b.pose.y - a.pose.y };
  // Separating axis test for two rotated rectangles. Edge contact is clear.
  return [a.forward, a.side, b.forward, b.side].every(
    (axis) => Math.abs(dot(delta, axis)) < radius(a, axis) + radius(b, axis) - 1e-8,
  );
}

/** Current overlaps only. Supply one live placement per train, including parked trains. */
export function getTrainConflicts(
  trains: TrainPlacement[],
  pieces: TrackPlacement[],
): [string, string][] {
  if (trains.length < 2) return [];
  const active = trains.filter((train) => {
    if (train.derailed || !Number.isFinite(train.progress)) return false;
    const piece = pieces.find(({ id }) => id === train.pieceId);
    return piece && getDefinition(piece.kind).paths[train.pathIndex];
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  const footprints = active.map((train) => ({
    id: train.id,
    bodies: [
      body(getTrainPose(train, pieces), 20),
      body(getTrainPoseAtOffset(train, pieces, COACH_OFFSET), 18),
    ],
  }));

  const conflicts: [string, string][] = [];
  for (const [i, a] of footprints.entries()) {
    for (let j = i + 1; j < footprints.length; j++) {
      const b = footprints[j];
      if (a.id !== b.id && a.bodies.some((one) => b.bodies.some((two) => overlap(one, two)))) {
        conflicts.push([a.id, b.id]);
      }
    }
  }
  return conflicts;
}
