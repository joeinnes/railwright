export type TrackKind =
  | "straight-mini"
  | "straight-short"
  | "straight-medium"
  | "straight-long"
  | "converter-mm"
  | "converter-ff"
  | "curve-short"
  | "curve-large"
  | "curve-ascending"
  | "switch-straight"
  | "switch-curved"
  | "crossing"
  | "junction-t"
  | "junction-y"
  | "switch-three-way"
  | "turntable"
  | "ascending";

export type Point3 = { x: number; y: number; z: number };
export type Connector = Point3 & {
  heading: number;
  gender: "male" | "female";
};

export type TrackDefinition = {
  kind: TrackKind;
  label: string;
  group: "Straights" | "Curves" | "Junctions" | "Levels";
  description: string;
  paths: Point3[][];
  connectors: Connector[];
  routeLabels?: string[];
};

export type TrackPlacement = {
  id: string;
  kind: TrackKind;
  x: number;
  y: number;
  z: number;
  rotation: number;
  flipped?: boolean;
  mirrored?: boolean;
  polaritySwapped?: boolean;
  route?: number;
  signal?: boolean;
  station?: string;
};

export type TrainPlacement = {
  id: string;
  pieceId: string;
  pathIndex: number;
  progress: number;
  direction: 1 | -1;
  speed?: number;
  runningDirection?: 1 | -1;
  derailed?: boolean;
  style?: TrainStyle;
  ownerId?: string;
};

export type TrainStyle = "classic" | "freight" | "city" | "passenger" | "bullet" | "tram";

export const LANDSCAPE_GRID_SIZE = 108;

