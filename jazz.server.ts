import type { Server } from "node:http";
import type { Plugin, ViteDevServer } from "vite";
import { acceptDeviceAccounts, createJazz, memory, files, sqlite } from "jazz-tools/backend";
import { app } from "./jazz.generated.js";
import permissions from "./jazz.permissions.json" with { type: "json" };

export function railwayServer(persist = false): Plugin {
  return {
    name: "railwright",
    async configureServer(server: ViteDevServer) {
      const jazz = createJazz({
        app,
        permissions,
        authenticate: acceptDeviceAccounts,
        store: persist ? sqlite({ path: ".jazz", blobs: files() }) : memory(),
      });
      server.middlewares.use((req, res, next) => jazz.nodeHandler(req, res, next));
      const http = server.httpServer as Server | null;
      if (http) {
        await jazz.attach(http);
        http.once("close", () => void jazz.close());
      }
    },
  };
}
