import { describe, expect, it } from "vitest";
import type { TrainRow } from "../../railway.js";
import { encodeTrainDirection, trainPlacementFromRow } from "../../src/railway-jazz.js";

describe("railway Jazz row codecs", () => {
  it("keeps the persisted train state readable and reversible", () => {
    const direction = encodeTrainDirection(-1, "tram", 5, -1, true);

    expect(
      trainPlacementFromRow({
        id: "train",
        layoutId: "layout",
        track_piece_id: "track",
        path_index: 2,
        progress: 375,
        direction,
        owner_id: "driver",
      } as TrainRow),
    ).toEqual({
      id: "train",
      pieceId: "track",
      pathIndex: 2,
      progress: 0.375,
      direction: -1,
      speed: 5,
      runningDirection: -1,
      derailed: true,
      style: "tram",
      ownerId: "driver",
    });
  });
});