export function getLandscapeCellId(layoutId: string, gridX: number, gridY: number): string {
  const coordinate = (value: number): string => (value >>> 0).toString(16).padStart(8, "0");
  const raw = `${layoutId.replaceAll("-", "").slice(0, 16)}${coordinate(gridX)}${coordinate(gridY)}`;
  const hex = `${raw.slice(0, 12)}8${raw.slice(13, 16)}8${raw.slice(17)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const point = (x: number, y = 0, z = 0): Point3 => ({ x, y, z });

function straight(
  kind: TrackKind,
  label: string,
  length: number,
  genders: [Connector["gender"], Connector["gender"]] = ["female", "male"],
): TrackDefinition {
  return {
    kind,
    label,
    group: "Straights",
    description: `${length} mm`,
    paths: [[point(-length / 2), point(length / 2)]],
    connectors: [
      { ...point(-length / 2), heading: 180, gender: genders[0] },
      { ...point(length / 2), heading: 0, gender: genders[1] },
    ],
  };
}

function arc(radius: number, degrees: number, startX = 0): Point3[] {
  return Array.from({ length: 33 }, (_, index) => {
    const angle = ((degrees * index) / 32 / 180) * Math.PI;
    return point(startX + radius * Math.sin(angle), radius * (1 - Math.cos(angle)));
  });
}

function curved(kind: TrackKind, label: string, radius: number, rise = 0): TrackDefinition {
  const path = arc(radius, 45).map(({ x, y }, index, points) => {
    const last = points.length - 1;
    const progress = Math.min(1, Math.max(0, (index - 1) / (last - 2)));
    const easedRise = progress * progress * (3 - 2 * progress);
    return point(x, y, rise * easedRise);
  });
  const middle = {
    x: (path[0].x + path.at(-1)!.x) / 2,
    y: (path[0].y + path.at(-1)!.y) / 2,
  };
  const centred = path.map(({ x, y, z }) => point(x - middle.x, y - middle.y, z));
  return {
    kind,
    label,
    group: rise ? "Levels" : "Curves",
    description: `${radius} mm radius · 45°${rise ? ` · rises ${rise} mm` : ""}`,
    paths: [centred],
    connectors: [
      { ...centred[0], heading: 180, gender: "female" },
      { ...centred.at(-1)!, heading: 45, gender: "male" },
    ],
  };
}

const straightSwitchPath = [point(-108), point(108)];
const straightSwitchBranch = arc(216, 45, -108);
const curvedSwitchOuter = arc(216, 45);
const curvedSwitchInner = arc(108, 45);
const mirroredPath = (path: Point3[]): Point3[] => path.map(({ x, y, z }) => point(x, -y, z));
const tJunctionTurn = arc(108, 90, -108);
const tJunctionTurnRight = tJunctionTurn.map(({ x, y, z }) => point(-x || 0, y, z));
const junctionBranch = arc(216, 45, -108);
const junctionBranchRight = mirroredPath(junctionBranch);
const turntablePoint = (degrees: number): Point3 => {
  const angle = (degrees / 180) * Math.PI;
  return point(Math.cos(angle) * 90, Math.sin(angle) * 90);
};
const turntablePaths = [0, 45, 90, 135].map((angle) => [
  turntablePoint(angle + 180),
  turntablePoint(angle),
]);
const turntableConnectors: Connector[] = Array.from({ length: 8 }, (_, index) => ({
  ...turntablePoint(index * 45),
  heading: index * 45,
  gender: index % 2 === 0 ? "male" : "female",
}));

export const TRACK_CATALOGUE: TrackDefinition[] = [
  straight("straight-mini", "Mini straight", 54),
  straight("straight-short", "Short straight", 108),
  straight("straight-medium", "Medium straight", 144),
  straight("straight-long", "Long straight", 216),
  straight("converter-mm", "Male–male converter", 54, ["male", "male"]),
  straight("converter-ff", "Female–female converter", 54, ["female", "female"]),
  curved("curve-short", "Short curve", 108),
  curved("curve-large", "Large curve", 216),
  curved("curve-ascending", "Ascending curve", 216, 48),
  {
    kind: "switch-straight",
    label: "Straight switch",
    group: "Junctions",
    description: "Straight and 45° routes",
    paths: [straightSwitchPath, straightSwitchBranch],
    routeLabels: ["Main", "Branch"],
    connectors: [
      { ...straightSwitchPath[0], heading: 180, gender: "female" },
      { ...straightSwitchPath[1], heading: 0, gender: "male" },
      { ...straightSwitchBranch.at(-1)!, heading: 45, gender: "male" },
    ],
  },
  {
    kind: "switch-curved",
    label: "Curved switch",
    group: "Junctions",
    description: "Two 45° radii",
    paths: [curvedSwitchOuter, curvedSwitchInner],
    routeLabels: ["Outer", "Inner"],
    connectors: [
      { ...curvedSwitchOuter[0], heading: 180, gender: "female" },
      { ...curvedSwitchOuter.at(-1)!, heading: 45, gender: "male" },
      { ...curvedSwitchInner.at(-1)!, heading: 45, gender: "male" },
    ],
  },
  {
    kind: "crossing",
    label: "Railway crossing",
    group: "Junctions",
    description: "90° crossing",
    paths: [
      [point(-72), point(72)],
      [point(0, -72), point(0, 72)],
    ],
    connectors: [
      { ...point(-72), heading: 180, gender: "female" },
      { ...point(72), heading: 0, gender: "male" },
      { ...point(0, -72), heading: 270, gender: "female" },
      { ...point(0, 72), heading: 90, gender: "male" },
    ],
  },
  {
    kind: "junction-t",
    label: "T-junction",
    group: "Junctions",
    description: "Three connected routes",
    paths: [straightSwitchPath, tJunctionTurn, tJunctionTurnRight],
    routeLabels: ["Crossbar", "Left turn", "Right turn"],
    connectors: [
      { ...straightSwitchPath[0], heading: 180, gender: "female" },
      { ...straightSwitchPath.at(-1)!, heading: 0, gender: "male" },
      { ...tJunctionTurn.at(-1)!, heading: 90, gender: "male" },
    ],
  },
  {
    kind: "junction-y",
    label: "Y-junction",
    group: "Junctions",
    description: "Left and right 45° routes",
    paths: [junctionBranch, junctionBranchRight],
    routeLabels: ["Left", "Right"],
    connectors: [
      { ...junctionBranch[0], heading: 180, gender: "female" },
      { ...junctionBranch.at(-1)!, heading: 45, gender: "male" },
      { ...junctionBranchRight.at(-1)!, heading: 315, gender: "male" },
    ],
  },
  {
    kind: "switch-three-way",
    label: "Three-way switch",
    group: "Junctions",
    description: "Straight, left and right routes",
    paths: [straightSwitchPath, junctionBranch, junctionBranchRight],
    routeLabels: ["Main", "Left", "Right"],
    connectors: [
      { ...straightSwitchPath[0], heading: 180, gender: "female" },
      { ...straightSwitchPath.at(-1)!, heading: 0, gender: "male" },
      { ...junctionBranch.at(-1)!, heading: 45, gender: "male" },
      { ...junctionBranchRight.at(-1)!, heading: 315, gender: "male" },
    ],
  },
  {
    kind: "turntable",
    label: "Turntable",
    group: "Junctions",
    description: "Eight approaches · rotating bridge",
    paths: turntablePaths,
    routeLabels: ["0°", "45°", "90°", "135°"],
    connectors: turntableConnectors,
  },
  {
    kind: "ascending",
    label: "Ascending track",
    group: "Levels",
    description: "216 mm · rises 48 mm",
    paths: [[point(-108), point(108, 0, 48)]],
    connectors: [
      { ...point(-108), heading: 180, gender: "female" },
      { ...point(108, 0, 48), heading: 0, gender: "male" },
    ],
  },
];

const DEFINITIONS = new Map(TRACK_CATALOGUE.map((definition) => [definition.kind, definition]));

export function getDefinition(kind: TrackKind): TrackDefinition {
  const definition = DEFINITIONS.get(kind);
  if (!definition) throw new Error(`Unknown track kind: ${kind}`);
  return definition;
}

const radians = (degrees: number): number => (degrees / 180) * Math.PI;
const normaliseAngle = (degrees: number): number => ((degrees % 360) + 360) % 360;
const cleanCoordinate = (value: number): number => Number(value.toFixed(10));
const CONNECTOR_GRACE = 4;
const HEADING_GRACE = 3;

const placedGender = (
  gender: Connector["gender"],
  placement: TrackPlacement,
): Connector["gender"] =>
  placement.polaritySwapped ? (gender === "male" ? "female" : "male") : gender;

const placedHeading = (heading: number, placement: TrackPlacement): number =>
  normaliseAngle((placement.mirrored ? -heading : heading) + placement.rotation);

function transformPoint(local: Point3, placement: TrackPlacement): Point3 {
  const angle = radians(placement.rotation);
  const definition = getDefinition(placement.kind);
  const height = Math.max(
    0,
    ...definition.paths.flat().map(({ z }) => z),
    ...definition.connectors.map(({ z }) => z),
  );
  const localZ = placement.flipped ? height - local.z : local.z;
  const localY = placement.mirrored ? -local.y : local.y;
  return {
    x: placement.x + local.x * Math.cos(angle) - localY * Math.sin(angle),
    y: placement.y + local.x * Math.sin(angle) + localY * Math.cos(angle),
    z: placement.z + localZ,
  };
}

export function getWorldConnectors(placement: TrackPlacement): Connector[] {
  return getDefinition(placement.kind).connectors.map((connector) => ({
    ...transformPoint(connector, placement),
    heading: placedHeading(connector.heading, placement),
    gender: placedGender(connector.gender, placement),
  }));
}

export function getTrackSupportPosts(placement: TrackPlacement): Point3[] {
  const connectors = getWorldConnectors(placement);
  const raisedEnd = Math.max(...connectors.map(({ z }) => z));
  if (raisedEnd <= 0) return [];

  return connectors
    .filter(({ z }) => z === raisedEnd)
    .flatMap((connector) => {
      const angle = radians(connector.heading);
      const centre = {
        x: connector.x - Math.cos(angle) * 12,
        y: connector.y - Math.sin(angle) * 12,
      };
      return [-11, 11].map((offset) => ({
        x: Number((centre.x - Math.sin(angle) * offset).toFixed(10)),
        y: Number((centre.y + Math.cos(angle) * offset).toFixed(10)),
        z: connector.z,
      }));
    })
    .sort((left, right) => left.x - right.x || left.y - right.y);
}

export function getWorldPaths(placement: TrackPlacement): Point3[][] {
  return getDefinition(placement.kind).paths.map((path) =>
    path.map((pathPoint) => transformPoint(pathPoint, placement)),
  );
}

export function trackOccupiesLandscapeCell(
  placement: TrackPlacement,
  gridX: number,
  gridY: number,
): boolean {
  const halfCell = LANDSCAPE_GRID_SIZE / 2;
  const centreX = gridX * LANDSCAPE_GRID_SIZE;
  const centreY = gridY * LANDSCAPE_GRID_SIZE;
  const minX = centreX - halfCell;
  const maxX = centreX + halfCell;
  const minY = centreY - halfCell;
  const maxY = centreY + halfCell;

  return getWorldPaths(placement).some((path) =>
    path.some((end, index) => {
      if (index === 0) return false;
      const start = path[index - 1];
      let minProgress = 0;
      let maxProgress = 1;
      for (const [origin, delta, minimum, maximum] of [
        [start.x, end.x - start.x, minX, maxX],
        [start.y, end.y - start.y, minY, maxY],
      ]) {
        if (delta === 0) {
          if (origin < minimum || origin > maximum) return false;
          continue;
        }
        const first = (minimum - origin) / delta;
        const second = (maximum - origin) / delta;
        minProgress = Math.max(minProgress, Math.min(first, second));
        maxProgress = Math.min(maxProgress, Math.max(first, second));
        if (minProgress > maxProgress) return false;
      }
      return true;
    }),
  );
}

export function mirrorTrackPlacement(
  placement: TrackPlacement,
  pieces: TrackPlacement[],
): TrackPlacement {
  const connectors = getWorldConnectors(placement);
  const anchorIndex = Math.max(
    0,
    connectors.findIndex((connector) => connectorIsOccupied(connector, placement.id, pieces)),
  );
  const anchor = connectors[anchorIndex];
  const localAnchor = getDefinition(placement.kind).connectors[anchorIndex];
  const mirrored = !placement.mirrored;
  const rotation = normaliseAngle(
    anchor.heading - (mirrored ? -localAnchor.heading : localAnchor.heading),
  );
  const candidate = { ...placement, mirrored, rotation };
  const movedAnchor = getWorldConnectors(candidate)[anchorIndex];
  return {
    ...candidate,
    x: candidate.x + anchor.x - movedAnchor.x,
    y: candidate.y + anchor.y - movedAnchor.y,
  };
}

export function flipSlopePlacement(
  placement: TrackPlacement,
  pieces: TrackPlacement[],
): TrackPlacement {
  const connectors = getWorldConnectors(placement);
  const anchorIndex = Math.max(
    0,
    connectors.findIndex((connector) => connectorIsOccupied(connector, placement.id, pieces)),
  );
  const candidate = { ...placement, flipped: !placement.flipped };
  const movedAnchor = getWorldConnectors(candidate)[anchorIndex];
  const flipped = {
    ...candidate,
    z: candidate.z + connectors[anchorIndex].z - movedAnchor.z,
  };
  return flipped.z < 0 ? placement : flipped;
}

function pointAlongPath(path: Point3[], progress: number): Point3 {
  const lengths = path.slice(1).map((pathPoint, index) => distance(path[index], pathPoint));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let remaining = Math.min(1, Math.max(0, progress)) * total;

  for (let index = 0; index < lengths.length; index += 1) {
    if (remaining <= lengths[index]) {
      const start = path[index];
      const end = path[index + 1];
      const ratio = lengths[index] ? remaining / lengths[index] : 0;
      return {
        x: start.x + (end.x - start.x) * ratio,
        y: start.y + (end.y - start.y) * ratio,
        z: start.z + (end.z - start.z) * ratio,
      };
    }
    remaining -= lengths[index];
  }

  return path.at(-1)!;
}

export function getActivePathIndex(piece: TrackPlacement): number {
  const definition = getDefinition(piece.kind);
  return definition.routeLabels
    ? Math.min(definition.paths.length - 1, Math.max(0, piece.route ?? 0))
    : 0;
}

export function placeTrain(piece: TrackPlacement): TrainPlacement {
  return {
    id: crypto.randomUUID(),
    pieceId: piece.id,
    pathIndex: getActivePathIndex(piece),
    progress: 0.5,
    direction: 1,
  };
}

function trainPiece(train: TrainPlacement, pieces: TrackPlacement[]) {
  if (!Number.isFinite(train.progress) || !Number.isInteger(train.pathIndex)) return;
  const piece = pieces.find(({ id }) => id === train.pieceId);
  if (piece && getDefinition(piece.kind).paths[train.pathIndex]) return piece;
}

export function hasTrainPath(train: TrainPlacement, pieces: TrackPlacement[]): boolean {
  return Boolean(trainPiece(train, pieces));
}

export function getTrainPoint(train: TrainPlacement, pieces: TrackPlacement[]): Point3 | undefined {
  const piece = trainPiece(train, pieces);
  if (piece) return pointAlongPath(getWorldPaths(piece)[train.pathIndex], train.progress);
}

export function getTrainPose(train: TrainPlacement, pieces: TrackPlacement[]) {
  const piece = trainPiece(train, pieces);
  if (!piece) return;
  const path = getWorldPaths(piece)[train.pathIndex];
  const before = pointAlongPath(path, Math.max(0, train.progress - 0.04));
  const after = pointAlongPath(path, Math.min(1, train.progress + 0.04));
  const heading = normaliseAngle(
    (Math.atan2(after.y - before.y, after.x - before.x) / Math.PI) * 180 +
      (train.direction === -1 ? 180 : 0),
  );
  return { ...pointAlongPath(path, train.progress), heading };
}

export function getRideCameraPose(
  train: TrainPlacement,
  pieces: TrackPlacement[],
) {
  const pose = getTrainPose(train, pieces);
  const ahead = getTrainPoseAtOffset(train, pieces, 10);
  if (!pose || !ahead) return;
  const angle = radians(pose.heading);
  const distanceAhead = distance(pose, ahead);
  const direction =
    distanceAhead > 0.001
      ? point(
          (ahead.x - pose.x) / distanceAhead,
          (ahead.y - pose.y) / distanceAhead,
          (ahead.z - pose.z) / distanceAhead,
        )
      : point(Math.cos(angle), Math.sin(angle));
  return {
    position: point(
      pose.x + direction.x * 10,
      pose.y + direction.y * 10,
      pose.z + direction.z * 10 + 28,
    ),
    target: point(
      pose.x + direction.x * 140,
      pose.y + direction.y * 140,
      pose.z + direction.z * 140 + 2,
    ),
  };
}

export function getTrainPoseAtOffset(train: TrainPlacement, pieces: TrackPlacement[], offset: number) {
  return getTrainPose(advanceTrain(train, pieces, offset), pieces);
}

// Throttle 3 retains the old rate of 0.08 long straights (216 mm) per 0.3 seconds.
export function trainSpeedMmPerSecond(throttle: number): number {
  return [0, 14.4, 28.8, 57.6, 115.2, 230.4][throttle] ?? 0;
}

/** Travel signed millimetres relative to the engine's facing, preserving normalized progress. */
export function advanceTrain(
  train: TrainPlacement,
  pieces: TrackPlacement[],
  offset: number,
): TrainPlacement {
  if (!Number.isFinite(offset)) return train;
  let current = { ...train, progress: Math.min(1, Math.max(0, train.progress)) };
  let remaining = Math.abs(offset);
  const travelPolarity = offset < 0 ? -1 : 1;

  while (remaining > 0) {
    const piece = trainPiece(current, pieces);
    if (!piece) break;
    const path = getWorldPaths(piece)[current.pathIndex];
    const length = path
      .slice(1)
      .reduce((sum, pathPoint, index) => sum + distance(path[index], pathPoint), 0);
    if (!(length > 0)) break;
    const pathDirection = current.direction * travelPolarity;
    const available = (pathDirection === 1 ? 1 - current.progress : current.progress) * length;

    if (remaining <= available) {
      current.progress = Math.max(0, Math.min(1, current.progress + pathDirection * remaining / length));
      break;
    }

    if (available > 0 && remaining - available === remaining) break;
    remaining -= available;
    const leavingAtEnd = pathDirection === 1;
    const connection = findPathConnection(piece, leavingAtEnd ? path.at(-1)! : path[0], pieces);
    if (!connection) {
      current.progress = leavingAtEnd ? 1 : 0;
      break;
    }
    current = {
      ...current,
      pieceId: connection.piece.id,
      pathIndex: connection.match.pathIndex,
      direction: (connection.match.direction * travelPolarity) as 1 | -1,
      progress: connection.match.direction === 1 ? 0 : 1,
    };
  }

  return current;
}

function matchingPath(
  piece: TrackPlacement,
  connector: Connector,
): { pathIndex: number; direction: 1 | -1 } | undefined {
  const allowedPath = getActivePathIndex(piece);
  const routed = Boolean(getDefinition(piece.kind).routeLabels);
  const matches = getWorldPaths(piece)
    .map((path, pathIndex) => ({ path, pathIndex }))
    .flatMap(({ path, pathIndex }) => [
      { pathIndex, direction: 1 as const, endpoint: path[0] },
      { pathIndex, direction: -1 as const, endpoint: path.at(-1)! },
    ])
    .filter(({ endpoint }) => distance(endpoint, connector) <= CONNECTOR_GRACE);
  return matches.find(({ pathIndex }) => !routed || pathIndex === allowedPath) ?? matches[0];
}

function findPathConnection(piece: TrackPlacement, endpoint: Point3, pieces: TrackPlacement[]) {
  const connector = getWorldConnectors(piece).find(
    (candidate) => distance(candidate, endpoint) <= CONNECTOR_GRACE,
  );
  if (!connector) return undefined;
  return pieces
    .filter(({ id }) => id !== piece.id)
    .flatMap((candidate) =>
      getWorldConnectors(candidate)
        .filter(
          (target) =>
            target.gender !== connector.gender &&
            distance(target, connector) <= CONNECTOR_GRACE &&
            Math.abs(normaliseAngle(target.heading - connector.heading) - 180) <= HEADING_GRACE,
        )
        .map((target) => ({ piece: candidate, target })),
    )
    .map(({ piece: candidate, target }) => ({
      piece: candidate,
      match: matchingPath(candidate, target),
    }))
    .find((connection) => connection.match) as
    | {
        piece: TrackPlacement;
        match: { pathIndex: number; direction: 1 | -1 };
      }
    | undefined;
}

type Aspect = "red" | "amber" | "green";
type Operations = {
  signal?: { id: string; aspect: Aspect; distance: number };
  station?: { id: string; name: string; distance: number };
};

// A connector can be one grace interval from the path endpoint and another
// from its mate. Index centres by the maximum possible reach, preserving input
// order so an ambiguous join still resolves exactly as it does for motion.
const routeCellSize = 2 * CONNECTOR_GRACE + Math.max(
  ...TRACK_CATALOGUE.flatMap(({ connectors }) => connectors.map(({ x, y }) => Math.hypot(x, y))),
);

// Scene revisions replace the pieces array. Share one spatial index across all signal faces.
const routeIndexes = new WeakMap<TrackPlacement[], (point: Point3) => TrackPlacement[]>();
function routeCandidates(pieces: TrackPlacement[]) {
  const cached = routeIndexes.get(pieces);
  if (cached) return cached;
  const cells = new Map<string, TrackPlacement[]>();
  for (const piece of pieces) {
    const x = Math.floor(piece.x / routeCellSize);
    const y = Math.floor(piece.y / routeCellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${x + dx}:${y + dy}`;
        const candidates = cells.get(key) ?? [];
        candidates.push(piece);
        cells.set(key, candidates);
      }
    }
  }
  const lookup = ({ x, y }: Point3) =>
    cells.get(`${Math.floor(x / routeCellSize)}:${Math.floor(y / routeCellSize)}`) ?? [];
  routeIndexes.set(pieces, lookup);
  return lookup;
}

