import { schema as s, migration as m } from "jazz-tools";

export default m.defineMigration({
  migrate: {
    "layouts": {
      "services": m.add.string({ default: null }),
    },
  },
  fromHash: "757a4cd0e44c",
  toHash: "f3ad6a18915c",
  from: {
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
  to: {
  "layouts": s.table({
    "name": s.string(),
    "owner_id": s.uuid(),
    "join_code": s.string(),
    "updated_at": s.int(),
    "public": s.boolean().optional(),
    "forked_from": s.uuid().optional(),
    "services": s.string().optional(),
  }, {

  })
},
});
