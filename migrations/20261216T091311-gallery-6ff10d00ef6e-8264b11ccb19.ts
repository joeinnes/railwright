import { schema as s, migration as m } from "jazz-tools";

export default m.defineMigration({
  createTables: {
    "editions": true,
    "gallery": true,
  },
  migrate: {
    "layouts": {
      "public": m.add.boolean({ default: null }),
      "forked_from": m.add.uuid({ default: null }),
    },
  },
  fromHash: "6ff10d00ef6e",
  toHash: "8264b11ccb19",
  from: {
  "layouts": s.table({
    "name": s.string(),
    "owner_id": s.uuid(),
    "join_code": s.string(),
    "updated_at": s.int(),
  }, {

  })
},
  to: {
  "editions": s.table({
    "layoutId": s.uuid(),
    "scene": s.string(),
  }, {
    "layout": s.rel("layouts", "layoutId"),
  }),
  "gallery": s.table({
    "layoutId": s.uuid(),
    "name": s.string(),
    "forked_from": s.uuid().optional(),
    "published_at": s.int(),
    "pieces": s.int(),
    "scenery": s.int(),
    "diagram": s.string(),
  }, {
    "layout": s.rel("layouts", "layoutId"),
  }),
  "layouts": s.table({
    "name": s.string(),
    "owner_id": s.uuid(),
    "join_code": s.string(),
    "updated_at": s.int(),
    "public": s.boolean().optional(),
    "forked_from": s.uuid().optional(),
  }, {

  })
},
});