// Follow the same connectors and switch choices as advanceTrain. The initial
// partial path may be entered once more from its end on a complete circuit.
export function* routePaths(
  piece: TrackPlacement,
  pathIndex: number,
  direction: 1 | -1,
  progress: number,
  pieces: TrackPlacement[],
) {
  const entered = new Set<string>();
  let nearby: ReturnType<typeof routeCandidates> | undefined;
  let travelled = 0;
  while (true) {
    const path = getWorldPaths(piece)[pathIndex];
    const length = path.slice(1).reduce((sum, pt, i) => sum + distance(pt, path[i]), 0);
    if (!(length > 0)) return;
    const midpoint = travelled + direction * (0.5 - progress) * length;
    const active = pathIndex === getActivePathIndex(piece);
    yield { piece, pathIndex, direction, midpoint, active, length };

    travelled = midpoint + length / 2;
    const endpoint = direction === 1 ? path.at(-1)! : path[0];
    nearby ??= routeCandidates(pieces);
    const connection = findPathConnection(piece, endpoint, nearby(endpoint));
    if (!connection) return;
    piece = connection.piece;
    ({ pathIndex, direction } = connection.match);
    const key = `${piece.id}:${pathIndex}:${direction}`;
    if (entered.has(key)) return;
    entered.add(key);
    progress = direction === 1 ? 0 : 1;
  }
}

