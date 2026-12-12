import type { HealthResponse } from "../types/health";
import type { ModulesCatalogResponse } from "../types/module";
import { apiGet, type ApiResponseWithTiming } from "./apiClient";

export function fetchHealthStatus(): Promise<ApiResponseWithTiming<HealthResponse>> {
  return apiGet<HealthResponse>("/health");
}

export function fetchModulesCatalog(): Promise<ApiResponseWithTiming<ModulesCatalogResponse>> {
  return apiGet<ModulesCatalogResponse>("/modules");
}
