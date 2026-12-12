import { useCallback, useEffect, useState } from "react";
import { PROPOSED_MODULES } from "../data/modules";
import { fetchHealthStatus, fetchModulesCatalog } from "../services/healthService";
import type { HealthResponse } from "../types/health";
import type { LearningModule } from "../types/module";

export interface BackendConnectionState {
  status: "checking" | "connected" | "error";
  health: HealthResponse | null;
  modules: LearningModule[];
  modulesSource: "backend" | "local_fallback";
  latencyMs: number | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
  refresh: () => Promise<void>;
}

export function useBackendHealth(): BackendConnectionState {
  const [status, setStatus] = useState<"checking" | "connected" | "error">("checking");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [modules, setModules] = useState<LearningModule[]>(PROPOSED_MODULES);
  const [modulesSource, setModulesSource] = useState<"backend" | "local_fallback">(
    "local_fallback"
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setStatus("checking");
    setErrorMessage(null);

    try {
      const [healthResult, modulesResult] = await Promise.allSettled([
        fetchHealthStatus(),
        fetchModulesCatalog(),
      ]);

      if (healthResult.status === "rejected") {
        throw healthResult.reason;
      }

      setHealth(healthResult.value.data);
      setLatencyMs(healthResult.value.latencyMs);
      setLastCheckedAt(new Date().toLocaleTimeString());
      setStatus("connected");

      if (
        modulesResult.status === "fulfilled" &&
        modulesResult.value.data.modules.length > 0
      ) {
        setModules(modulesResult.value.data.modules);
        setModulesSource("backend");
      }
    } catch (error: unknown) {
      setHealth(null);
      setLatencyMs(null);
      setStatus("error");
      setLastCheckedAt(new Date().toLocaleTimeString());
      setModulesSource("local_fallback");
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to connect to backend health endpoint."
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    status,
    health,
    modules,
    modulesSource,
    latencyMs,
    lastCheckedAt,
    errorMessage,
    refresh,
  };
}