/** Occupancy by engine and coach centres. A signal midpoint starts the block beyond it. */
export function signalAspect(
  piece: TrackPlacement,
  direction: 1 | -1,
  pieces: TrackPlacement[],
  others: TrainPlacement[],
): Aspect {
  const occupied = new Map<string, TrainPlacement[]>();
  for (const train of others) {
    if (train.derailed || !hasTrainPath(train, pieces)) continue;
    // Match the rendered coach offset, including when it trails across a joint.
    for (const body of [train, advanceTrain(train, pieces, -42)]) {
      const bodies = occupied.get(body.pieceId) ?? [];
      bodies.push(body);
      occupied.set(body.pieceId, bodies);
    }
  }
  if (!occupied.size) return "green";

  let block = 0;
  for (const step of routePaths(piece, getActivePathIndex(piece), direction, 0.5, pieces)) {
    const boundary = step.active && step.piece.signal && step.midpoint > 0;
    let amber = false;
    for (const body of occupied.get(step.piece.id) ?? []) {
      if (body.pathIndex !== step.pathIndex) continue;
      const offset = step.direction * (body.progress - 0.5);
      if (step.midpoint === 0 && offset < 0) continue;
      const bodyBlock = block + (boundary && offset >= 0 ? 1 : 0);
      if (bodyBlock === 0) return "red";
      // A coach or a different engine may still occupy the first block.
      if (bodyBlock === 1) amber = true;
    }
    if (amber) return "amber";
    if (boundary) block++;
    if (block === 2) break;
  }
  return "green";
}

