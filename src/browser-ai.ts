const MAX_TRACK_PIECES = 100;
const MAX_SCENERY_ASSETS = 20;

export type RailwayAiCatalogue = {
  trackKinds: string[];
  sceneryKinds: string[];
};

export type RailwayAiPlan = {
  message: string;
  tracks: string[];
  scenery: string[];
  actions: RailwayAiTrackAction[];
};

export type RailwayAiTrackAction =
  | { type: "replaceTrack"; id: string; kind: string }
  | { type: "removeTrack"; id: string };

export type RailwayAiScene = {
  tracks: Array<{
    id: string;
    kind: string;
    x: number;
    y: number;
    z: number;
    rotation: number;
  }>;
  scenery: string[];
};

const normaliseWords = (value: string): string =>
  ` ${value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim()} `;

const pluralise = (value: string): string => {
  if (/[^aeiou]y$/.test(value)) return `${value.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/.test(value)) return `${value}es`;
  return `${value}s`;
};

const quantities: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

export function requestedSceneryKinds(prompt: string, catalogue: RailwayAiCatalogue): string[] {
  const words = normaliseWords(prompt);
  return catalogue.sceneryKinds.flatMap((kind) => {
    const name = kind.replaceAll("-", " ").toLowerCase();
    const match = words.match(
      new RegExp(
        ` (?:a |an |(\\d+|${Object.keys(quantities).join("|")}) )?(?:${name}|${pluralise(name)}) `,
      ),
    );
    if (!match) return [];
    const count = Number(match[1]) || quantities[match[1]] || 1;
    return Array.from({ length: Math.min(count, MAX_SCENERY_ASSETS) }, () => kind);
  });
}

export function requestedLayeredLoopPiecesPerSide(prompt: string): number | undefined {
  const words = normaliseWords(prompt);
  if (!words.includes(" loop ") || !words.includes(" multiple layers ")) return;
  const match = words.match(
    new RegExp(` at least (\\d+|${Object.keys(quantities).join("|")}) pieces on each side `),
  );
  if (!match) return;
  const count = Number(match[1]) || quantities[match[1]];
  return Math.max(4, Math.min(46, count));
}

export function requestedJunctionConnection(prompt: string): boolean {
  const words = normaliseWords(prompt);
  return [" connect ", " straight ", " loop ", " junction "].every((word) => words.includes(word));
}

export function validateRailwayAiPlan(
  value: unknown,
  catalogue: RailwayAiCatalogue,
  requiredScenery: string[] = [],
  forbiddenTrackKinds: string[] = [],
  scene?: RailwayAiScene,
): RailwayAiPlan {
  if (!value || typeof value !== "object") throw new Error("Railway AI returned an invalid plan.");
  const plan = value as Partial<RailwayAiPlan>;
  const trackKinds = new Set(catalogue.trackKinds);
  const sceneryKinds = new Set(catalogue.sceneryKinds);
  const sceneTrackIds = new Set(scene?.tracks.map(({ id }) => id) ?? []);
  const actionIds = new Set<string>();
  const tracks = plan.tracks;
  const scenery = plan.scenery;
  const actions = plan.actions;
  const validActions =
    Array.isArray(actions) &&
    actions.length <= MAX_TRACK_PIECES &&
    actions.every((action) => {
      if (!action || typeof action !== "object" || typeof action.id !== "string") return false;
      if (!sceneTrackIds.has(action.id) || actionIds.has(action.id)) return false;
      actionIds.add(action.id);
      if (action.type === "removeTrack") return Object.keys(action).length === 2;
      return (
        action.type === "replaceTrack" &&
        Object.keys(action).length === 3 &&
        typeof action.kind === "string" &&
        trackKinds.has(action.kind) &&
        !forbiddenTrackKinds.includes(action.kind)
      );
    });
  if (
    typeof plan.message !== "string" ||
    !plan.message.trim() ||
    plan.message.length > 500 ||
    !Array.isArray(tracks) ||
    tracks.length > MAX_TRACK_PIECES ||
    !tracks.every((kind) => typeof kind === "string" && trackKinds.has(kind)) ||
    !Array.isArray(scenery) ||
    scenery.length > MAX_SCENERY_ASSETS ||
    !scenery.every((kind) => typeof kind === "string" && sceneryKinds.has(kind)) ||
    !requiredScenery.every(
      (kind) =>
        scenery.filter((candidate) => candidate === kind).length >=
        requiredScenery.filter((candidate) => candidate === kind).length,
    ) ||
    forbiddenTrackKinds.some((kind) => tracks.includes(kind)) ||
    !validActions ||
    !Array.isArray(actions) ||
    tracks.length + scenery.length + actions.length === 0
  ) {
    throw new Error("Railway AI returned an invalid plan.");
  }
  return {
    message: plan.message.trim(),
    tracks,
    scenery,
    actions,
  };
}
