import type { RowOf } from "jazz-tools";
import { app } from "./jazz.generated.js";
export { app };
export type Layout = RowOf<typeof app.layouts>;
export type LayoutMemberRow = RowOf<typeof app.layoutMembers>;
export type TrackPieceRow = RowOf<typeof app.trackPieces>;
export type TrainRow = RowOf<typeof app.trains>;
export type TerrainCellRow = RowOf<typeof app.terrainCells>;
export type LandscapeAssetRow = RowOf<typeof app.landscapeAssets>;