export function operationsAhead(
  train: TrainPlacement,
  pieces: TrackPlacement[],
  others: TrainPlacement[],
): Operations {
  const first = trainPiece(train, pieces);
  const result: Operations = {};
  if (!first || train.derailed) return result;
  const wantSignal = pieces.some((piece) => piece.signal);
  const wantStation = pieces.some((piece) => piece.station?.trim());
  if (!wantSignal && !wantStation) return result;

  for (const step of routePaths(first, train.pathIndex, train.direction, train.progress, pieces)) {
    if (!step.active) continue;
    const { piece, midpoint } = step;
    const name = piece.station?.trim();
    // Every path is at least 54 mm long, so only the initial midpoint can be
    // within the 18 mm stopping tolerance behind the train.
    if (!result.station && name && midpoint >= -18 - 1e-9)
      result.station = { id: piece.id, name, distance: midpoint };
    if (!result.signal && piece.signal && midpoint >= 0) {
      const aspect = signalAspect(piece, step.direction, pieces, others.filter((t) => t.id !== train.id));
      result.signal = { id: piece.id, aspect, distance: midpoint };
    }
    if ((!wantStation || result.station) && (!wantSignal || result.signal)) break;
  }
  return result;
}

export function speedLimit(kind?: TrackPlacement["kind"]) {
  if (kind === "curve-short") return 2;
  if (kind === "curve-large" || kind === "curve-ascending") return 4;
  return 5;
}

