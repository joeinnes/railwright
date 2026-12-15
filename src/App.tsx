import { useEffect, type ReactNode } from "react";
import { JazzProvider, useJazzClient } from "jazz-tools/react";
import { Planner } from "./Planner.js";
import { railwayDbConfig, type LocalFirstDbConfigOverrides } from "./railway-jazz.js";

type AppProps = {
  config?: LocalFirstDbConfigOverrides;
  fallback?: ReactNode;
};

function LocalClientExposure() {
  const client = useJazzClient();

  useEffect(() => {
    if (["localhost", "127.0.0.1"].includes(location.hostname)) {
      Object.defineProperty(window, "jazzClient", { value: client, configurable: true });
    }
  }, [client]);

  return null;
}

export function App({ config, fallback }: AppProps = {}) {
  return (
    <JazzProvider
      config={railwayDbConfig(config)}
      loading={fallback ?? <div className="loading-screen">Laying out the table…</div>}
    >
      <LocalClientExposure />
      <Planner config={config} />
    </JazzProvider>
  );
}
