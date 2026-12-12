export type DependencyReadiness = "ready" | "not_installed" | "not_configured";

export interface DependencyStatus {
  name: string;
  available: boolean;
  version: string | null;
  status: DependencyReadiness;
  detail: string;
}

export interface HealthResponse {
  status: "healthy" | "degraded";
  service: string;
  version: string;
  project_code: string;
  phase: string;
  environment: string;
  python_version: string;
  timestamp_utc: string;
  uptime_seconds: number;
  dependencies: DependencyStatus[];
}