// Walk the selected route, measuring distance to the next tighter limit or buffer.
export function driverRoute(train: TrainPlacement, pieces: TrackPlacement[]) {
  let piece = trainPiece(train, pieces);
  if (!piece) return;
  const limit = speedLimit(piece.kind);
  let { pathIndex, direction, progress } = train;
  let ahead = 0;
  let grade = 0;
  while (ahead < 720) {
    const path = getWorldPaths(piece)[pathIndex];
    const length = path.slice(1).reduce((sum, pt, i) => sum + distance(pt, path[i]), 0);
    if (!length) break;
    if (piece.id === train.pieceId && ahead === 0) {
      grade = direction * (path.at(-1)!.z - path[0].z) / length;
    }
    ahead += length * (direction === 1 ? 1 - progress : progress);
    if (ahead > 720) break;
    const connection = findPathConnection(piece, direction === 1 ? path.at(-1)! : path[0], pieces);
    if (!connection) return { limit, grade, next: 0, ahead };
    piece = connection.piece;
    const next = speedLimit(piece.kind);
    if (next < limit) return { limit, grade, next, ahead };
    ({ pathIndex, direction } = connection.match);
    progress = direction === 1 ? 0 : 1;
  }
  return { limit, grade, next: undefined, ahead: Infinity };
}

export function getTrainFailure(
  train: TrainPlacement,
  pieces: TrackPlacement[],
  speed: number,
): "derailed" | undefined {
  const kind = pieces.find(({ id }) => id === train.pieceId)?.kind;
  if (kind && speed > speedLimit(kind)) return "derailed";
}

