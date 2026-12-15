import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { getDerailmentOffset, getSegmentTransform } from "../../src/RailwayScene3D.js";
import {
  TRACK_CATALOGUE,
  advanceTrain,
  buildLayeredLoopPlacements,
  connectIsolatedStraightToLoop,
  flipSlopePlacement,
  getLandscapeCellId,
  getOpenConnectors,
  getProceduralGridOrigin,
  getRideCameraPose,
  getTrainFailure,
  getTrackSupportPosts,
  getWorldConnectors,
  getTrainPoint,
  getTrainPose,
  getTrainPoseAtOffset,
  getVisibleGridRange,
  mirrorTrackPlacement,
  placeAtOpenEnd,
  placeTrain,
  projectPoint,
  getWorldPaths,
  screenPointToGridCell,
  snapPlacement,
  type TrackPlacement,
} from "../../src/track-model.js";

const straight = (overrides: Partial<TrackPlacement> = {}): TrackPlacement => ({
  id: "straight",
  kind: "straight-long",
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  ...overrides,
});

describe("track planner model", () => {
  it("orients derailment movement with the train heading", () => {
    expect(getDerailmentOffset(0, 24, 14)).toEqual({ x: 24, y: 14 });
    expect(getDerailmentOffset(90, 24, 14).x).toBeCloseTo(-14);
    expect(getDerailmentOffset(90, 24, 14).y).toBeCloseTo(24);
    expect(getDerailmentOffset(180, 24, 14).x).toBeCloseTo(-24);
    expect(getDerailmentOffset(180, 24, 14).y).toBeCloseTo(-14);
  });

  it("catalogues the supported wooden track geometries", () => {
    expect(TRACK_CATALOGUE.map(({ kind }) => kind)).toEqual([
      "straight-mini",
      "straight-short",
      "straight-medium",
      "straight-long",
      "converter-mm",
      "converter-ff",
      "curve-short",
      "curve-large",
      "curve-ascending",
      "switch-straight",
      "switch-curved",
      "crossing",
      "junction-t",
      "junction-y",
      "switch-three-way",
      "turntable",
      "ascending",
    ]);
  });

  it("builds a closed layered loop with ten pieces on each side", () => {
    const loop = buildLayeredLoopPlacements(10);

    expect(loop).toHaveLength(28);
    expect(loop.filter(({ kind }) => kind === "ascending")).toHaveLength(2);
    expect(loop.filter(({ kind, flipped }) => kind === "ascending" && flipped)).toHaveLength(1);
    expect(loop.some((piece) => getWorldConnectors(piece).some(({ z }) => z === 48))).toBe(true);
    expect(loop.flatMap((piece) => getOpenConnectors(piece, loop))).toEqual([]);
  });

  it("connects an isolated straight to a closed loop using a junction", () => {
    const loop = buildLayeredLoopPlacements(10);
    const isolated = straight({ id: "isolated", x: -500, y: -500 });
    const connected = connectIsolatedStraightToLoop([...loop, isolated]);

    expect(connected).toBeDefined();
    expect(connected).toHaveLength(loop.length + 1);
    expect(connected!.filter(({ kind }) => kind === "switch-straight")).toHaveLength(1);
    expect(connected!.find(({ id }) => id === "isolated")).not.toEqual(isolated);
    expect(connected!.flatMap((piece) => getOpenConnectors(piece, connected!))).toHaveLength(1);
  });

  it("matches the ascending curve to the large curve at both levels", () => {
    const large = TRACK_CATALOGUE.find(({ kind }) => kind === "curve-large")!;
    const ascending = TRACK_CATALOGUE.find(({ kind }) => kind === "curve-ascending")!;
    const largePath = large.paths[0];
    const ascendingPath = ascending.paths[0];

    expect(ascendingPath.map(({ x, y }) => ({ x, y }))).toEqual(
      largePath.map(({ x, y }) => ({ x, y })),
    );
    expect(ascending.connectors.map(({ x, y, heading }) => ({ x, y, heading }))).toEqual(
      large.connectors.map(({ x, y, heading }) => ({ x, y, heading })),
    );
    expect(ascending.connectors.map(({ z }) => z)).toEqual([0, 48]);
    expect(ascendingPath[1].z).toBe(ascendingPath[0].z);
    expect(ascendingPath.at(-2)!.z).toBe(ascendingPath.at(-1)!.z);
  });

  it("adds same-polarity converters at compatible open ends", () => {
    const fixed = straight();
    const maleConverter = TRACK_CATALOGUE.find(({ kind }) => kind === "converter-mm")!;
    const femaleConverter = TRACK_CATALOGUE.find(({ kind }) => kind === "converter-ff")!;

    expect(maleConverter.connectors.map(({ gender }) => gender)).toEqual(["male", "male"]);
    expect(femaleConverter.connectors.map(({ gender }) => gender)).toEqual(["female", "female"]);
    expect(placeAtOpenEnd("converter-mm", [fixed], fixed.id)).toMatchObject({
      x: -135,
      y: 0,
      rotation: 180,
    });
    expect(placeAtOpenEnd("converter-ff", [fixed], fixed.id)).toMatchObject({
      x: 135,
      y: 0,
      rotation: 0,
    });
  });

  it("models routed junctions", () => {
    const tJunction = TRACK_CATALOGUE.find(({ kind }) => kind === "junction-t")!;

    expect(
      tJunction.paths.map((path) =>
        [path[0], path.at(-1)!].map(({ x, y }) => [Math.round(x), Math.round(y)]),
      ),
    ).toEqual([
      [
        [-108, 0],
        [108, 0],
      ],
      [
        [-108, 0],
        [0, 108],
      ],
      [
        [108, 0],
        [0, 108],
      ],
    ]);
    expect(tJunction.connectors).toHaveLength(3);
    expect(tJunction.routeLabels).toEqual(["Crossbar", "Left turn", "Right turn"]);
  });

  it("gives a turntable eight approaches and four straight alignments", () => {
    const turntable = TRACK_CATALOGUE.find(({ kind }) => kind === "turntable")!;

    expect(turntable.paths).toHaveLength(4);
    expect(turntable.paths.every((path) => path.length === 2)).toBe(true);
    expect(turntable.connectors).toHaveLength(8);
    expect(turntable.connectors.map(({ gender }) => gender)).toEqual([
      "male",
      "female",
      "male",
      "female",
      "male",
      "female",
      "male",
      "female",
    ]);
    expect(turntable.routeLabels).toEqual(["0°", "45°", "90°", "135°"]);
    expect(placeTrain({ ...straight(), kind: "turntable", route: 3 }).pathIndex).toBe(3);
  });

  it("snaps opposite connectors together in three-dimensional space", () => {
    const fixed = straight();
    const moving = straight({ id: "moving", x: 225, y: 4 });

    expect(snapPlacement(moving, [fixed], 20)).toMatchObject({
      x: 216,
      y: 0,
      z: 0,
      rotation: 0,
    });

    expect(getWorldConnectors(snapPlacement(moving, [fixed], 20))[0]).toMatchObject({
      x: 108,
      y: 0,
      z: 0,
      heading: 180,
    });
  });

  it("snaps within a small grace distance for rounded wooden geometry", () => {
    const fixed = straight();
    const moving = straight({ id: "moving", x: 248, y: 3 });

    expect(snapPlacement(moving, [fixed])).toMatchObject({ x: 216, y: 0, z: 0 });
  });

  it("does not snap tracks whose connectors are on different levels", () => {
    const moving = straight({ id: "upper", x: 225, z: 48 });

    expect(snapPlacement(moving, [straight()], 20)).toEqual(moving);
  });

  it("never snaps or places track below ground", () => {
    const fixed = straight();
    const joined = straight({ id: "joined", x: 216 });
    const undergroundSlope = { ...straight({ id: "slope", z: -48 }), kind: "ascending" as const };
    const curvedAscending = placeAtOpenEnd("curve-ascending", [fixed, joined], fixed.id);

    expect(snapPlacement(undergroundSlope, [fixed], 100).z).toBeGreaterThanOrEqual(0);
    expect(placeAtOpenEnd("ascending", [fixed, joined], fixed.id).z).toBeGreaterThanOrEqual(0);
    expect(curvedAscending).not.toMatchObject({ x: 180, y: 40 });
    expect(
      getWorldConnectors(curvedAscending).some(
        ({ x, y, z }) => Math.hypot(x - 324, y) < 1 && z === 0,
      ),
    ).toBe(true);
  });

  it("does not snap a third track onto an occupied connector", () => {
    const fixed = straight();
    const joined = straight({ id: "joined", x: 216 });
    const moving = straight({ id: "moving", x: 225 });

    expect(snapPlacement(moving, [fixed, joined], 20)).toEqual(moving);
  });

  it("flips the slope without changing its horizontal direction", () => {
    const ascending: TrackPlacement = { ...straight(), kind: "ascending" };
    const flipped = { ...ascending, flipped: true };

    expect(getWorldConnectors(ascending).map(({ z }) => z)).toEqual([0, 48]);
    expect(getWorldConnectors(flipped).map(({ z }) => z)).toEqual([48, 0]);
  });

  it("supports elevated track at both ends and slopes only at their raised end", () => {
    expect(getTrackSupportPosts(straight({ z: 48 }))).toEqual([
      { x: -96, y: -11, z: 48 },
      { x: -96, y: 11, z: 48 },
      { x: 96, y: -11, z: 48 },
      { x: 96, y: 11, z: 48 },
    ]);
    expect(getTrackSupportPosts({ ...straight(), kind: "ascending" })).toEqual([
      { x: 96, y: -11, z: 48 },
      { x: 96, y: 11, z: 48 },
    ]);
    expect(getTrackSupportPosts({ ...straight(), kind: "ascending", flipped: true })).toEqual([
      { x: -96, y: -11, z: 48 },
      { x: -96, y: 11, z: 48 },
    ]);
  });

  it("flips an attached slope around its joined connector", () => {
    const fixed = straight({ z: 48 });
    const ascending = placeAtOpenEnd("ascending", [fixed], fixed.id);
    const anchor = getWorldConnectors(ascending)[0];
    const descending = flipSlopePlacement(ascending, [fixed, ascending]);
    const [descendingAnchor, descendingEnd] = getWorldConnectors(descending);

    expect(descendingAnchor).toEqual(anchor);
    expect(descendingEnd.z).toBeLessThan(descendingAnchor.z);
  });

  it("does not flip a floor-level slope underground", () => {
    const ascending: TrackPlacement = { ...straight(), kind: "ascending" };

    expect(flipSlopePlacement(ascending, [ascending])).toEqual(ascending);
  });

  it("mirrors curved pieces and switch branches", () => {
    const curve = { ...straight(), kind: "curve-large" as const };
    const switchPiece = { ...straight(), kind: "switch-straight" as const };

    expect(getWorldPaths({ ...curve, mirrored: true })[0].at(-1)?.y).toBeLessThan(0);
    expect(getWorldPaths({ ...switchPiece, mirrored: true })[1].at(-1)?.y).toBeLessThan(0);
  });

  it("mirrors an attached curve around its joined connector", () => {
    const fixed = straight();
    const curve = placeAtOpenEnd("curve-large", [fixed], fixed.id);
    const anchor = getWorldConnectors(curve)[0];
    const mirrored = mirrorTrackPlacement(curve, [fixed, curve]);
    const mirroredAnchor = getWorldConnectors(mirrored)[0];

    expect(mirroredAnchor.x).toBeCloseTo(anchor.x, 6);
    expect(mirroredAnchor.y).toBeCloseTo(anchor.y, 6);
    expect(mirroredAnchor.heading).toBe(anchor.heading);
    expect(getWorldConnectors(curve).at(-1)!.y).toBeGreaterThan(0);
    expect(getWorldConnectors(mirrored).at(-1)!.y).toBeLessThan(0);
  });

  it("swaps connector polarity for the inverse switch moulding", () => {
    const switchPiece = { ...straight(), kind: "switch-straight" as const };

    expect(getWorldConnectors(switchPiece).map(({ gender }) => gender)).toEqual([
      "female",
      "male",
      "male",
    ]);
    expect(
      getWorldConnectors({ ...switchPiece, polaritySwapped: true }).map(({ gender }) => gender),
    ).toEqual(["male", "female", "female"]);
  });

  it("keeps both ends of an ascending or descending curve level", () => {
    const ascending = { ...straight(), kind: "curve-ascending" as const };
    const descending = { ...ascending, flipped: true };

    expect(
      getWorldPaths(ascending)[0]
        .slice(0, 2)
        .map(({ z }) => z),
    ).toEqual([0, 0]);
    expect(
      getWorldPaths(ascending)[0]
        .slice(-2)
        .map(({ z }) => z),
    ).toEqual([48, 48]);
    expect(
      getWorldPaths(descending)[0]
        .slice(0, 2)
        .map(({ z }) => z),
    ).toEqual([48, 48]);
    expect(
      getWorldPaths(descending)[0]
        .slice(-2)
        .map(({ z }) => z),
    ).toEqual([0, 0]);
  });

  it("keeps curved slopes level across their width", () => {
    const ascending = { ...straight(), kind: "curve-ascending" as const };

    for (const piece of [ascending, { ...ascending, flipped: true }]) {
      const path = getWorldPaths(piece)[0];
      const banks = path
        .slice(1)
        .map(
          (end, index) =>
            new Vector3(0, 0, 1).applyQuaternion(getSegmentTransform(path[index], end).quaternion)
              .y,
        );

      expect(banks.every((bank) => Math.abs(bank) < 1e-8)).toBe(true);
    }
  });

  it("gives each shared landscape cell one stable identity", () => {
    const layoutId = "12345678-1234-4123-8123-123456789abc";

    expect(getLandscapeCellId(layoutId, -4, 9)).toBe(getLandscapeCellId(layoutId, -4, 9));
    expect(getLandscapeCellId(layoutId, -4, 9)).not.toBe(getLandscapeCellId(layoutId, -4, 10));
  });

  it("drives a train between joined pieces", () => {
    const fixed = straight();
    const joined = straight({ id: "joined", x: 216 });
    const train = { ...placeTrain(fixed), progress: 0.9 };
    const advanced = advanceTrain(train, [fixed, joined], 43.2);

    expect(advanced).toMatchObject({ pieceId: "joined", direction: 1 });
    expect(advanced.progress).toBeCloseTo(0.1);
    expect(getTrainPoint(advanced, [fixed, joined])!.x).toBeCloseTo(129.6);
  });

  it("derails trains that take curves above their safe speed", () => {
    const train = placeTrain(straight());
    const piece = (kind: TrackPlacement["kind"]): TrackPlacement => ({
      ...straight(),
      kind,
    });

    expect(getTrainFailure(train, [piece("curve-short")], 2)).toBeUndefined();
    expect(getTrainFailure(train, [piece("curve-short")], 3)).toBe("derailed");
    expect(getTrainFailure(train, [piece("curve-large")], 4)).toBeUndefined();
    expect(getTrainFailure(train, [piece("curve-large")], 5)).toBe("derailed");
    expect(getTrainFailure(train, [piece("curve-ascending")], 5)).toBe("derailed");
    expect(getTrainFailure(train, [piece("straight-long")], 5)).toBeUndefined();
  });

  it("automatically joins compatible connector genders", () => {
    const fixed = straight();
    const joined = placeAtOpenEnd("straight-long", [fixed], fixed.id);
    const train = { ...placeTrain(fixed), progress: 0.9 };

    expect(advanceTrain(train, [fixed, joined], 43.2).pieceId).toBe(joined.id);
  });

  it("lets a train trail through a switch set against it", () => {
    const junction = { ...straight(), kind: "switch-straight" as const, route: 0 as const };
    const branch = placeAtOpenEnd("straight-long", [junction], junction.id);
    const train = { ...placeTrain(branch), progress: 0.05, direction: -1 as const };

    // The first 10.8 mm reach the joint. The rest follow the 45° branch.
    expect(advanceTrain(train, [junction, branch], 21.6)).toMatchObject({
      pieceId: junction.id,
      pathIndex: 1,
      direction: -1,
      progress: expect.closeTo(1 - 10.8 / (216 * Math.PI / 4), 4),
    });
  });

  it("faces the ride-along camera in the train's direction", () => {
    const fixed = straight();

    expect(getTrainPose(placeTrain(fixed), [fixed])).toMatchObject({ heading: 0 });
    expect(getTrainPose({ ...placeTrain(fixed), direction: -1 }, [fixed])).toMatchObject({
      heading: 180,
    });
  });

  it("keeps the ride-along camera clear of the train body", () => {
    const fixed = straight();

    expect(getRideCameraPose(placeTrain(fixed), [fixed])).toEqual({
      position: { x: 10, y: 0, z: 28 },
      target: { x: 140, y: 0, z: 2 },
    });
  });

  it("follows the rail grade in the ride-along camera", () => {
    const ascending = { ...straight(), kind: "ascending" as const, z: 72 };
    const train = { ...placeTrain(ascending), progress: 0.2 };
    const elevated = getRideCameraPose(train, [ascending])!;
    const ground = getRideCameraPose(train, [{ ...ascending, z: 0 }])!;

    expect(elevated.target.z).toBeGreaterThan(elevated.position.z);
    expect(elevated.target.z - elevated.position.z).toBeCloseTo(
      ground.target.z - ground.position.z,
    );
  });

  it("turns the ride-along camera smoothly through a curve", () => {
    const curve = { ...straight(), kind: "curve-short" as const };
    const headings = Array.from(
      { length: 101 },
      (_, index) => getTrainPose({ ...placeTrain(curve), progress: index / 100 }, [curve])!.heading,
    );
    const largestStep = Math.max(
      ...headings.slice(1).map((heading, index) => {
        const difference = Math.abs(heading - headings[index]);
        return Math.min(difference, 360 - difference);
      }),
    );

    expect(largestStep).toBeLessThan(1);
  });

  it("articulates a carriage behind its locomotive on a bend", () => {
    const curve = { ...straight(), kind: "curve-short" as const };
    const train = { ...placeTrain(curve), progress: 0.75 };
    const locomotive = getTrainPose(train, [curve])!;
    const carriage = getTrainPoseAtOffset(train, [curve], -42)!;

    expect(Math.abs(locomotive.heading - carriage.heading)).toBeGreaterThan(10);
    expect(Math.hypot(locomotive.x - carriage.x, locomotive.y - carriage.y)).toBeCloseTo(41.7, 0);
  });

  it("places a train on the chosen line through a switch", () => {
    const main = { ...straight(), kind: "switch-straight" as const, route: 0 as const };
    const branch = { ...main, route: 1 as const };

    expect(placeTrain(main).pathIndex).toBe(0);
    expect(placeTrain(branch).pathIndex).toBe(1);
  });

  it("extends the floor grid across whichever world area is visible", () => {
    const range = getVisibleGridRange(
      { originX: -10_000, originY: -10_000, zoom: 0.9 },
      { width: 900, height: 700 },
      108,
    );

    expect(Math.max(...Object.values(range).map(Math.abs))).toBeGreaterThan(10);
  });

  it("recentres the procedural floor grid on a distant visible world area", () => {
    const size = { width: 900, height: 700 };

    expect(getProceduralGridOrigin({ originX: 450, originY: 350, zoom: 0.9 }, size, 108)).toEqual({
      x: 0,
      y: 0,
    });
    const distant = getProceduralGridOrigin(
      { originX: -10_000, originY: -10_000, zoom: 0.9 },
      size,
      108,
    );
    expect(Math.hypot(distant.x, distant.y)).toBeGreaterThan(1_000);
    expect(distant.x % 108).toBe(0);
    expect(distant.y % 108).toBe(0);
  });

  it("maps a brush position to the nearest landscape cell", () => {
    const view = { originX: 450, originY: 330, zoom: 0.9 };
    const screen = projectPoint({ x: 108, y: 0, z: 0 }, view);

    expect(screenPointToGridCell(screen, view, 108)).toEqual({ x: 1, y: 0 });
  });

  it("projects elevated hit targets with the same camera angle as the 3D scene", () => {
    const view = { originX: 0, originY: 0, zoom: 1 };

    expect(projectPoint({ x: 0, y: 0, z: 48 }, view).y).toBeCloseTo(-38.03, 1);
    expect(projectPoint({ x: 108, y: 0, z: 0 }, view)).toMatchObject({
      x: expect.closeTo(76.37, 1),
      y: expect.closeTo(46.5, 1),
    });
  });
});
