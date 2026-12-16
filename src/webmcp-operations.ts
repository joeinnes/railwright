import { validateService, type Service } from "./services.js";
import type { TrackPlacement } from "./track-model.js";

export type OperationProps = {
  pieces?: TrackPlacement[];
  services?: Service[];
  saveServices?: (next: Service[]) => Promise<void>;
  setOperations?: (changes: {
    id: string;
    station?: string;
    signal?: boolean;
  }) => Promise<void>;
};

const idSchema = { type: "string", minLength: 1 };
export const operationSchemas = [
  {
    type: "object",
    additionalProperties: false,
    properties: {
      kind: { const: "setOperations" },
      id: idSchema,
      station: {
        type: "string",
        maxLength: 32,
        description: "Empty string removes a station.",
      },
      signal: { type: "boolean" },
    },
    required: ["kind", "id"],
    anyOf: [{ required: ["station"] }, { required: ["signal"] }],
  },
  {
    type: "object",
    additionalProperties: false,
    properties: {
      kind: { const: "saveService" },
      service: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: {
            ...idSchema,
            maxLength: 64,
            description: "Omit to create. Use an existing ID to update.",
          },
          name: { type: "string", minLength: 1, maxLength: 48 },
          direction: { type: "integer", enum: [1, -1] },
          stops: {
            type: "array",
            minItems: 2,
            maxItems: 20,
            description:
              "Reachable station tracks in order. Cumulative arrival seconds start at zero and strictly increase.",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                pieceId: idSchema,
                seconds: { type: "integer", minimum: 0, maximum: 3600 },
              },
              required: ["pieceId", "seconds"],
            },
          },
        },
        required: ["name", "direction", "stops"],
      },
    },
    required: ["kind", "service"],
  },
  {
    type: "object",
    additionalProperties: false,
    properties: { kind: { const: "removeService" }, id: idSchema },
    required: ["kind", "id"],
  },
];

export function hasOnlyKeys(
  value: unknown,
  keys: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}

export function publicServices(services: Service[]) {
  return services.map(({ id, name, direction, stops }) => ({
    id,
    name,
    direction,
    stops: stops.map(({ pieceId, seconds }) => ({ pieceId, seconds })),
  }));
}

// Never forward a persistence error (which may contain row data) to the agent.
async function persist(write: () => Promise<void>) {
  try {
    await write();
  } catch {
    throw new Error("Could not save changes to the active railway.");
  }
}

export async function editOperations(
  input: Record<string, unknown>,
  { pieces, services, saveServices, setOperations }: OperationProps,
) {
  if (!pieces) throw new Error("Active tracks are unavailable.");
  const { id, station, signal } = input;
  if (input.kind === "setOperations") {
    if (
      !setOperations ||
      !hasOnlyKeys(input, ["kind", "id", "station", "signal"]) ||
      typeof id !== "string" ||
      !pieces.some((piece) => piece.id === id) ||
      !("station" in input || "signal" in input) ||
      ("station" in input &&
        (typeof station !== "string" ||
          station.length > 32 ||
          (station !== "" && !station.trim()))) ||
      ("signal" in input && typeof signal !== "boolean")
    ) {
      throw new Error("Invalid station or signal edit for the active railway.");
    }
    await persist(() =>
      setOperations({
        id,
        ...(typeof station === "string"
          ? { station: station.trim() || undefined }
          : {}),
        ...(typeof signal === "boolean" ? { signal } : {}),
      }),
    );
    return { message: "Updated track operations.", id };
  }
  if (!services || !saveServices)
    throw new Error("Active services are unavailable.");
  if (input.kind === "removeService") {
    if (
      !hasOnlyKeys(input, ["kind", "id"]) ||
      typeof id !== "string" ||
      !services.some((service) => service.id === id)
    )
      throw new Error("Unknown active service.");
    await persist(() =>
      saveServices(services.filter((service) => service.id !== id)),
    );
    return { message: "Removed service.", id };
  }
  const value = input.service;
  if (
    input.kind !== "saveService" ||
    !hasOnlyKeys(input, ["kind", "service"]) ||
    !hasOnlyKeys(value, ["id", "name", "direction", "stops"]) ||
    !Array.isArray(value.stops) ||
    value.stops.length > 20 ||
    !value.stops.every((stop) => hasOnlyKeys(stop, ["pieceId", "seconds"]))
  ) {
    throw new Error("Invalid service fields.");
  }
  const create = !("id" in value);
  if (create && services.length >= 12)
    throw new Error("A railway supports up to 12 services.");
  if (!create && !services.some((service) => service.id === value.id)) {
    throw new Error("Unknown active service.");
  }
  const service = {
    ...value,
    id: create ? crypto.randomUUID() : value.id,
  } as Service;
  const error = validateService(service, pieces);
  if (error) throw new Error(error);
  const next = create
    ? [...services, service]
    : services.map((previous) =>
        previous.id === service.id ? service : previous,
      );
  await persist(() => saveServices(next));
  return { message: "Saved service.", id: service.id };
}
