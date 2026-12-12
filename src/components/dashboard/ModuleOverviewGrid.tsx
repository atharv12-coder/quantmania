import { ArrowRight } from "lucide-react";
import type { LearningModule } from "../../types/module";
import type { ActiveRoute } from "../layout/Sidebar";

interface ModuleOverviewGridProps {
  modules: LearningModule[];
  onSelectModule: (route: ActiveRoute) => void;
}

const CATEGORY_COLORS: Record<LearningModule["category"], string> = {
  "Core Theory": "bg-accent-secondary/10 text-secondary-text ring-accent-secondary/25",
  Simulation: "bg-accent/10 text-accent-text ring-accent/25",
  "AI & Assessment": "bg-accent-secondary/10 text-secondary-text ring-accent-secondary/25",
  Analytics: "bg-accent/10 text-accent-text ring-accent/25",
};

export function ModuleOverviewGrid({ modules, onSelectModule }: ModuleOverviewGridProps) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-ink">
            Choose a topic to explore
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
            Explore active learning experiences or preview modules planned for later phases.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {modules.map((mod) => (
          <button
            key={mod.id}
            type="button"
            onClick={() => onSelectModule(mod.id)}
            className="group flex min-h-56 flex-col justify-between rounded-2xl border border-outline bg-surface p-5 text-left shadow-sm shadow-black/10 transition duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wider text-subtle uppercase">
                  Module {String(mod.order).padStart(2, "0")}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ${
                    CATEGORY_COLORS[mod.category]
                  }`}
                >
                  {mod.category}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-ink transition group-hover:text-accent-text">
                  {mod.title}
                </h3>
                {mod.order === 1 && (
                  <span className="rounded-full bg-accent-secondary/10 px-2 py-0.5 text-[10px] font-semibold text-secondary-text">
                    Recommended first
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted">{mod.summary}</p>
            </div>

            <div className="mt-5 flex items-center justify-between gap-3 border-t border-outline pt-3 text-xs">
              <span className="rounded-full bg-app px-2.5 py-1 font-medium text-muted">
                {mod.status === "active" ? "Available now" : `Planned: ${mod.target_phase}`}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-accent-text transition group-hover:translate-x-0.5">
                View overview <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