function distance(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function connectorIsOccupied(
  connector: Connector,
  ownerId: string,
  pieces: TrackPlacement[],
): boolean {
  return pieces.some(
    (piece) =>
      piece.id !== ownerId &&
      getWorldConnectors(piece).some(
        (candidate) =>
          candidate.gender !== connector.gender &&
          distance(candidate, connector) <= CONNECTOR_GRACE &&
          Math.abs(normaliseAngle(candidate.heading - connector.heading) - 180) <= HEADING_GRACE,
      ),
  );
}

export function getOpenConnectors(piece: TrackPlacement, pieces: TrackPlacement[]): Connector[] {
  return getWorldConnectors(piece).filter(
    (connector) => !connectorIsOccupied(connector, piece.id, pieces),
  );
}

export function snapPlacement(
  moving: TrackPlacement,
  others: TrackPlacement[],
  maximumDistance = 36,
): TrackPlacement {
  const movingDefinition = getDefinition(moving.kind);
  let best: { distance: number; placement: TrackPlacement } | undefined;

  for (const localConnector of movingDefinition.connectors) {
    const originalConnector = {
      ...transformPoint(localConnector, moving),
      heading: placedHeading(localConnector.heading, moving),
      gender: placedGender(localConnector.gender, moving),
    };

    for (const other of others) {
      if (other.id === moving.id) continue;
      for (const target of getWorldConnectors(other)) {
        if (target.gender === originalConnector.gender) continue;
        if (connectorIsOccupied(target, other.id, others)) continue;
        const candidateDistance = distance(originalConnector, target);
        if (candidateDistance > maximumDistance || (best && candidateDistance >= best.distance)) {
          continue;
        }

        const localHeading = moving.mirrored ? -localConnector.heading : localConnector.heading;
        const rotation = normaliseAngle(target.heading + 180 - localHeading);
        const rotatedConnector = transformPoint(localConnector, {
          ...moving,
          rotation,
          x: 0,
          y: 0,
          z: 0,
        });
        const candidate = {
          ...moving,
          rotation,
          x: cleanCoordinate(target.x - rotatedConnector.x),
          y: cleanCoordinate(target.y - rotatedConnector.y),
          z: Math.round(target.z - rotatedConnector.z),
        };
        if (candidate.z < 0) continue;
        best = {
          distance: candidateDistance,
          placement: candidate,
        };
      }
    }
  }

  return best?.placement ?? { ...moving, z: Math.max(0, moving.z) };
}

export function placeAtOpenEnd(
  kind: TrackKind,
  pieces: TrackPlacement[],
  selectedId?: string,
): TrackPlacement {
  const placement: TrackPlacement = {
    id: crypto.randomUUID(),
    kind,
    x: pieces.length ? 180 : 0,
    y: pieces.length ? 40 : 0,
    z: 0,
    rotation: 0,
  };
  if (!pieces.length) return placement;

  const selected = pieces.find(({ id }) => id === selectedId);
  const anchors = selected
    ? [selected, ...pieces.filter(({ id }) => id !== selected.id).reverse()]
    : [...pieces].reverse();
  const localConnectors = getDefinition(kind).connectors;
  for (const anchor of anchors) {
    for (const target of [...getWorldConnectors(anchor)].reverse()) {
      if (connectorIsOccupied(target, anchor.id, pieces)) continue;
      for (const localConnector of localConnectors) {
        if (localConnector.gender === target.gender) continue;
        const rotation = normaliseAngle(target.heading + 180 - localConnector.heading);
        const transformed = transformPoint(localConnector, {
          ...placement,
          rotation,
          x: 0,
          y: 0,
          z: 0,
        });
        const snapped = {
          ...placement,
          rotation,
          x: cleanCoordinate(target.x - transformed.x),
          y: cleanCoordinate(target.y - transformed.y),
          z: Math.round(target.z - transformed.z),
        };
        if (snapped.z >= 0) return snapped;
      }
    }
  }
  return placement;
}

export function buildLayeredLoopPlacements(piecesPerSide: number): TrackPlacement[] {
  const sideLength = Math.max(4, Math.min(46, Math.round(piecesPerSide)));
  const layeredSide = Array.from<unknown, TrackKind>({ length: sideLength }, () => "straight-long");
  layeredSide[2] = "ascending";
  layeredSide[sideLength - 3] = "ascending";
  const kinds: TrackKind[] = [
    ...layeredSide,
    ...Array.from<unknown, TrackKind>({ length: 4 }, () => "curve-large"),
    ...Array.from<unknown, TrackKind>({ length: sideLength }, () => "straight-long"),
    ...Array.from<unknown, TrackKind>({ length: 4 }, () => "curve-large"),
  ];
  const placements: TrackPlacement[] = [];

  for (const kind of kinds) {
    let placement = placeAtOpenEnd(kind, placements);
    if (kind === "ascending" && placements.some((piece) => piece.kind === "ascending")) {
      placement = flipSlopePlacement(placement, [...placements, placement]);
    }
    placements.push(placement);
  }
  return placements;
}

export function connectIsolatedStraightToLoop(
  pieces: TrackPlacement[],
): TrackPlacement[] | undefined {
  const isolated = pieces.find(
    (piece) => piece.kind.startsWith("straight-") && getOpenConnectors(piece, pieces).length === 2,
  );
  if (!isolated) return;

  const loopStraight = pieces
    .filter(
      (piece) =>
        piece.id !== isolated.id &&
        piece.kind === "straight-long" &&
        piece.z === 0 &&
        getOpenConnectors(piece, pieces).length === 0,
    )
    .sort(
      (left, right) =>
        Math.hypot(left.x - isolated.x, left.y - isolated.y) -
        Math.hypot(right.x - isolated.x, right.y - isolated.y),
    )[0];
  if (!loopStraight) return;

  const junction: TrackPlacement = { ...loopStraight, kind: "switch-straight", route: 0 };
  const withoutIsolated = pieces
    .map((piece) => (piece.id === loopStraight.id ? junction : piece))
    .filter(({ id }) => id !== isolated.id);
  const connected = {
    ...placeAtOpenEnd(isolated.kind, withoutIsolated, junction.id),
    id: isolated.id,
  };
  return [...withoutIsolated, connected];
}

export type ViewTransform = {
  originX: number;
  originY: number;
  zoom: number;
};

export const PLAN_CAMERA_OFFSET = { x: 700, y: 760, z: 700 } as const;
const PLAN_CAMERA_LENGTH = Math.hypot(
  PLAN_CAMERA_OFFSET.x,
  PLAN_CAMERA_OFFSET.y,
  PLAN_CAMERA_OFFSET.z,
);
const PLAN_HORIZONTAL_SCALE = Math.SQRT1_2;
const PLAN_GROUND_VERTICAL_SCALE = (Math.SQRT1_2 * PLAN_CAMERA_OFFSET.y) / PLAN_CAMERA_LENGTH;
const PLAN_HEIGHT_SCALE = (Math.SQRT2 * PLAN_CAMERA_OFFSET.x) / PLAN_CAMERA_LENGTH;

export function projectPoint(world: Point3, view: ViewTransform): { x: number; y: number } {
  return {
    x: view.originX + (world.x - world.y) * PLAN_HORIZONTAL_SCALE * view.zoom,
    y:
      view.originY +
      (world.x + world.y) * PLAN_GROUND_VERTICAL_SCALE * view.zoom -
      world.z * PLAN_HEIGHT_SCALE * view.zoom,
  };
}

export function screenDeltaToWorld(dx: number, dy: number, zoom: number): { x: number; y: number } {
  const diagonalDifference = dx / (PLAN_HORIZONTAL_SCALE * zoom);
  const diagonalSum = dy / (PLAN_GROUND_VERTICAL_SCALE * zoom);
  return {
    x: (diagonalDifference + diagonalSum) / 2,
    y: (diagonalSum - diagonalDifference) / 2,
  };
}

export function screenPointToGridCell(
  screen: { x: number; y: number },
  view: ViewTransform,
  cellSize: number,
): { x: number; y: number } {
  const world = screenDeltaToWorld(screen.x - view.originX, screen.y - view.originY, view.zoom);
  return { x: Math.round(world.x / cellSize), y: Math.round(world.y / cellSize) };
}

export function getVisibleGridRange(
  view: ViewTransform,
  size: { width: number; height: number },
  cellSize: number,
): { minX: number; maxX: number; minY: number; maxY: number } {
  const corners = [
    { x: 0, y: 0 },
    { x: size.width, y: 0 },
    { x: 0, y: size.height },
    { x: size.width, y: size.height },
  ].map((screen) => screenPointToGridCell(screen, view, cellSize));
  return {
    minX: Math.min(...corners.map(({ x }) => x)) - 2,
    maxX: Math.max(...corners.map(({ x }) => x)) + 2,
    minY: Math.min(...corners.map(({ y }) => y)) - 2,
    maxY: Math.max(...corners.map(({ y }) => y)) + 2,
  };
}

export function getProceduralGridOrigin(
  view: ViewTransform,
  size: { width: number; height: number },
  cellSize: number,
): { x: number; y: number } {
  const centre = screenDeltaToWorld(
    size.width / 2 - view.originX,
    size.height / 2 - view.originY,
    view.zoom,
  );
  return {
    x: Math.round(centre.x / cellSize) * cellSize,
    y: Math.round(centre.y / cellSize) * cellSize,
  };
}

export function buildStarterLoop(): TrackPlacement[] {
  const pieces: TrackPlacement[] = [];
  for (let i = 0; i < 8; i++) pieces.push(placeAtOpenEnd("curve-large", pieces));
  const centre = pieces.reduce((point, p) => ({ x: point.x + p.x / 8, y: point.y + p.y / 8 }), {
    x: 0,
    y: 0,
  });
  return pieces.map((p) => ({ ...p, x: p.x - centre.x, y: p.y - centre.y }));
}
