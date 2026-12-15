import type { MLCEngineInterface } from "@mlc-ai/web-llm";

const MODEL = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
const MAX_TRACK_PIECES = 100;
const MAX_SCENERY_ASSETS = 20;
let enginePromise: Promise<MLCEngineInterface> | undefined;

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

const unrequestedSpecialTrackKinds = (prompt: string, catalogue: RailwayAiCatalogue): string[] => {
  const words = normaliseWords(prompt);
  return ["crossing", "turntable"].filter(
    (kind) => catalogue.trackKinds.includes(kind) && !words.includes(` ${kind} `),
  );
};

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

export function assertBrowserAiWebGpuLimits(maxStorageBuffersPerShaderStage?: number): void {
  if ((maxStorageBuffersPerShaderStage ?? 0) >= 10) return;
  throw new Error(
    `The in-browser Railway AI needs a WebGPU device with at least 10 storage buffers per shader stage; this browser provides ${maxStorageBuffersPerShaderStage ?? 0}. Use WebMCP with your agent instead.`,
  );
}

async function getEngine(onProgress?: (message: string) => void): Promise<MLCEngineInterface> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const gpu = (
        navigator as Navigator & {
          gpu?: {
            requestAdapter(): Promise<{
              limits: { maxStorageBuffersPerShaderStage: number };
            } | null>;
          };
        }
      ).gpu;
      const adapter = await gpu?.requestAdapter();
      assertBrowserAiWebGpuLimits(adapter?.limits.maxStorageBuffersPerShaderStage);
      // WebLLM is a WebGPU-only, multi-megabyte runtime; keep unsupported and unused browsers off it.
      const { CreateWebWorkerMLCEngine, prebuiltAppConfig } = await import("@mlc-ai/web-llm");
      return CreateWebWorkerMLCEngine(
        new Worker(new URL("./browser-ai-worker.ts", import.meta.url), { type: "module" }),
        MODEL,
        {
          appConfig: { ...prebuiltAppConfig, cacheBackend: "indexeddb" },
          initProgressCallback: ({ text }) => onProgress?.(text),
          logLevel: "WARN",
        },
      );
    })().catch((error) => {
      enginePromise = undefined;
      throw error;
    });
  }
  return enginePromise;
}

export function railwayResponseSchema(
  catalogue: RailwayAiCatalogue,
  scene: RailwayAiScene,
): string {
  return JSON.stringify({
    type: "object",
    properties: {
      message: { type: "string" },
      tracks: {
        type: "array",
        maxItems: MAX_TRACK_PIECES,
        items: { enum: catalogue.trackKinds },
      },
      scenery: {
        type: "array",
        maxItems: MAX_SCENERY_ASSETS,
        items: { enum: catalogue.sceneryKinds },
      },
      actions: {
        type: "array",
        maxItems: MAX_TRACK_PIECES,
        // WebLLM's XGrammar parser cannot compile a oneOf of object-shaped actions.
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["replaceTrack", "removeTrack"] },
            id: scene.tracks.length
              ? { type: "string", enum: scene.tracks.map(({ id }) => id) }
              : { type: "string" },
            kind: { type: "string", enum: catalogue.trackKinds },
          },
          required: ["type", "id"],
          additionalProperties: false,
        },
      },
    },
    required: ["message", "tracks", "scenery", "actions"],
    additionalProperties: false,
  });
}

export async function respondToRailwayPrompt(
  prompt: string,
  catalogue: RailwayAiCatalogue,
  scene: RailwayAiScene,
  onProgress?: (message: string) => void,
): Promise<RailwayAiPlan> {
  if (!("gpu" in navigator)) {
    throw new Error("Railway AI needs a browser with WebGPU support.");
  }

  const engine = await getEngine(onProgress);
  const requiredScenery = requestedSceneryKinds(prompt, catalogue);
  const forbiddenTrackKinds = unrequestedSpecialTrackKinds(prompt, catalogue);
  const responseSchema = railwayResponseSchema(catalogue, scene);
  const messages: Array<{ role: "assistant" | "system" | "user"; content: string }> = [
    {
      role: "system",
      content: `You build and rework BRIO-style tabletop railways. Return only JSON matching the supplied schema. Put only new ordered track pieces in "tracks", only new scenery assets in "scenery", and changes to existing track IDs in "actions". Use replaceTrack to change a piece's kind without moving its anchor, and removeTrack to remove a piece. Never invent an ID. Write a short truthful past-tense summary in "message". Repeat an asset kind when the user requests several. Prefer straights and curves; use one switch for a siding. Never add a crossing or turntable unless explicitly requested. Available track kinds: ${catalogue.trackKinds.join(", ")}. Available scenery kinds: ${catalogue.sceneryKinds.join(", ")}.`,
    },
    {
      role: "user",
      content: `Current layout: ${JSON.stringify(scene)}\nScenery which must be added: ${requiredScenery.join(", ") || "none"}\nRequest: ${prompt}`,
    },
  ];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const completion = await engine.chat.completions.create({
      messages,
      response_format: { type: "json_object", schema: responseSchema },
      max_tokens: 1200,
      temperature: 0.2,
    });
    const content = completion.choices[0]?.message.content;
    if (typeof content !== "string" || !content.trim()) {
      if (attempt === 1) throw new Error("Railway AI returned an empty response.");
      messages.push({ role: "user", content: "Return the complete JSON plan now." });
      continue;
    }
    try {
      return validateRailwayAiPlan(
        JSON.parse(content),
        catalogue,
        requiredScenery,
        forbiddenTrackKinds,
        scene,
      );
    } catch (error) {
      if (attempt === 1) throw error;
      messages.push(
        { role: "assistant", content },
        {
          role: "user",
          content: `Correct the plan. It must add ${requiredScenery.join(", ") || "the requested scenery"}, must not add ${forbiddenTrackKinds.join(", ") || "unrequested special track"}, and the summary must match the arrays.`,
        },
      );
    }
  }
  throw new Error("Railway AI returned an invalid plan.");
}
