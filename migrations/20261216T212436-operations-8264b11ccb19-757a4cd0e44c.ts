import { schema as s, migration as m } from "jazz-tools";

export default m.defineMigration({
  migrate: {
    "trackPieces": {
      "signal": m.add.boolean({ default: null }),
      "station": m.add.string({ default: null }),
    },
  },
  fromHash: "8264b11ccb19",
  toHash: "757a4cd0e44c",
  from: {
  "layouts": s.table({
    "name": s.string(),
    "owner_id": s.uuid(),
    "join_code": s.string(),
    "updated_at": s.int(),
    "public": s.boolean().optional(),
    "forked_from": s.uuid().optional(),
  }, {

  }),
  "trackPieces": s.table({
    "layoutId": s.uuid(),
    "join_code": s.string(),
    "kind": s.string(),
    "x": s.float(),
    "y": s.float(),
    "z": s.int(),
    "rotation": s.int(),
    "flipped": s.boolean().optional(),
    "route": s.int().optional(),
    "owner_id": s.uuid(),
  }, {
    "layout": s.rel("layouts", "layoutId"),
  })
},
  to: {
  "layouts": s.table({
    "name": s.string(),
    "owner_id": s.uuid(),
    "join_code": s.string(),
    "updated_at": s.int(),
    "public": s.boolean().optional(),
    "forked_from": s.uuid().optional(),
  }, {

  }),
  "trackPieces": s.table({
    "layoutId": s.uuid(),
    "join_code": s.string(),
    "kind": s.string(),
    "x": s.float(),
    "y": s.float(),
    "z": s.int(),
    "rotation": s.int(),
    "flipped": s.boolean().optional(),
    "route": s.int().optional(),
    "signal": s.boolean().optional(),
    "station": s.string().optional(),
    "owner_id": s.uuid(),
  }, {
    "layout": s.rel("layouts", "layoutId"),
  })
},
});
