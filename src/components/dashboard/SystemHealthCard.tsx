import { AlertTriangle, CheckCircle2, Clock, Server, ShieldCheck } from "lucide-react";
import { appConfig } from "../../config/env";
import type { BackendConnectionState } from "../../hooks/useBackendHealth";
import type { DependencyReadiness } from "../../types/health";

interface SystemHealthCardProps {
  connection: BackendConnectionState;
}

function getBadgeClasses(readiness: DependencyReadiness): string {
  switch (readiness) {
    case "ready":
      return "bg-accent/10 text-accent-text ring-accent/30";
    case "not_installed":
      return "bg-accent-secondary/10 text-secondary-text ring-accent-secondary/30";
    case "not_configured":
      return "bg-surface-raised text-muted ring-outline";
  }
}

function formatReadinessLabel(readiness: DependencyReadiness): string {
  switch (readiness) {
    case "ready":
      return "Ready";
    case "not_installed":
      return "Scheduled (Not Installed)";
    case "not_configured":
      return "Scheduled (Not Configured)";
  }
}

export function SystemHealthCard({ connection }: SystemHealthCardProps) {
  const { status, health, errorMessage, latencyMs, lastCheckedAt, modulesSource } = connection;

  return (
    <section className="rounded-3xl border border-outline bg-surface p-5 shadow-lg shadow-black/10 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 ring-1 ring-accent/25">
            <Server className="h-5 w-5 text-accent-text" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">
              Learning service status
            </h2>
            <p className="mt-1 text-xs text-muted">
              Connection used for live course and platform information.
            </p>
          </div>
        </div>

        {lastCheckedAt && (
          <div className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Clock className="h-3.5 w-3.5" />
            <span>Last checked {lastCheckedAt}</span>
          </div>
        )}
      </div>

      {status === "error" && (
        <div className="mt-5 rounded-2xl border border-danger/30 bg-danger/5 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-danger">We couldn’t reach the learning service</p>
              <p className="text-sm leading-relaxed text-danger">
                {errorMessage || "Could not reach the FastAPI health endpoint."}
              </p>
              <p className="pt-2 text-xs leading-relaxed text-muted">
                The learning interface is still available. To restore live service information, start
                the backend at{" "}
                <code className="break-all rounded bg-app px-1.5 py-0.5 text-accent-text">
                  {appConfig.apiBaseUrl}
                </code>{" "}
                and check the CORS settings in <code className="text-accent-text">backend/.env</code>.
              </p>
            </div>
          </div>
        </div>
      )}

      {status === "checking" && !health && (
        <div className="mt-5" role="status" aria-live="polite">
          <p className="mb-3 text-sm text-muted">Checking the learning service…</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((item) => (
              <div
                key={item}
                className="h-20 animate-pulse rounded-xl border border-outline bg-app/50"
              />
            ))}
          </div>
        </div>
      )}

      {health && (
        <div className="mt-5 space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-outline bg-app/50 p-4">
              <p className="text-[11px] font-medium tracking-wide text-muted uppercase">
                API Status
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-accent-text" />
                <span className="text-sm font-semibold text-accent-text uppercase">
                  {health.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-subtle">Version {health.version}</p>
            </div>

            <div className="rounded-2xl border border-outline bg-app/50 p-4">
              <p className="text-[11px] font-medium tracking-wide text-muted uppercase">
                Runtime & Latency
              </p>
              <p className="mt-1.5 text-sm font-semibold text-ink">
                Python {health.python_version}
              </p>
              <p className="mt-1 text-xs text-subtle">
                Response time: {latencyMs !== null ? `${latencyMs} ms` : "—"}
              </p>
            </div>

            <div className="rounded-2xl border border-outline bg-app/50 p-4">
              <p className="text-[11px] font-medium tracking-wide text-muted uppercase">
                Uptime & environment
              </p>
              <p className="mt-1.5 text-sm font-semibold text-ink">
                {health.uptime_seconds.toFixed(1)} s
              </p>
              <p className="mt-1 text-xs text-subtle capitalize">{health.environment}</p>
            </div>

            <div className="rounded-2xl border border-outline bg-app/50 p-4">
              <p className="text-[11px] font-medium tracking-wide text-muted uppercase">
                Module list
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-accent-text" />
                <span className="text-sm font-semibold text-ink">
                  {modulesSource === "backend" ? "Up to date" : "Using saved list"}
                </span>
              </div>
              <p className="mt-1 text-xs text-subtle">{health.phase}</p>
            </div>
          </div>

          <div>
            <h3 className="mb-2.5 text-xs font-semibold tracking-wider text-muted uppercase">
              Services and tools
            </h3>
            <div className="grid gap-2.5 md:grid-cols-2">
              {health.dependencies.map((dep) => (
                <div
                  key={dep.name}
                  className="flex items-start justify-between gap-3 rounded-xl border border-outline bg-app/40 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-ink">{dep.name}</p>
                      {dep.version && (
                        <span className="rounded bg-surface-raised px-1.5 py-0.5 text-[11px] text-muted">
                          v{dep.version}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{dep.detail}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ${getBadgeClasses(
                      dep.status
                    )}`}
                  >
                    {formatReadinessLabel(dep.status)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
