import {
  Activity,
  Atom,
  BarChart3,
  Bot,
  Compass,
  Cpu,
  GraduationCap,
  LayoutDashboard,
  ShieldAlert,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { appConfig } from "../../config/env";
import type { LearningModule } from "../../types/module";

export type ActiveRoute = "dashboard" | string;

interface SidebarProps {
  modules: LearningModule[];
  activeRoute: ActiveRoute;
  onSelectRoute: (route: ActiveRoute) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const MODULE_ICONS: Record<string, typeof Atom> = {
  "quantum-foundations": Atom,
  "circuit-lab": Cpu,
  "bloch-state-visualizer": Compass,
  "quantum-algorithms": Sparkles,
  "noise-error-lab": ShieldAlert,
  "ai-quantum-tutor": Bot,
  "challenges-quizzes": Trophy,
  "experiment-analytics": BarChart3,
  "curriculum-progress": GraduationCap,
};

export function Sidebar({
  modules,
  activeRoute,
  onSelectRoute,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleNavigate = (route: ActiveRoute) => {
    onSelectRoute(route);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-app/75 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-outline bg-surface/95 backdrop-blur-md transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-outline px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-accent/20 to-accent-secondary/15 ring-1 ring-accent/30">
              <Atom className="h-5 w-5 text-accent-text" />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-ink">
                {appConfig.appTitle}
              </p>
              <p className="text-[11px] font-medium tracking-wider text-accent-text uppercase">
                {appConfig.projectCode} • Phase 1
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-muted transition hover:bg-surface-raised hover:text-ink lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Primary Navigation">
          <div className="mb-4">
            <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-subtle uppercase">
              Overview
            </p>
            <button
              type="button"
              onClick={() => handleNavigate("dashboard")}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${
                activeRoute === "dashboard"
                  ? "bg-accent/10 text-accent-text ring-1 ring-accent/30"
                  : "text-muted hover:bg-surface-raised hover:text-ink"
              }`}
            >
              <LayoutDashboard className="h-4 w-4 shrink-0" />
              <span>Platform Dashboard</span>
            </button>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between px-3">
              <p className="text-[11px] font-semibold tracking-wider text-subtle uppercase">
                Learning modules
              </p>
              <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-medium text-muted">
                {modules.length}
              </span>
            </div>

            <ul className="space-y-1">
              {modules.map((mod) => {
                const IconComponent = MODULE_ICONS[mod.id] ?? Activity;
                const isSelected = activeRoute === mod.id;
                return (
                  <li key={mod.id}>
                    <button
                      type="button"
                      onClick={() => handleNavigate(mod.id)}
                      className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition ${
                        isSelected
                          ? "bg-accent/10 text-ink ring-1 ring-accent/30"
                          : "text-muted hover:bg-surface-raised hover:text-ink"
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                          isSelected
                            ? "bg-accent/15 text-accent-text"
                            : "bg-surface-raised text-muted group-hover:text-ink"
                        }`}
                      >
                        {String(mod.order).padStart(2, "0")}
                      </span>
                      <IconComponent
                        className={`h-4 w-4 shrink-0 ${
                          isSelected
                            ? "text-accent-text"
                            : "text-subtle group-hover:text-accent-text"
                        }`}
                      />
                      <span className="truncate font-medium">{mod.short_title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        <div className="border-t border-outline px-4 py-4 text-xs text-muted">
          <p className="font-medium text-ink">Platform toolkit</p>
          <p className="mt-1 text-[11px] leading-relaxed text-subtle">
            Qiskit + FastAPI + React + PostgreSQL
          </p>
        </div>
      </aside>
    </>
  );
}
