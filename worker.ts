import { acceptDeviceAccounts, createJazz, durableObjects } from "jazz-tools/backend";
import { jazzWorker, type JazzWorkerEnv } from "jazz-tools/cloudflare";
import { app } from "./jazz.generated";
import permissions from "./jazz.permissions.json";

const worker = jazzWorker(
  (env: JazzWorkerEnv) => ({
    jazz: createJazz({
      app,
      permissions,
      authenticate: acceptDeviceAccounts,
      store: durableObjects({ binding: env.JAZZ }),
    }),
    fetch: async () => new Response("Not found", { status: 404 }),
  }),
  { blobs: "sqlite" },
);

export const { JazzCore, JazzBackend } = worker;
export default worker;
